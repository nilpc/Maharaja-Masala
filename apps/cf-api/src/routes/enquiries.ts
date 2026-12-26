import { ENQUIRY_CATEGORIES, ENQUIRY_STAGES } from "@maharaja/shared";
import { logAudit } from "../db";
import {
  check,
  checkRateLimit,
  checkChallenge,
  cleanText,
  emailOf,
  isId,
  json,
  readJsonBody,
} from "../http";
import type { ReqCtx } from "../types";
import { requireSeller } from "./auth";

export async function handleEnquiriesRoute(
  ctx: ReqCtx,
): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "POST" && p === "/api/enquiries") {
    await checkRateLimit(env, req, "enquiries", 20, 600);
    const dto = await readJsonBody(req);
    await checkChallenge(ctx, dto.challenge, "enquiry");
    const source =
      dto.category === "Distribution" &&
      ["Wholesale", "Contact"].includes(String(dto.source))
        ? "Distributor"
        : String(dto.source || "");
    const name = typeof dto.name === "string" ? dto.name.trim() : "";
    const city = typeof dto.city === "string" ? dto.city.trim() : "";
    const message = typeof dto.message === "string" ? dto.message.trim() : "";
    const email = emailOf(dto.email);
    const category = String(dto.category || "");

    check(
      isId(dto.requestId) &&
        ["Contact", "Distributor", "Wholesale"].includes(source) &&
        (ENQUIRY_CATEGORIES as readonly string[]).includes(category) &&
        (source !== "Distributor" || category === "Distribution") &&
        name.length >= 2 &&
        name.length <= 80 &&
        city.length >= 2 &&
        city.length <= 100 &&
        message.length >= 5 &&
        message.length <= 600 &&
        ![name, city, message].some((v) => v.includes("\0")),
      "Check your name, city and message.",
    );

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const inserted = await env.DB.prepare(
      `INSERT INTO shop_enquiries(id, request_id, source, category, name, city, email, message, created, stage, memo)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'New', '')
       ON CONFLICT(request_id) DO NOTHING
       RETURNING id`,
    )
      .bind(id, dto.requestId, source, category, name, city, email, message, nowIso)
      .first<{ id: string }>();

    if (inserted) return json({ id: inserted.id, created: true });

    const prev = await env.DB.prepare(
      `SELECT id FROM shop_enquiries
       WHERE request_id = ?1 AND source = ?2 AND category = ?3
         AND name = ?4 AND city = ?5 AND email = ?6 AND message = ?7`,
    )
      .bind(dto.requestId, source, category, name, city, email, message)
      .first<{ id: string }>();

    check(prev, "This enquiry changed. Please submit it again.", 409);
    return json({ id: prev.id, created: false });
  }

  if (m === "GET" && p === "/api/seller/enquiries") {
    await requireSeller(ctx);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    check(
      Number.isSafeInteger(offset) && offset >= 0 && offset <= 10_000_000,
      "Invalid enquiries page.",
    );
    const rawQ = String(url.searchParams.get("q") || "").toLowerCase();

    if (!rawQ) {
      const totalRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM shop_enquiries",
      ).first<{ cnt: number }>();
      const rows = await env.DB.prepare(
        `SELECT id, source, category, name, city, email, message, created, stage, memo, followup
         FROM shop_enquiries
         ORDER BY created DESC, id DESC
         LIMIT 26 OFFSET ?1`,
      )
        .bind(offset)
        .all<Record<string, any>>();
      const slice = rows.results || [];
      return json(
        { enquiries: slice.slice(0, 25), more: slice.length > 25 },
        {
          headers: {
            "X-Total-Count": String(Number(totalRow?.cnt || 0)),
            "X-Page-Offset": String(offset),
          },
        },
      );
    }

    const rows = await env.DB.prepare(
      `SELECT id, source, category, name, city, email, message, created, stage, memo, followup
       FROM shop_enquiries
       ORDER BY created DESC, id DESC`,
    ).all<Record<string, any>>();

    const matched = (rows.results || []).filter((r) =>
      `${r.name}${r.email}${r.city}${r.message}${r.source}${r.stage}${r.category}`
        .toLowerCase()
        .includes(rawQ),
    );
    const slice = matched.slice(offset, offset + 26);
    const enquiries = slice.slice(0, 25);
    return json(
      { enquiries, more: slice.length > 25 },
      {
        headers: {
          "X-Total-Count": String(matched.length),
          "X-Page-Offset": String(offset),
        },
      },
    );
  }

  if (m === "POST" && p === "/api/seller/enquiries") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req);
    check(
      isId(dto.id) &&
        (ENQUIRY_STAGES as readonly string[]).includes(String(dto.stage)) &&
        (!dto.followup || /^\d{4}-\d\d-\d\d$/.test(String(dto.followup))),
    );
    const saved = await env.DB.prepare(
      `UPDATE shop_enquiries
       SET stage = ?2, memo = ?3, followup = ?4
       WHERE id = ?1
       RETURNING id`,
    )
      .bind(dto.id, String(dto.stage), cleanText(dto.memo ?? "", 1000), dto.followup || null)
      .first<{ id: string }>();
    check(saved);
    await logAudit(env.DB, actor.id, "/seller/enquiries", dto.id);
    return json(saved);
  }

  return null;
}
