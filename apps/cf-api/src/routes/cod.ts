import { todayInIndia } from "@maharaja/shared";
import { authSecretOf, codeHash, randomOtp6, safeEqual, sha256Hex } from "../crypto";
import { hydrateOrderRow, logAudit, queueOrderUpdate } from "../db";
import {
  AppError,
  check,
  checkRateLimit,
  cleanReason,
  deliveryWindow,
  isId,
  isLocalRequest,
  json,
  readJsonBody,
} from "../http";
import { dispatchUpdate, isEmailConfigured, permitsEmail, sendCode } from "../mail";
import type { ReqCtx } from "../types";
import { required, requireSeller } from "./auth";

export async function verifyApproval(
  ctx: ReqCtx,
  body: { id: string; revision: number; approval?: string },
  action: string,
): Promise<AppError | undefined> {
  const sid = ctx.cookies.shop ? await sha256Hex(ctx.cookies.shop) : "";
  const nowIso = new Date().toISOString();
  const s = await ctx.env.DB.prepare(
    `UPDATE shop_sessions
     SET approval_tries = approval_tries + 1
     WHERE digest = ?1 AND approval_until > ?2 AND approval_tries < 5
     RETURNING approval`,
  )
    .bind(sid, nowIso)
    .first<{ approval: string | null }>();

  const expected = await codeHash(
    authSecretOf(
      ctx.env.AUTH_SECRET,
      ctx.env.ALLOW_DEV_OTP === "true" && isLocalRequest(ctx),
    ),
    `${body.id}/${body.revision}/${action}`,
    String(body.approval ?? ""),
  );

  if (!s?.approval || !safeEqual(s.approval, expected)) {
    return new AppError("Request a fresh admin code or check the code.", 403);
  }
  await ctx.env.DB.prepare(
    "UPDATE shop_sessions SET approval = NULL, approval_until = NULL WHERE digest = ?1",
  )
    .bind(sid)
    .run();
  return undefined;
}

export async function handleCodRoute(ctx: ReqCtx): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/devices") {
    const user = await required(ctx);
    const sid = ctx.cookies.shop ? await sha256Hex(ctx.cookies.shop) : "";
    const nowIso = new Date().toISOString();
    const rows = await env.DB.prepare(
      `SELECT digest, device_id, device, started, seen
       FROM shop_sessions
       WHERE customer = ?1 AND expires > ?2
       ORDER BY started DESC`,
    )
      .bind(user.id, nowIso)
      .all<Record<string, any>>();
    return json(
      (rows.results || []).map((r) => ({
        device_id: r.device_id,
        device: r.device,
        started: r.started,
        seen: r.seen,
        current: r.digest === sid,
      })),
    );
  }

  if (m === "POST" && p === "/api/devices/remove") {
    const user = await required(ctx);
    const body = await readJsonBody(req);
    const deviceId = String(body.id || "");
    check(isId(deviceId));
    const sid = ctx.cookies.shop ? await sha256Hex(ctx.cookies.shop) : "";
    const removed = await env.DB.prepare(
      `DELETE FROM shop_sessions
       WHERE customer = ?1 AND device_id = ?2 AND digest <> ?3
       RETURNING device_id AS id`,
    )
      .bind(user.id, deviceId, sid)
      .first<{ id: string }>();
    check(removed, "Session unavailable.", 409);
    await logAudit(env.DB, user.id, "/devices/remove", deviceId);
    return json(removed);
  }

  if (m === "POST" && (p === "/api/orders/message" || p === "/api/seller/message")) {
    const asSeller = p === "/api/seller/message";
    const actor = asSeller ? await requireSeller(ctx) : await required(ctx);
    await checkRateLimit(env, req, "order_msg", 30, 300, actor.id);
    const dto = await readJsonBody(req);
    check(isId(dto.id) && Number.isInteger(dto.revision));
    const message = cleanReason(dto.message);

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.revision === dto.revision &&
        (asSeller || order.customer === actor.id) &&
        ["Received", "Reviewing", "Priced"].includes(order.status) &&
        order.cancellation !== "Requested" &&
        order.discussion.length < 100,
      "Refresh the quote.",
      409,
    );

    const nowIso = new Date().toISOString();
    const nextDisc = [
      ...order.discussion,
      { by: asSeller ? "Seller" : "Customer", message, at: nowIso },
    ];
    const nextRev = order.revision + 1;
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET discussion = ?3, revision = ?4, updated = ?5
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(order.id, order.revision, JSON.stringify(nextDisc), nextRev, nowIso)
      .first();
    check(upd, "Refresh the quote.", 409);

    await queueOrderUpdate(
      env.DB,
      order.id,
      nextRev,
      "Quote message",
      order.price,
      order.tracking,
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, actor.id, p, order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "POST" && p === "/api/orders/reschedule") {
    const user = await required(ctx);
    await checkRateLimit(env, req, "reschedule", 15, 300, user.id);
    const dto = await readJsonBody(req);
    check(isId(dto.id) && Number.isInteger(dto.revision));
    const dates = deliveryWindow(dto);
    check(dates.from >= todayInIndia(), "Choose a future date.");

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    const msStatus = order?.manual_shipment?.status || "";
    check(
      order &&
        order.customer === user.id &&
        order.revision === dto.revision &&
        order.manual_workflow &&
        ["Confirmed", "Dispatched"].includes(order.status) &&
        order.cancellation !== "Requested" &&
        !order.reschedule &&
        !["Out for delivery", "Exception requested", "Returning"].includes(msStatus),
      "Rescheduling unavailable. Refresh your order.",
      409,
    );

    const nowIso = new Date().toISOString();
    const nextRev = order.revision + 1;
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET reschedule = ?3, revision = ?4, updated = ?5
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(order.id, order.revision, JSON.stringify(dates), nextRev, nowIso)
      .first();
    check(upd, "Rescheduling unavailable. Refresh your order.", 409);

    await queueOrderUpdate(
      env.DB,
      order.id,
      nextRev,
      "Schedule requested",
      order.price,
      order.tracking,
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, user.id, p, order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "POST" && p === "/api/seller/schedule") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    check(
      isId(dto.id) &&
        Number.isInteger(dto.revision) &&
        ["Approve", "Decline"].includes(String(dto.decision)),
    );
    const yes = dto.decision === "Approve";

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.revision === dto.revision &&
        ["Confirmed", "Dispatched"].includes(order.status) &&
        order.reschedule &&
        (!yes || order.reschedule.from >= todayInIndia()),
      "Refresh the order or decline an expired request.",
      409,
    );

    const nextWindow = yes
      ? { ...(order.quote_window || {}), ...order.reschedule }
      : order.quote_window;
    const nextShipment =
      yes && order.manual_shipment
        ? { ...order.manual_shipment, window: order.reschedule }
        : order.manual_shipment;
    const nowIso = new Date().toISOString();
    const nextRev = order.revision + 1;
    const event = yes ? "Schedule approved" : "Schedule declined";

    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET quote_window = ?3, manual_shipment = ?4, reschedule = NULL, revision = ?5, updated = ?6
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(
        order.id,
        order.revision,
        nextWindow ? JSON.stringify(nextWindow) : null,
        nextShipment ? JSON.stringify(nextShipment) : null,
        nextRev,
        nowIso,
      )
      .first();
    check(upd, "Refresh the order.", 409);

    await queueOrderUpdate(
      env.DB,
      order.id,
      nextRev,
      event,
      order.price,
      order.tracking,
      { window: nextWindow },
    );
    ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    await logAudit(env.DB, actor.id, `/seller/schedule ${dto.decision}`, order.id);
    return json({ id: order.id, revision: nextRev });
  }

  if (m === "POST" && p === "/api/seller/approval") {
    const actor = await requireSeller(ctx);
    await checkRateLimit(env, req, "seller_approval", 15, 600, actor.id);
    check(permitsEmail(env, actor.email), "Approval email is restricted during testing.", 403);
    check(isEmailConfigured(env), "Email sign-in is not configured.", 503);
    const dto = await readJsonBody(req);
    check(
      isId(dto.id) &&
        Number.isInteger(dto.revision) &&
        ["approveException", "Refunded", "Settled"].includes(String(dto.action)),
    );
    const code = randomOtp6();
    const isLocal = isLocalRequest(ctx);
    const digest = await codeHash(
      authSecretOf(env.AUTH_SECRET, env.ALLOW_DEV_OTP === "true" && isLocal),
      `${dto.id}/${dto.revision}/${dto.action}`,
      code,
    );
    const sid = ctx.cookies.shop ? await sha256Hex(ctx.cookies.shop) : "";
    const fiveMin = new Date(Date.now() + 300_000).toISOString();
    const fourMin = new Date(Date.now() + 240_000).toISOString();

    const updated = await env.DB.prepare(
      `UPDATE shop_sessions
       SET approval = ?2, approval_until = ?3, approval_tries = 0
       WHERE digest = ?1 AND (approval_until IS NULL OR approval_until < ?4)
       RETURNING device_id`,
    )
      .bind(sid, digest, fiveMin, fourMin)
      .first();
    check(updated, "Wait a minute before sending another approval code.", 429);

    try {
      await sendCode(
        env,
        actor.email,
        code,
        `Admin approval for ${dto.action} on MM-${dto.id.slice(0, 8).toUpperCase()}`,
      );
    } catch {
      await env.DB.prepare(
        "UPDATE shop_sessions SET approval = NULL, approval_until = NULL WHERE digest = ?1 AND approval = ?2",
      )
        .bind(sid, digest)
        .run();
      check(false, "Approval email failed.", 503);
    }
    return json(
      env.ALLOW_DEV_OTP === "true" && !env.RESEND_API_KEY && isLocal
        ? { ok: true, devCode: code }
        : { ok: true },
    );
  }

  if (m === "POST" && p === "/api/seller/payment") {
    const actor = await requireSeller(ctx);
    await checkRateLimit(env, req, "seller_payment", 30, 600, actor.id);
    const dto = await readJsonBody(req);
    check(
      isId(dto.id) &&
        Number.isInteger(dto.revision) &&
        dto.method === "COD" &&
        ["Settled", "Refund approved", "Refunded"].includes(String(dto.kind)),
      "Cash settlement or refund only.",
    );

    const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?1")
      .bind(dto.id)
      .first<Record<string, any>>();
    const order = hydrateOrderRow(row);
    check(
      order &&
        order.revision === dto.revision &&
        ["Delivered", "Closed", "Cancelled"].includes(order.status) &&
        order.price === dto.amount &&
        dto.amount > 0,
      "Check the total or refresh the order.",
      409,
    );

    const last = order.payments.at(-1);
    const expectedPrev: Record<string, string> = {
      Settled: "Collected",
      "Refund approved": "Settled",
      Refunded: "Refund approved",
    };
    check(
      last?.method === "COD" &&
        last.amount === dto.amount &&
        last.kind === expectedPrev[String(dto.kind)],
      "Cash record already processed or out of sequence.",
      409,
    );

    const reference = cleanReason(dto.reference);
    if (dto.kind !== "Refund approved") {
      const rejection = await verifyApproval(
        ctx,
        { id: order.id, revision: order.revision, approval: dto.approval },
        String(dto.kind),
      );
      if (rejection) throw rejection;
    }

    const nowIso = new Date().toISOString();
    const entry = {
      amount: dto.amount,
      method: dto.method,
      kind: dto.kind,
      reference,
      at: nowIso,
      receipt: crypto.randomUUID(),
    };
    const nextRev = order.revision + 1;
    const upd = await env.DB.prepare(
      `UPDATE shop_orders
       SET payments = ?3, revision = ?4, updated = ?5
       WHERE id = ?1 AND revision = ?2
       RETURNING id`,
    )
      .bind(
        order.id,
        order.revision,
        JSON.stringify([...order.payments, entry]),
        nextRev,
        nowIso,
      )
      .first();
    check(upd, "Refresh the order.", 409);

    if (dto.kind !== "Settled") {
      await queueOrderUpdate(
        env.DB,
        order.id,
        nextRev,
        String(dto.kind),
        order.price,
        order.tracking,
      );
      ctx.ctx.waitUntil(dispatchUpdate(env, order.id, nextRev));
    }
    await logAudit(env.DB, actor.id, `/seller/payment ${dto.kind}`, order.id);
    return json({ id: order.id, revision: nextRev });
  }

  return null;
}
