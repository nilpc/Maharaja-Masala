import {
  DISPATCH_PHONE_RE,
  FAIL_REASONS,
  todayInIndia,
} from "@maharaja/shared";
import { authSecretOf, deliveryCode, safeEqual } from "../crypto";
import { hydrateOrderRow, logAudit, parseJson, queueOrderUpdate } from "../db";
import {
  AppError,
  check,
  checkOrderVersion,
  checkRateLimit,
  cleanReason,
  deliveryWindow,
  emailOf,
  isId,
  isLocalRequest,
  json,
  pagedJson,
  parseOffset,
  readJsonBody,
} from "../http";
import { dispatchUpdate } from "../mail";
import type { ReqCtx } from "../types";
import { requirePartner, requireSeller } from "./auth";
import { verifyApproval } from "./cod";

async function handleManualDelivery(
  ctx: ReqCtx,
  partnerId: string | null,
): Promise<Response> {
  const actor = partnerId ? await requirePartner(ctx) : await requireSeller(ctx);
  const dto = await readJsonBody(ctx.req);
  const { id, revision, action } = dto;
  checkOrderVersion(id, revision);

  const row = await ctx.env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
    .bind(id)
    .first<Record<string, any>>();
  const order = hydrateOrderRow(row);
  check(
    order &&
      order.revision === revision &&
      (!partnerId || order.delivery_partner === partnerId) &&
      order.manual_workflow &&
      order.cancellation !== "Requested",
    "This delivery cannot be updated. Reopen the order.",
    409,
  );

  const previous = order.manual_shipment;
  const steps: Record<string, [string | null, string, string, string]> = {
    reassign: [previous?.status ?? null, "Assigned", order.status, order.status],
    accept: ["Assigned", "Accepted", order.status, order.status],
    reject: ["Assigned", "Rejected", order.status, order.status],
    requestException: [
      "Out for delivery",
      "Exception requested",
      "Dispatched",
      "Dispatched",
    ],
    approveException: [
      "Exception requested",
      "Delivered",
      "Dispatched",
      "Delivered",
    ],
    denyException: [
      "Exception requested",
      "Out for delivery",
      "Dispatched",
      "Dispatched",
    ],
    return: ["Delivery attempt failed", "Returning", "Dispatched", "Dispatched"],
    receiveReturn: ["Returning", "Returned", "Dispatched", "Closed"],
    renew: ["Out for delivery", "New delivery code", "Dispatched", "Dispatched"],
    assign: [null, "Assigned", "Confirmed", "Confirmed"],
    dispatch: ["Accepted", "Dispatched", order.status, "Dispatched"],
    out: ["Dispatched", "Out for delivery", "Dispatched", "Dispatched"],
    fail: ["Out for delivery", "Delivery attempt failed", "Dispatched", "Dispatched"],
    retry: ["Delivery attempt failed", "Retry scheduled", "Dispatched", "Dispatched"],
    retryOut: ["Retry scheduled", "Out for delivery", "Dispatched", "Dispatched"],
    deliver: ["Out for delivery", "Delivered", "Dispatched", "Delivered"],
  };

  check(
    typeof action === "string" && Object.hasOwn(steps, action),
    "Invalid delivery action.",
  );
  check(
    !partnerId || !["assign", "reassign"].includes(action),
    "Only the seller can assign deliveries.",
    403,
  );
  check(
    partnerId
      ? !["approveException", "denyException", "receiveReturn"].includes(action)
      : !["accept", "reject", "deliver", "requestException"].includes(action),
    "Use the authorized account.",
    403,
  );
  check(!order.reschedule, "Review the schedule request first.", 409);
  check(["Confirmed", "Dispatched"].includes(order.status), "This job has ended.", 409);

  const [expected, next, expectedOrder, nextOrder] = steps[action];
  check(
    (previous?.status ?? null) === expected && order.status === expectedOrder,
    "This delivery stage has changed.",
    409,
  );
  if (action === "accept" && previous?.acceptBy) {
    check(Date.parse(previous.acceptBy) >= Date.now(), "This assignment expired.", 409);
  }
  if (action === "renew") {
    const allowed =
      !order.valid_until ||
      Date.parse(order.valid_until) <= Date.now() + 29 * 60_000;
    check(allowed, "Wait one minute before requesting a new delivery code.", 429);
  }

  let shipment: Record<string, any> = previous ? { ...previous } : {};
  let assigned = order.delivery_partner;

  if (action === "reassign") {
    check(
      previous &&
        !["Exception requested", "Returning"].includes(previous.status) &&
        ["Confirmed", "Dispatched"].includes(order.status) &&
        String(dto.partnerAccount || "").toLowerCase() !== assigned,
      "Choose another active partner.",
    );
  }
  if (action === "assign" || action === "reassign") {
    const partnerAccount = String(dto.partnerAccount || "");
    const reference = String(dto.reference ?? "");
    const urlStr = String(dto.url ?? "");
    check(
      isId(partnerAccount) && partnerAccount.toLowerCase() !== order.customer,
      "Select a delivery partner other than the buyer.",
    );
    const team = await ctx.env.DB.prepare(
      `SELECT name, business_phone FROM shop_delivery_partners
       WHERE customer_id = ?1 AND active = 1 AND available = 1`,
    )
      .bind(partnerAccount)
      .first<{ name: string; business_phone: string }>();
    check(team, "Choose an active delivery partner.", 409);
    assigned = partnerAccount;
    check(
      reference.length <= 100 && urlStr.length <= 500,
      "Check the tracking reference and link.",
    );
    let trackingUrl = "";
    if (urlStr) {
      let parsed: URL | null = null;
      try {
        parsed = new URL(urlStr);
      } catch {}
      check(
        parsed?.protocol === "https:" && !parsed.username && !parsed.password,
        "Enter a valid HTTPS tracking link.",
      );
      trackingUrl = parsed.href;
    }
    shipment = {
      partner: team.name,
      acceptBy: new Date(Date.now() + 86_400_000).toISOString(),
      priority: dto.priority === "Urgent" ? "Urgent" : "Standard",
      businessPhone: team.business_phone,
      reference: reference.trim(),
      url: trackingUrl,
      window: {
        from: order.quote_window?.from,
        to: order.quote_window?.to,
      },
      events: Array.isArray(previous?.events) ? [...previous.events] : [],
    };
  }

  let reason: string | null = null;
  let proof: string | null = null;
  let entry: Array<Record<string, any>> = [];
  if (["reject", "requestException", "denyException", "return"].includes(action)) {
    reason = cleanReason(dto.note, 5);
  }

  if (["deliver", "requestException"].includes(action)) {
    check(
      order.price &&
        order.price > 0 &&
        order.payments.length === 0 &&
        Number(dto.cash) === order.price &&
        (!dto.method || dto.method === "COD"),
      "Confirm full cash collection.",
      409,
    );
    const recipient = cleanReason(dto.recipient, 2);
    if (shipment.window?.from > todayInIndia()) cleanReason(dto.early, 5);
    if (action === "deliver") {
      check(partnerId, "Partner verification required.", 403);
      const nowIso = new Date().toISOString();
      const chRow = await ctx.env.DB.prepare(
        `UPDATE shop_orders
         SET tries = tries + 1
         WHERE id = ?1 AND revision = ?2 AND tries < 5 AND valid_until > ?3 AND challenge IS NOT NULL
         RETURNING challenge`,
      )
        .bind(order.id, order.revision, nowIso)
        .first<{ challenge: string }>();
      const expectedCode = chRow?.challenge
        ? await deliveryCode(
            authSecretOf(
              ctx.env.AUTH_SECRET,
              ctx.env.ALLOW_DEV_OTP === "true" && isLocalRequest(ctx),
            ),
            order.id,
            chRow.challenge,
          )
        : "";
      if (!chRow?.challenge || !safeEqual(String(dto.otp ?? ""), expectedCode)) {
        throw new AppError(
          "Incorrect or expired handover code. Request a new code if necessary.",
          409,
        );
      }
      proof = "Verified by delivery code";
    } else {
      shipment.exception = {
        recipient,
        reason,
        at: new Date().toISOString(),
      };
    }
    shipment.recipient = recipient;
  }

  if (action === "approveException") {
    check(
      shipment.exception && order.payments.length === 0,
      "Review the partner request.",
      409,
    );
    cleanReason(dto.note, 10);
    const rejection = await verifyApproval(
      ctx,
      { id: order.id, revision: order.revision, approval: dto.approval },
      action,
    );
    if (rejection) throw rejection;
    proof = "Seller approved exception";
  }

  if (next === "Delivered") {
    entry = [
      {
        amount: order.price,
        kind: "Collected",
        method: "COD",
        at: new Date().toISOString(),
        receipt: crypto.randomUUID(),
        reference: shipment.partner,
      },
    ];
  }
  if (action === "denyException") {
    delete shipment.exception;
    delete shipment.recipient;
  }

  const challenge = ["renew", "out", "retryOut", "denyException"].includes(action)
    ? crypto.randomUUID()
    : null;
  if (action === "fail") {
    reason = String(dto.reason || "");
    check(
      (FAIL_REASONS as readonly string[]).includes(reason),
      "Choose a reason for the failed attempt.",
    );
  }
  if (["out", "retry", "retryOut"].includes(action)) {
    shipment = { ...shipment, window: deliveryWindow(dto) };
  }

  const nowIso = new Date().toISOString();
  const prevEvents = Array.isArray(shipment.events) ? shipment.events : [];
  shipment = {
    ...shipment,
    status: action === "renew" ? "Out for delivery" : next,
    events: [
      ...prevEvents,
      {
        status: next,
        at: nowIso,
        reason,
        proof,
        window: shipment.window,
      },
    ],
  };

  const nextPayments = [...order.payments, ...entry];
  const nextActivity = [
    ...order.activity,
    {
      status: next,
      at: nowIso,
      actor: actor.email,
      note: [dto.early, dto.note].filter(Boolean).join(" ").slice(0, 500),
    },
  ];
  const nextRev = order.revision + 1;
  const validUntil = challenge
    ? new Date(Date.now() + 30 * 60_000).toISOString()
    : null;

  const upd = await ctx.env.DB.prepare(
    `UPDATE shop_orders
     SET payments = ?3, challenge = ?4, tries = 0, valid_until = ?5,
         manual_shipment = ?6, delivery_partner = ?7, status = ?8,
         revision = ?9, updated = ?10, activity = ?11
     WHERE id = ?1 AND revision = ?2
     RETURNING id`,
  )
    .bind(
      order.id,
      order.revision,
      JSON.stringify(nextPayments),
      challenge,
      validUntil,
      JSON.stringify(shipment),
      assigned,
      nextOrder,
      nextRev,
      nowIso,
      JSON.stringify(nextActivity),
    )
    .first();
  check(upd, "Delivery changed. Reopen the order.", 409);

  const deliveryDetails = {
    challenge,
    window: shipment.window,
    partner: shipment.partner,
    businessPhone: next === "Out for delivery" ? shipment.businessPhone : undefined,
    reason,
    receipt: entry[0]?.receipt || null,
  };
  await queueOrderUpdate(
    ctx.env.DB,
    order.id,
    nextRev,
    next,
    order.price,
    order.tracking,
    deliveryDetails,
  );
  ctx.ctx.waitUntil(dispatchUpdate(ctx.env, order.id, nextRev));
  const label = `${partnerId ? "/partner/deliveries" : "/seller/manual-delivery"} ${action}`;
  await logAudit(ctx.env.DB, actor.id, label, order.id);

  return partnerId
    ? json({ id: order.id, revision: nextRev })
    : json({
        id: order.id,
        revision: nextRev,
        price: order.price,
        tracking: order.tracking,
        event: next,
        delivery_details: deliveryDetails,
      });
}

export async function handleDeliveryRoute(
  ctx: ReqCtx,
): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/partner/notifications") {
    const user = await requirePartner(ctx);
    const rows = await env.DB.prepare(
      `SELECT id AS order_id, updated AS created, manual_shipment
       FROM shop_orders
       WHERE delivery_partner = ?1 AND manual_shipment IS NOT NULL
       ORDER BY updated DESC LIMIT 50`,
    )
      .bind(user.id)
      .all<Record<string, any>>();
    return json(
      (rows.results || []).map((r) => ({
        order_id: r.order_id,
        created: r.created,
        event: parseJson<Record<string, any>>(r.manual_shipment, {}).status || "",
      })),
    );
  }

  if (m === "GET" && p === "/api/partner/deliveries") {
    const user = await requirePartner(ctx);
    const size = url.searchParams.get("limit") === "8" ? 8 : 50;
    const offset = parseOffset(url.searchParams.get("offset"));
    const statusFilter = String(url.searchParams.get("status") || "");
    const priorityFilter = String(url.searchParams.get("priority") || "");
    const dateFilter = String(url.searchParams.get("date") || "");

    const rows = await env.DB.prepare(
      `SELECT * FROM shop_orders
       WHERE delivery_partner = ?1 AND manual_shipment IS NOT NULL
         AND status IN ('Confirmed', 'Dispatched', 'Delivered', 'Closed')`,
    )
      .bind(user.id)
      .all<Record<string, any>>();

    const matched = (rows.results || [])
      .map((r) => hydrateOrderRow(r)!)
      .filter((o) => {
        const ms = o.manual_shipment || {};
        if (statusFilter && ms.status !== statusFilter) return false;
        if (priorityFilter && (ms.priority || "Standard") !== priorityFilter) return false;
        if (dateFilter && !(dateFilter >= ms.window?.from && dateFilter <= ms.window?.to)) return false;
        return true;
      })
      .sort((a, b) => {
        const aOpen = ["Confirmed", "Dispatched"].includes(a.status) ? 0 : 1;
        const bOpen = ["Confirmed", "Dispatched"].includes(b.status) ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        const aUrg = a.manual_shipment?.priority === "Urgent" ? 0 : 1;
        const bUrg = b.manual_shipment?.priority === "Urgent" ? 0 : 1;
        if (aUrg !== bUrg) return aUrg - bUrg;
        const wf = String(a.manual_shipment?.window?.from || "").localeCompare(
          String(b.manual_shipment?.window?.from || ""),
        );
        if (wf !== 0) return wf;
        return b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id);
      });

    const items = matched.slice(offset, offset + size).map((o) => {
      const ms = o.manual_shipment || {};
      const showContact =
        ["Confirmed", "Dispatched"].includes(o.status) &&
        !["Rejected", "Assigned", "Returning"].includes(ms.status || "");
      const { phone: _phone, ...contactWithoutPhone } = o.contact || {};
      return {
        id: o.id,
        revision: o.revision,
        status: o.status,
        manual_shipment: o.manual_shipment,
        reschedule: o.reschedule,
        cod_amount: o.price,
        cash_status: o.payments.at(-1)?.kind || null,
        contact: showContact ? contactWithoutPhone : null,
      };
    });
    return pagedJson(items, matched.length, offset);
  }

  if (m === "POST" && p === "/api/partner/deliveries") {
    const user = await requirePartner(ctx);
    await checkRateLimit(env, req, "partner_delivery", 60, 600, user.id);
    return handleManualDelivery(ctx, user.id);
  }

  if (m === "GET" && p === "/api/partner/availability") {
    const user = await requirePartner(ctx);
    const row = await env.DB.prepare(
      "SELECT available FROM shop_delivery_partners WHERE customer_id = ?1",
    )
      .bind(user.id)
      .first<{ available: number }>();
    return json({ available: Boolean(row?.available) });
  }

  if (m === "POST" && p === "/api/partner/availability") {
    const user = await requirePartner(ctx);
    const dto = await readJsonBody(req);
    check(typeof dto.available === "boolean");
    const row = await env.DB.prepare(
      `UPDATE shop_delivery_partners
       SET available = ?2 WHERE customer_id = ?1 AND active = 1
       RETURNING customer_id AS id, available`,
    )
      .bind(user.id, dto.available ? 1 : 0)
      .first<{ id: string; available: number }>();
    await logAudit(env.DB, user.id, "/partner/availability", user.id);
    return json(row ? { id: row.id, available: Boolean(row.available) } : null);
  }

  if (m === "GET" && p === "/api/seller/delivery-partners") {
    await requireSeller(ctx);
    const rows = await env.DB.prepare(
      `SELECT p.customer_id AS id, p.name, p.business_phone, c.email, p.active, p.available
       FROM shop_delivery_partners p
       JOIN shop_customers c ON c.id = p.customer_id
       ORDER BY p.name ASC, c.email ASC`,
    ).all<Record<string, any>>();
    return json(
      (rows.results || []).map((r) => ({
        ...r,
        active: Boolean(r.active),
        available: Boolean(r.available),
      })),
    );
  }

  if (m === "POST" && p === "/api/seller/delivery-partners") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    const email = emailOf(dto.email);
    check(
      typeof dto.name === "string" &&
        dto.name.trim().length >= 2 &&
        dto.name.length <= 80 &&
        typeof dto.businessPhone === "string" &&
        DISPATCH_PHONE_RE.test(dto.businessPhone),
      "Enter a name and an approved business dispatch number.",
    );
    const cust = await env.DB.prepare(
      "SELECT id, google_sub FROM shop_customers WHERE email = ?1",
    )
      .bind(email)
      .first<{ id: string; google_sub: string | null }>();
    check(
      cust?.google_sub && cust.google_sub !== (env.SELLER_GOOGLE_SUB || null),
      "Use a verified Google account that has signed in to the store.",
      409,
    );
    await env.DB.prepare(
      `INSERT INTO shop_delivery_partners(customer_id, name, business_phone, active, available)
       VALUES(?1, ?2, ?3, 1, 1)
       ON CONFLICT(customer_id) DO UPDATE SET
         name = excluded.name, business_phone = excluded.business_phone, active = 1`,
    )
      .bind(cust.id, dto.name.trim(), dto.businessPhone)
      .run();
    await logAudit(env.DB, actor.id, "/seller/delivery-partners", cust.id);
    return json({ id: cust.id });
  }

  if (m === "POST" && p === "/api/seller/delivery-partners/disable") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    const id = String(dto.id || "");
    check(isId(id), "Invalid delivery partner.");
    const entry = await env.DB.prepare(
      "UPDATE shop_delivery_partners SET active = 0 WHERE customer_id = ?1 RETURNING customer_id AS id",
    )
      .bind(id)
      .first<{ id: string }>();
    check(entry, "Delivery partner unavailable.", 404);
    await logAudit(env.DB, actor.id, "/seller/delivery-partners/disable", id);
    return json(entry);
  }

  if (m === "POST" && p === "/api/seller/manual-delivery") {
    return handleManualDelivery(ctx, null);
  }

  if (m === "GET" && p === "/api/seller/performance") {
    await requireSeller(ctx);
    const partners = await env.DB.prepare(
      "SELECT customer_id, name FROM shop_delivery_partners ORDER BY name ASC",
    ).all<{ customer_id: string; name: string }>();
    const orders = await env.DB.prepare(
      "SELECT delivery_partner, price, manual_shipment, payments FROM shop_orders WHERE delivery_partner IS NOT NULL",
    ).all<Record<string, any>>();

    const map = new Map<string, any>();
    for (const pRow of partners.results || []) {
      map.set(pRow.customer_id, {
        name: pRow.name,
        customer_id: pRow.customer_id,
        jobs: 0,
        delivered: 0,
        returned: 0,
        rejected: 0,
        outstanding: 0,
        settled: 0,
      });
    }
    for (const o of orders.results || []) {
      const entry = map.get(String(o.delivery_partner));
      if (!entry) continue;
      entry.jobs += 1;
      const ms = parseJson<Record<string, any> | null>(o.manual_shipment, null);
      if (ms?.status === "Delivered") entry.delivered += 1;
      if (ms?.status === "Returned") entry.returned += 1;
      if (ms?.status === "Rejected") entry.rejected += 1;
      const pays = parseJson<Array<Record<string, any>>>(o.payments, []);
      if (pays.at(-1)?.kind === "Collected") entry.outstanding += Number(o.price || 0);
      if (pays.some((x) => x.kind === "Settled")) entry.settled += Number(o.price || 0);
    }
    return json([...map.values()]);
  }

  return null;
}
