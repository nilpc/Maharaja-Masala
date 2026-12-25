import { isPhoneAccountEmail, todayInIndia } from "@maharaja/shared";
import { authSecretOf, deliveryCode, safeEqual } from "../crypto";
import { hydrateOrderRow, logAudit, parseJson, queueOrderUpdate } from "../db";
import {
  cleanReason,
  check,
  checkOrderVersion,
  checkRateLimit,
  cleanText,
  deliveryWindow,
  details,
  isId,
  isLocalRequest,
  json,
  normalize,
  orderLines,
  pagedJson,
  parseOffset,
  readJsonBody,
} from "../http";
import { dispatchUpdate, runCronTick } from "../mail";
import { renderInvoicePdf } from "../pdf-xlsx";
import type { ReqCtx } from "../types";
import {
  isPartner,
  isSeller,
  issueCustomerSession,
  required,
  requireSeller,
  who,
} from "./auth";
import { listCatalog } from "./catalog";

const SELLER_STATUSES = [
  "Received",
  "Reviewing",
  "Priced",
  "Confirmed",
  "Dispatched",
  "Delivered",
  "Closed",
];

function jsonDeepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function fetchUpdatesForOrders(
  db: D1Database,
  orderIds: string[],
  mode: "timeline" | "notices",
): Promise<Map<string, Array<Record<string, any>>>> {
  const map = new Map<string, Array<Record<string, any>>>();
  if (orderIds.length === 0) return map;
  const cols =
    mode === "timeline"
      ? "order_id, event AS label, created AS at"
      : "order_id, event, delivery, revision";
  for (let i = 0; i < orderIds.length; i += 80) {
    const chunk = orderIds.slice(i, i + 80);
    const placeholders = chunk.map((_, idx) => `?${idx + 1}`).join(",");
    const res = await db
      .prepare(
        `SELECT ${cols} FROM shop_updates WHERE order_id IN (${placeholders}) ORDER BY revision DESC`,
      )
      .bind(...chunk)
      .all<Record<string, any>>();
    for (const row of res.results || []) {
      const id = String(row.order_id);
      let list = map.get(id);
      if (!list) {
        list = [];
        map.set(id, list);
      }
      if (mode === "timeline") {
        list.push({ label: row.label, at: row.at });
      } else {
        list.push({
          event: row.event,
          delivery: row.delivery,
          revision: row.revision,
        });
      }
    }
  }
  return map;
}

function buildQuoteTerms(
  dto: Record<string, any>,
  lines: Array<{ qty: number }>,
  window: { from: string; to: string },
) {
  const q = dto.quote as Record<string, any> | undefined;
  const amount = (x: unknown): x is number =>
    Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 1e9;
  check(
    q &&
      Array.isArray(q.units) &&
      q.units.length === lines.length &&
      q.units.every((x: unknown) => amount(x) && x > 0) &&
      [q.tax, q.freight, q.discount].every(amount),
    "Enter unit prices, tax, discount and freight in whole rupees.",
  );
  check(
    typeof q.expiry === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(q.expiry) &&
      Number.isFinite(Date.parse(q.expiry)) &&
      new Date(q.expiry).toISOString().slice(0, 10) === q.expiry &&
      q.expiry >= todayInIndia() &&
      q.expiry <= window.to,
    "Check the quote expiry date.",
  );
  const total = lines.reduce(
    (sum, l, i) => sum + l.qty * q.units[i],
    q.tax + q.freight - q.discount,
  );
  check(total > 0 && total === dto.price, "Check the itemized quote total.");
  return {
    ...window,
    units: q.units,
    tax: q.tax,
    discount: q.discount,
    freight: q.freight,
    expiry: q.expiry,
    terms: "Cash on delivery. Pay the full amount in cash at handover.",
  };
}

export async function handleOrdersRoute(ctx: ReqCtx): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/preferences") {
    const user = await required(ctx);
    return json(user.preferences || {});
  }

  if (m === "POST" && p === "/api/preferences") {
    const user = await required(ctx);
    const dto = await readJsonBody(req);
    const current = user.preferences || {};
    const addresses =
      dto.addresses === undefined ? current.addresses || [] : dto.addresses;
    const saved = dto.saved === undefined ? current.saved || [] : dto.saved;
    const emailUpdates =
      dto.emailUpdates === undefined ? current.emailUpdates : dto.emailUpdates;
    check(
      Array.isArray(addresses) &&
        addresses.length <= 10 &&
        Array.isArray(saved) &&
        saved.length <= 500 &&
        saved.every((x: unknown) => typeof x === "string" && /^[a-z0-9-]{1,50}$/.test(x)),
    );
    const nextPrefs = {
      addresses: addresses.map((a: Record<string, any>) => details(a)),
      saved: [...new Set(saved)],
      emailUpdates: emailUpdates !== false,
    };
    await env.DB.prepare("UPDATE shop_customers SET preferences = ?2 WHERE id = ?1")
      .bind(user.id, JSON.stringify(nextPrefs))
      .run();
    return json(nextPrefs);
  }

  if (m === "GET" && p === "/api/notifications") {
    const user = await required(ctx);
    const rows = await env.DB.prepare(
      `SELECT u.order_id, u.event, u.created
       FROM shop_updates u
       JOIN shop_orders o ON o.id = u.order_id
       WHERE o.customer = ?1
       ORDER BY u.created DESC LIMIT 50`,
    )
      .bind(user.id)
      .all<Record<string, any>>();
    return json(rows.results || []);
  }

  if (m === "POST" && p === "/api/profile") {
    const user = await required(ctx);
    const profile = details(await readJsonBody(req));
    await env.DB.prepare("UPDATE shop_customers SET profile = ?1 WHERE id = ?2")
      .bind(JSON.stringify(profile), user.id)
      .run();
    return json(profile);
  }

  if (m === "GET" && p === "/api/orders") {
    const user = await required(ctx);
    const size = url.searchParams.get("limit") === "8" ? 8 : 50;
    const offset = parseOffset(url.searchParams.get("offset"));
    const q = String(url.searchParams.get("q") || "").toLowerCase().replace(/^mm-/, "");

    let total: number;
    let page: ReturnType<typeof hydrateOrderRow>[];
    if (!q) {
      const totalRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM shop_orders WHERE customer = ?1",
      )
        .bind(user.id)
        .first<{ cnt: number }>();
      const rows = await env.DB.prepare(
        "SELECT * FROM shop_orders WHERE customer = ?1 ORDER BY created DESC, id ASC LIMIT ?2 OFFSET ?3",
      )
        .bind(user.id, size, offset)
        .all<Record<string, any>>();
      total = Number(totalRow?.cnt || 0);
      page = (rows.results || []).map((r) => hydrateOrderRow(r)!);
    } else {
      const rows = await env.DB.prepare(
        "SELECT * FROM shop_orders WHERE customer = ?1 ORDER BY created DESC, id ASC",
      )
        .bind(user.id)
        .all<Record<string, any>>();
      const matched = (rows.results || [])
        .map((r) => hydrateOrderRow(r)!)
        .filter((o) =>
          `${o.id}${JSON.stringify(o.lines)}${o.status}${o.created.slice(0, 10)}`
            .toLowerCase()
            .includes(q),
        );
      total = matched.length;
      page = matched.slice(offset, offset + size);
    }

    const orderList = page.filter((o): o is NonNullable<typeof o> => Boolean(o));
    const timelines = await fetchUpdatesForOrders(
      env.DB,
      orderList.map((o) => o.id),
      "timeline",
    );
    const items = orderList.map((o) => ({
      id: o.id,
      quotes: o.quotes,
      discussion: o.discussion,
      reschedule: o.reschedule,
      payments: o.payments,
      created: o.created,
      updated: o.updated,
      lines: o.lines,
      status: o.status,
      price: o.price,
      tracking: o.tracking,
      contact: o.contact,
      cancellation: o.cancellation,
      revision: o.revision,
      mock_shipment: o.mock_shipment,
      manual_workflow: o.manual_workflow,
      quote_window: o.quote_window,
      manual_shipment: o.manual_shipment,
      timeline: timelines.get(o.id) || [],
    }));

    return pagedJson(items, total, offset);
  }

  if (m === "POST" && p === "/api/orders") {
    const user = await required(ctx);
    await checkRateLimit(env, req, "orders", 20, 600, user.id);
    const dto = await readJsonBody(req);
    const contact = details(dto);
    const lines = orderLines(dto.items, await listCatalog(env, false));
    check(
      isId(dto.requestId) && normalize(dto.email) === user.email,
      "Verify your email and try again.",
    );

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const contactStr = JSON.stringify(contact);
    const linesStr = JSON.stringify(lines);

    const inserted = await env.DB.prepare(
      `INSERT INTO shop_orders(id, customer, request_id, contact, lines, status, created, updated, manual_workflow)
       VALUES(?1, ?2, ?3, ?4, ?5, 'Received', ?6, ?6, 1)
       ON CONFLICT(customer, request_id) DO NOTHING
       RETURNING id`,
    )
      .bind(id, user.id, dto.requestId, contactStr, linesStr, nowIso)
      .first<{ id: string }>();

    if (inserted) {
      await env.DB.prepare("UPDATE shop_customers SET profile = ?2 WHERE id = ?1")
        .bind(user.id, contactStr)
        .run();
      await queueOrderUpdate(env.DB, inserted.id, 0, "Received", null, "");
      ctx.ctx.waitUntil(dispatchUpdate(env, inserted.id, 0));
      await logAudit(env.DB, user.id, "/orders", inserted.id);
      return json({ id: inserted.id, created: true });
    }

    const prev = await env.DB.prepare(
      `SELECT id, contact, lines FROM shop_orders
       WHERE customer = ?1 AND request_id = ?2`,
    )
      .bind(user.id, dto.requestId)
      .first<{ id: string; contact: string; lines: string }>();
    check(
      prev &&
        jsonDeepEqual(parseJson(prev.contact, {}), contact) &&
        jsonDeepEqual(parseJson(prev.lines, []), lines),
      "This request changed. Refresh your history before trying again.",
      409,
    );
    return json({ id: prev.id, created: false });
  }

  if (m === "POST" && p === "/api/orders/guest") {
    await checkRateLimit(env, req, "guest_orders", 10, 600);
    const dto = await readJsonBody(req);
    const contact = details(dto);
    const lines = orderLines(dto.items, await listCatalog(env, false));
    check(isId(dto.requestId), "Check your request and try again.");

    const existingUser = await who(ctx);
    const nowIso = new Date().toISOString();
    const contactStr = JSON.stringify(contact);
    const linesStr = JSON.stringify(lines);

    if (existingUser) {
      const orderId = crypto.randomUUID();
      const inserted = await env.DB.prepare(
        `INSERT INTO shop_orders(id, customer, request_id, contact, lines, status, created, updated, manual_workflow)
         VALUES(?1, ?2, ?3, ?4, ?5, 'Received', ?6, ?6, 1)
         ON CONFLICT(customer, request_id) DO NOTHING
         RETURNING id`,
      )
        .bind(orderId, existingUser.id, dto.requestId, contactStr, linesStr, nowIso)
        .first<{ id: string }>();

      if (inserted) {
        const curPrefs = existingUser.preferences || {};
        const nextAddresses =
          Array.isArray(curPrefs.addresses) && curPrefs.addresses.length > 0
            ? curPrefs.addresses
            : [contact];
        const nextPrefs = {
          addresses: nextAddresses,
          saved: Array.isArray(curPrefs.saved) ? curPrefs.saved : [],
          emailUpdates: curPrefs.emailUpdates !== false,
        };
        await env.DB.prepare(
          "UPDATE shop_customers SET profile = ?2, preferences = ?3 WHERE id = ?1",
        )
          .bind(existingUser.id, contactStr, JSON.stringify(nextPrefs))
          .run();
        await queueOrderUpdate(env.DB, inserted.id, 0, "Received", null, "");
        ctx.ctx.waitUntil(dispatchUpdate(env, inserted.id, 0));
        await logAudit(env.DB, existingUser.id, "/orders/guest", inserted.id);
        return json({ id: inserted.id, created: true });
      }

      const prev = await env.DB.prepare(
        `SELECT id, contact, lines FROM shop_orders
         WHERE customer = ?1 AND request_id = ?2`,
      )
        .bind(existingUser.id, dto.requestId)
        .first<{ id: string; contact: string; lines: string }>();
      check(
        prev &&
          jsonDeepEqual(parseJson(prev.contact, {}), contact) &&
          jsonDeepEqual(parseJson(prev.lines, []), lines),
        "This request changed. Refresh your history before trying again.",
        409,
      );
      return json({ id: prev.id, created: false });
    }

    const prevGuest = await env.DB.prepare(
      `SELECT o.id, o.contact, o.lines, c.email
       FROM shop_orders o
       JOIN shop_customers c ON c.id = o.customer
       WHERE o.request_id = ?1`,
    )
      .bind(dto.requestId)
      .first<{ id: string; contact: string; lines: string; email: string }>();
    if (prevGuest && isPhoneAccountEmail(prevGuest.email)) {
      check(
        jsonDeepEqual(parseJson(prevGuest.contact, {}), contact) &&
          jsonDeepEqual(parseJson(prevGuest.lines, []), lines),
        "This request changed. Refresh your history before trying again.",
        409,
      );
      return json({ id: prevGuest.id, created: false });
    }

    const customerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    const guestEmail = `phone-${contact.phone}-${customerId.slice(0, 8)}@guest.maharajamasala.local`;
    const prefsStr = JSON.stringify({
      addresses: [contact],
      saved: [],
      emailUpdates: false,
    });

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO shop_customers(id, email, google_sub, profile, preferences)
         VALUES(?1, ?2, NULL, ?3, ?4)`,
      ).bind(customerId, guestEmail, contactStr, prefsStr),
      env.DB.prepare(
        `INSERT INTO shop_orders(id, customer, request_id, contact, lines, status, created, updated, manual_workflow)
         VALUES(?1, ?2, ?3, ?4, ?5, 'Received', ?6, ?6, 1)`,
      ).bind(orderId, customerId, dto.requestId, contactStr, linesStr, nowIso),
    ]);

    const { cookie } = await issueCustomerSession(ctx, customerId, 30, false);
    await queueOrderUpdate(env.DB, orderId, 0, "Received", null, "");
    ctx.ctx.waitUntil(dispatchUpdate(env, orderId, 0));
    await logAudit(env.DB, customerId, "/orders/guest", orderId);
    return json(
      { id: orderId, created: true, guestAccount: true },
      { status: 201, setCookies: [cookie] },
    );
  }

  if (m === "GET" && /^\/api\/orders\/[^/]+\/invoice$/.test(p)) {
    const user = await required(ctx);
    const id = p.split("/")[3];
    check(isId(id), "Order unavailable.", 404);
    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order && (order.customer === user.id || isSeller(env, user)),
      "Order unavailable.",
      404,
    );
    const o: Record<string, any> = { ...order };
    const versionParam = url.searchParams.get("version");
    const receiptParam = url.searchParams.get("receipt");
    const confirmParam = url.searchParams.get("confirm");

    if (versionParam) {
      const n = Number(versionParam);
      check(
        Number.isInteger(n) && n > 0 && o.quotes?.[n - 1] && !receiptParam,
        "Version unavailable.",
        404,
      );
      const v = o.quotes[n - 1];
      o.quote_window = v.terms;
      o.price = v.total;
      o.version = n;
      o.issued = v.at;
    }
    check(
      o.version || receiptParam || (o.price && o.status !== "Cancelled"),
      "Invoice unavailable.",
      409,
    );
    if (receiptParam) {
      o.receipt = (o.payments || []).find(
        (x: any) =>
          x.receipt === receiptParam &&
          !["Refund pending", "Refund approved", "Settled"].includes(x.kind),
      );
      check(o.receipt, "Receipt unavailable.", 404);
    }
    o.confirmation =
      !o.version &&
      confirmParam === "1" &&
      ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(o.status);

    const { filename, bytes } = renderInvoicePdf(o);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (m === "GET" && /^\/api\/orders\/[^/]+\/handover$/.test(p)) {
    const user = await required(ctx);
    await checkRateLimit(env, req, "handover", 30, 600, user.id);
    const id = p.split("/")[3];
    check(isId(id));
    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.customer === user.id &&
        order.challenge &&
        order.valid_until &&
        Date.parse(order.valid_until) > Date.now() &&
        order.tries < 5 &&
        order.manual_shipment?.status === "Out for delivery",
      "Code unavailable. Ask dispatch for a new code.",
      409,
    );
    return json({
      code: await deliveryCode(
        authSecretOf(
          env.AUTH_SECRET,
          env.ALLOW_DEV_OTP === "true" && isLocalRequest(ctx),
        ),
        id,
        order.challenge,
      ),
      until: order.valid_until,
    });
  }

  if (m === "POST" && p === "/api/orders/cancel") {
    const user = await required(ctx);
    const dto = await readJsonBody(req);
    checkOrderVersion(dto.id, dto.revision);
    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.customer === user.id &&
        order.revision === dto.revision &&
        order.cancellation === "" &&
        ["Received", "Reviewing", "Priced", "Confirmed"].includes(order.status),
      "Cancellation unavailable. Refresh your orders.",
      409,
    );
    const nowIso = new Date().toISOString();
    const nextRev = order.revision + 1;
    const nextAct = [
      ...order.activity,
      { at: nowIso, status: "Cancellation requested" },
    ];
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET cancellation = 'Requested', updated = ?3, revision = ?4, activity = ?5
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(order.id, order.revision, nowIso, nextRev, JSON.stringify(nextAct))
      .first();
    check(upd, "Cancellation unavailable. Refresh your orders.", 409);
    await queueOrderUpdate(
      env.DB,
      order.id,
      nextRev,
      "Cancellation requested",
      order.price,
      order.tracking,
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, user.id, "/orders/cancel", order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "POST" && p === "/api/orders/accept") {
    const user = await required(ctx);
    const dto = await readJsonBody(req);
    checkOrderVersion(dto.id, dto.revision);
    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    const expiry = order?.quote_window?.expiry || order?.quote_window?.to || "";
    check(
      order &&
        order.customer === user.id &&
        order.revision === dto.revision &&
        order.status === "Priced" &&
        order.manual_workflow &&
        order.price !== null &&
        order.cancellation !== "Requested" &&
        expiry >= todayInIndia(),
      "This quote changed or expired. Refresh and review the latest quote.",
      409,
    );
    const nowIso = new Date().toISOString();
    const nextRev = order.revision + 1;
    const nextAct = [...order.activity, { status: "Quote accepted", at: nowIso }];
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET status = 'Confirmed', revision = ?3, updated = ?4, activity = ?5
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(order.id, order.revision, nextRev, nowIso, JSON.stringify(nextAct))
      .first();
    check(upd, "This quote changed or expired. Refresh and review the latest quote.", 409);
    await queueOrderUpdate(
      env.DB,
      order.id,
      nextRev,
      "Quote accepted",
      order.price,
      order.tracking,
      { window: order.quote_window },
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, user.id, "/orders/accept", order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "POST" && p === "/api/orders/respond") {
    const user = await required(ctx);
    const dto = await readJsonBody(req);
    check(
      isId(dto.id) &&
        Number.isInteger(dto.revision) &&
        ["Decline", "Revise"].includes(String(dto.decision)),
    );
    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.customer === user.id &&
        order.revision === dto.revision &&
        order.status === "Priced" &&
        order.manual_workflow &&
        order.cancellation !== "Requested",
      "Refresh this quote.",
      409,
    );
    const nowIso = new Date().toISOString();
    const note = cleanText(dto.note ?? "", 500);
    const event =
      dto.decision === "Decline" ? "Quote declined" : "Revision requested";
    const nextStatus = dto.decision === "Decline" ? "Cancelled" : "Reviewing";
    const nextRev = order.revision + 1;
    const nextDisc = [
      ...order.discussion,
      { by: "Customer", message: `${event} ${note}`.trim(), at: nowIso },
    ];
    const nextAct = [
      ...order.activity,
      { at: nowIso, status: event, feedback: note, previous: order.quote_window },
    ];
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET status = ?3, price = NULL, quote_window = NULL, discussion = ?4,
           revision = ?5, updated = ?6, activity = ?7
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(
        order.id,
        order.revision,
        nextStatus,
        JSON.stringify(nextDisc),
        nextRev,
        nowIso,
        JSON.stringify(nextAct),
      )
      .first();
    check(upd, "Refresh this quote.", 409);
    await queueOrderUpdate(env.DB, order.id, nextRev, event, null, order.tracking);
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, user.id, "/orders/respond", order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "GET" && p === "/api/changes") {
    const user = await required(ctx);
    const scope = url.searchParams.get("scope");
    let stmt: D1PreparedStatement;
    if (scope === "admin") {
      check(isSeller(env, user), "Seller access required.", 403);
      stmt = env.DB.prepare("SELECT MAX(updated) AS latest, COUNT(*) AS total FROM shop_orders");
    } else if (scope === "partner") {
      check(await isPartner(env, user), "Delivery partner access required.", 403);
      stmt = env.DB.prepare(
        "SELECT MAX(updated) AS latest, COUNT(*) AS total FROM shop_orders WHERE delivery_partner = ?1",
      ).bind(user.id);
    } else {
      stmt = env.DB.prepare(
        "SELECT MAX(updated) AS latest, COUNT(*) AS total FROM shop_orders WHERE customer = ?1",
      ).bind(user.id);
    }
    const res = await stmt.first<{ latest: string | null; total: number }>();
    return json({ latest: res?.latest || null, total: Number(res?.total || 0) });
  }

  if (m === "GET" && p === "/api/seller/orders") {
    await requireSeller(ctx);
    const q = String(url.searchParams.get("q") || "").toLowerCase().replace(/^mm-/, "");
    const status = String(url.searchParams.get("status") || "");
    const offset = parseOffset(url.searchParams.get("offset"));
    const sort = url.searchParams.get("sort") === "oldest" ? 1 : -1;

    const rows = await env.DB.prepare(
      `SELECT o.*, c.email AS customer_email
       FROM shop_orders o
       JOIN shop_customers c ON c.id = o.customer`,
    ).all<Record<string, any>>();

    const matched = (rows.results || [])
      .map((r) => ({ order: hydrateOrderRow(r)!, email: String(r.customer_email) }))
      .filter(({ order: o, email }) => {
        if (q) {
          const hay = `${o.id}${o.status}${JSON.stringify(o.contact)}${JSON.stringify(o.lines)}${email}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (!status) return true;
        if (status === "requests") return o.cancellation === "Requested";
        if (status === "active") {
          return !["Delivered", "Closed", "Cancelled"].includes(o.status);
        }
        return o.status === status;
      })
      .sort((a, b) => {
        const cmp = a.order.created.localeCompare(b.order.created);
        return cmp !== 0 ? cmp * sort : a.order.id.localeCompare(b.order.id);
      });

    const page = matched.slice(offset, offset + 50);
    const noticesMap = await fetchUpdatesForOrders(
      env.DB,
      page.map(({ order }) => order.id),
      "notices",
    );
    const items = page.map(({ order: o, email }) => ({
      ...o,
      notices: noticesMap.get(o.id) || [],
      email,
    }));

    if (url.searchParams.get("summary") !== "1") {
      return pagedJson(items, matched.length, offset);
    }

    const days = [7, 30].includes(Number(url.searchParams.get("days")))
      ? Number(url.searchParams.get("days"))
      : 0;
    const cutoffMs = days > 0 ? Date.now() - days * 86_400_000 : 0;

    let periodTotal = 0;
    let delivered = 0;
    let revenue = 0;
    let outstanding = 0;
    let cancelled = 0;
    let received = 0;
    let active = 0;
    let completed = 0;
    let requests = 0;
    const topMap = new Map<string, number>();

    for (const { order: o } of matched) {
      const inPeriod = days === 0 || Date.parse(o.created) >= cutoffMs;
      const isDeliv =
        o.status === "Delivered" ||
        (o.status === "Closed" &&
          o.activity.some((a) => a.status === "Delivered"));
      if (inPeriod) {
        periodTotal += 1;
        if (isDeliv) {
          delivered += 1;
          revenue += Number(o.price || 0);
          for (const ln of o.lines) {
            topMap.set(ln.name, (topMap.get(ln.name) || 0) + Number(ln.qty || 0));
          }
        }
        if (["Priced", "Confirmed", "Dispatched"].includes(o.status)) {
          outstanding += Number(o.price || 0);
        }
        if (o.status === "Cancelled") cancelled += 1;
      }
      if (o.status === "Received") received += 1;
      if (!["Delivered", "Closed", "Cancelled"].includes(o.status)) active += 1;
      if (o.status === "Delivered") completed += 1;
      if (o.cancellation === "Requested") requests += 1;
    }

    const top = [...topMap.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3);

    return json(
      {
        items,
        summary: {
          period_total: periodTotal,
          delivered,
          revenue,
          outstanding,
          cancelled,
          received,
          active,
          completed,
          requests,
          top: top.length ? top : null,
        },
      },
      {
        headers: {
          "X-Total-Count": String(matched.length),
          "X-Page-Offset": String(offset),
        },
      },
    );
  }

  if (m === "POST" && p === "/api/seller/orders") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    const { id, status, price, tracking, internal_note, revision } = dto;
    check(
      Number.isSafeInteger(revision) &&
        revision >= 0 &&
        revision < 2147483647 &&
        typeof tracking === "string" &&
        tracking.length <= 150 &&
        typeof internal_note === "string" &&
        internal_note.length <= 1500,
      "Check the tracking details and note.",
    );
    check(
      isId(id) &&
        SELLER_STATUSES.includes(String(status)) &&
        (price === null ||
          (Number.isInteger(price) && price > 0 && price < 1_000_000_000)) &&
        (status !== "Priced" || price !== null),
      "Check price and status.",
    );

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(id)
      .first<Record<string, any>>();
    const before = hydrateOrderRow(row);
    check(
      before && before.revision === revision && before.status !== "Cancelled",
      "Order changed. Reopen the latest version.",
      409,
    );
    check(
      !before.mock_shipment ||
        ((status === before.status ||
          (before.status === "Delivered" && status === "Closed")) &&
          tracking.trim() === before.tracking),
      "Use the shipment controls to update simulated delivery.",
    );

    const decision = String(dto.decision || "");
    const pending = before.cancellation === "Requested";
    check(
      pending
        ? ["Approve", "Decline"].includes(decision) && status === before.status
        : !decision,
      "Review the cancellation request first.",
    );
    const finalStatus = decision === "Approve" ? "Cancelled" : String(status);
    const cancellation =
      decision === "Approve"
        ? "Approved"
        : decision === "Decline"
          ? "Declined"
          : before.cancellation;

    let window = before.quote_window;
    if (before.manual_workflow) {
      const allowed: Record<string, string[]> = {
        Received: ["Received", "Reviewing", "Priced"],
        Reviewing: ["Reviewing", "Priced"],
        Priced: ["Priced"],
        Confirmed: ["Confirmed"],
        Dispatched: ["Dispatched"],
        Delivered: ["Delivered", "Closed"],
        Closed: ["Closed"],
      };
      check(
        allowed[before.status]?.includes(String(status)) &&
          tracking.trim() === before.tracking,
        "Use customer acceptance and the delivery controls to advance this order.",
      );
      if (status === "Priced" && !pending) {
        const q = dto.quote as Record<string, any> | undefined;
        const sameQuote =
          before.status === "Priced" &&
          before.quote_window &&
          price === before.price &&
          dto.from === before.quote_window.from &&
          dto.to === before.quote_window.to &&
          q?.expiry === before.quote_window.expiry &&
          q?.freight === before.quote_window.freight &&
          q?.tax === before.quote_window.tax &&
          q?.discount === before.quote_window.discount &&
          jsonDeepEqual(q?.units, before.quote_window.units);
        if (!sameQuote) {
          window = buildQuoteTerms(
            dto,
            before.lines,
            deliveryWindow({ from: dto.from, to: dto.to }),
          );
          check(
            dto.stockChecked === true,
            "Confirm availability before sending the quote.",
          );
        }
      }
      if (
        ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(before.status)
      ) {
        check(price === before.price, "An accepted quote cannot be repriced.");
      }
    }
    if (
      before.manual_workflow &&
      (pending || ["Received", "Reviewing"].includes(String(status)))
    ) {
      check(price === before.price, "Use a priced quote to change the total.");
    }

    const windowChanged = !jsonDeepEqual(window, before.quote_window);
    const event =
      decision === "Decline"
        ? "Cancellation declined"
        : finalStatus !== before.status
          ? finalStatus
          : windowChanged ||
              before.price !== price ||
              before.tracking !== tracking.trim()
            ? status === "Priced"
              ? "Quote revised"
              : "Order updated"
            : null;

    const nowIso = new Date().toISOString();
    const nextRev = before.revision + 1;
    const nextQuotes =
      finalStatus === "Priced" && windowChanged
        ? [...before.quotes, { terms: window, total: price, at: nowIso }]
        : before.quotes;
    const nextReminded = windowChanged ? 0 : before.reminded ? 1 : 0;
    const nextAct = [
      ...before.activity,
      {
        at: nowIso,
        status: event ?? finalStatus,
        price,
        tracking: tracking.trim(),
        note_changed: before.internal_note !== internal_note.trim(),
      },
    ];

    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET price = ?3, status = ?4, updated = ?5, tracking = ?6,
           internal_note = ?7, cancellation = ?8, quotes = ?9, reminded = ?10,
           quote_window = ?11, revision = ?12, activity = ?13
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(
        before.id,
        before.revision,
        price,
        finalStatus,
        nowIso,
        tracking.trim(),
        internal_note.trim(),
        cancellation,
        JSON.stringify(nextQuotes),
        nextReminded,
        window ? JSON.stringify(window) : null,
        nextRev,
        JSON.stringify(nextAct),
      )
      .first();
    check(upd, "Order changed. Refresh the list and review the latest version.", 409);

    const deliveryDetails = window ? { window } : null;
    if (event) {
      await queueOrderUpdate(
        env.DB,
        before.id,
        nextRev,
        event,
        price,
        tracking.trim(),
        deliveryDetails,
      );
      ctx.ctx.waitUntil(dispatchUpdate(env, before.id, nextRev));
    }
    await logAudit(env.DB, actor.id, "/seller/orders", before.id);
    return json({
      id: before.id,
      revision: nextRev,
      price,
      tracking: tracking.trim(),
      event,
      delivery_details: deliveryDetails,
    });
  }

  if (m === "POST" && p === "/api/seller/call-action") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    checkOrderVersion(dto.id, dto.revision);
    const action = String(dto.action || "");
    check(
      [
        "declineUnserviceable",
        "confirmByCall",
        "dispatchByCall",
        "deliverByCall",
      ].includes(action),
      "Invalid phone action.",
    );

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const before = hydrateOrderRow(row);
    check(
      before &&
        before.revision === dto.revision &&
        before.status !== "Cancelled" &&
        before.cancellation !== "Requested",
      "Order changed or has a pending cancellation. Refresh first.",
      409,
    );

    const nowIso = new Date().toISOString();
    const nextRev = before.revision + 1;
    let nextStatus = before.status;
    let nextPrice = before.price;
    let nextWindow = before.quote_window;
    let nextTracking = before.tracking;
    let nextDiscussion = before.discussion;
    let nextPayments = before.payments;
    let nextAct = before.activity;
    let event = "";

    if (action === "declineUnserviceable") {
      check(
        ["Received", "Reviewing", "Priced"].includes(before.status),
        "Only pending requests can be marked not serviceable.",
        409,
      );
      const note = cleanReason(dto.note, 5);
      nextStatus = "Cancelled";
      nextPrice = null;
      nextWindow = null;
      nextDiscussion = [
        ...before.discussion,
        { by: "Seller", message: `Order closed after call: ${note}`, at: nowIso },
      ];
      nextAct = [
        ...before.activity,
        { at: nowIso, status: "Declined (Not serviceable)", note },
      ];
      event = "Order declined";
    } else if (action === "confirmByCall") {
      check(
        ["Received", "Reviewing", "Priced"].includes(before.status),
        "This order cannot be confirmed by call from its current status.",
        409,
      );
      const price = Number(dto.price);
      check(
        Number.isSafeInteger(price) && price > 0 && price < 1_000_000_000,
        "Enter the agreed total in whole rupees.",
      );
      const note = cleanReason(dto.note, 3);
      nextStatus = "Confirmed";
      nextPrice = price;
      nextDiscussion = [
        ...before.discussion,
        {
          by: "Seller",
          message: `Confirmed by phone call (₹${price.toLocaleString("en-IN")}): ${note}`,
          at: nowIso,
        },
      ];
      nextAct = [
        ...before.activity,
        { at: nowIso, status: "Confirmed by call", price, note },
      ];
      event = "Confirmed by call";
    } else if (action === "dispatchByCall") {
      check(
        before.status === "Confirmed" && !before.manual_shipment,
        "Use the delivery partner panel for assigned shipments.",
        409,
      );
      const tracking = cleanText(dto.tracking ?? "", 150);
      const note = cleanReason(dto.note, 3);
      nextStatus = "Dispatched";
      nextTracking = tracking;
      nextAct = [
        ...before.activity,
        { at: nowIso, status: "Dispatched (phone-managed)", tracking, note },
      ];
      event = "Dispatched";
    } else if (action === "deliverByCall") {
      check(
        before.status === "Dispatched" &&
          !before.manual_shipment &&
          before.price !== null &&
          before.price > 0 &&
          before.payments.length === 0,
        "Only phone-managed dispatched orders without cash entries can be completed here.",
        409,
      );
      const note = cleanReason(dto.note, 3);
      nextPayments = [
        ...before.payments,
        {
          amount: before.price,
          kind: "Collected",
          method: "COD",
          at: nowIso,
          receipt: crypto.randomUUID(),
          reference: `Phone-managed handover: ${note}`,
        },
      ];
      nextStatus = "Delivered";
      nextAct = [
        ...before.activity,
        { at: nowIso, status: "Delivered (phone-managed)", price: before.price, note },
      ];
      event = "Delivered";
    }

    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET status = ?3, price = ?4, quote_window = ?5, tracking = ?6,
           discussion = ?7, payments = ?8, activity = ?9, revision = ?10, updated = ?11
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(
        before.id,
        before.revision,
        nextStatus,
        nextPrice,
        nextWindow ? JSON.stringify(nextWindow) : null,
        nextTracking,
        JSON.stringify(nextDiscussion),
        JSON.stringify(nextPayments),
        JSON.stringify(nextAct),
        nextRev,
        nowIso,
      )
      .first();
    check(upd, "Order changed. Refresh and retry.", 409);

    await queueOrderUpdate(
      env.DB,
      before.id,
      nextRev,
      event,
      nextPrice,
      nextTracking,
      nextWindow ? { window: nextWindow } : null,
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, before.id, nextRev));
    await logAudit(env.DB, actor.id, `/seller/call-action ${action}`, before.id);
    return json({
      id: before.id,
      revision: nextRev,
      status: nextStatus,
      price: nextPrice,
      event,
    });
  }

  if (m === "POST" && p === "/api/seller/retry") {
    await requireSeller(ctx);
    const dto = await readJsonBody(req);
    checkOrderVersion(dto.id, dto.revision);
    const delivery = await dispatchUpdate(env, String(dto.id), Number(dto.revision));
    check(delivery, "Notification already sent or unavailable.", 409);
    return json({ delivery });
  }

  if (m === "GET" && p === "/api/seller/notifications") {
    await requireSeller(ctx);
    const rows = await env.DB.prepare(
      `SELECT order_id, event, created FROM shop_updates
       UNION ALL
       SELECT id AS order_id, source || ' enquiry' AS event, created FROM shop_enquiries
       ORDER BY created DESC LIMIT 50`,
    ).all<Record<string, any>>();
    return json(rows.results || []);
  }

  if (m === "POST" && p === "/api/internal/cron") {
    const provided = req.headers.get("x-cron-secret") || "";
    check(
      Boolean(env.CRON_SECRET && safeEqual(provided, env.CRON_SECRET)),
      "Unauthorized cron trigger.",
      401,
    );
    return json(await runCronTick(env));
  }

  return null;
}
