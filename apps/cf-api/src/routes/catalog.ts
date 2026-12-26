import {
  INDIAN_PIN_RE,
  PRODUCT_CATEGORIES,
  type CatalogProduct,
} from "@maharaja/shared";
import { base64ToBytes, bytesToBase64 } from "../crypto";
import { ensureCatalogSeeded, logAudit, parseJson } from "../db";
import {
  check,
  checkRateLimit,
  cleanText,
  json,
  pagedJson,
  parseOffset,
  readJsonBody,
} from "../http";
import type { Env, ReqCtx } from "../types";
import { isSeller, requireSeller, who } from "./auth";

export async function listCatalog(
  env: Env,
  includeHidden = false,
): Promise<CatalogProduct[]> {
  await ensureCatalogSeeded(env.DB);
  const rows = await env.DB.prepare(
    "SELECT id, data, version, (r2_key IS NOT NULL OR photo_b64 IS NOT NULL) AS has_photo FROM shop_catalog ORDER BY position ASC",
  ).all<Record<string, any>>();

  const out: CatalogProduct[] = [];
  for (const r of rows.results || []) {
    const data = parseJson<Record<string, any>>(r.data, {});
    if (!includeHidden && data.hidden === true) continue;
    const hasUploaded = Boolean(r.has_photo);
    const version = Number(r.version || 1);
    out.push({
      ...(data as any),
      id: String(r.id),
      version,
      image: hasUploaded ? `/api/image/${r.id}?v=${version}` : null,
    });
  }
  return out;
}

function validateImageBytes(bytes: Uint8Array, ext: string): boolean {
  if (bytes.length > 1_000_000) return false;
  if (ext === "png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (ext === "jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (ext === "webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

function parseByteRange(
  rangeHeader: string | null,
  totalSize: number,
): { offset: number; length: number; start: number; end: number } | null {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  let start = rawStart ? Number(rawStart) : 0;
  let end = rawEnd ? Number(rawEnd) : totalSize - 1;
  if (!rawStart && rawEnd) {
    const suffix = Number(rawEnd);
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  }
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return null;
  }
  end = Math.min(end, totalSize - 1);
  return { offset: start, length: end - start + 1, start, end };
}

export async function handleCatalogRoute(ctx: ReqCtx): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/catalog") {
    // Cache only the anonymous catalogue. Checkout always reads current D1 data.
    const key = env.APP_ORIGIN && !env.ALLOW_DEV_OTP
      ? new Request(new URL("/api/catalog", env.APP_ORIGIN)) : null;
    if (key) {
      const hit = await caches.default.match(key);
      if (hit) return hit;
    }
    const items = await listCatalog(env, false);
    const response = json(items, {
      headers: {
        "Cache-Control":
          "public, max-age=30, s-maxage=120, stale-while-revalidate=600",
      },
    });
    if (key) ctx.ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  }

  // R2-backed media route with native HTTP 206 byte-range seeking for hero MP4 videos!
  if ((m === "GET" || m === "HEAD") && p.startsWith("/api/media/")) {
    const name = p.slice("/api/media/".length);
    check(/^[a-z0-9][a-z0-9._-]{0,80}\.(mp4|webp|png|jpg|jpeg|svg)$/i.test(name), "Media unavailable.", 404);
    check(env.MEDIA_BUCKET, "R2 media storage is not enabled.", 404);
    const key = `media/${name}`;

    const head = await env.MEDIA_BUCKET.head(key);
    check(head, "Media unavailable.", 404);

    const ext = name.split(".").pop()?.toLowerCase() || "";
    const contentType =
      head.httpMetadata?.contentType ||
      (ext === "mp4"
        ? "video/mp4"
        : ext === "webp"
          ? "image/webp"
          : ext === "png"
            ? "image/png"
            : ext === "svg"
              ? "image/svg+xml"
              : "image/jpeg");

    const rangeHeader = req.headers.get("range");
    const parsedRange = parseByteRange(rangeHeader, head.size);
    if (rangeHeader && !parsedRange) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${head.size}` },
      });
    }

    const baseHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      ETag: head.httpEtag,
      "Cache-Control": "public, max-age=604800, stale-while-revalidate=2592000",
      "X-Content-Type-Options": "nosniff",
    };

    if (m === "HEAD") {
      return new Response(null, {
        status: parsedRange ? 206 : 200,
        headers: {
          ...baseHeaders,
          "Content-Length": String(parsedRange ? parsedRange.length : head.size),
          ...(parsedRange
            ? {
                "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${head.size}`,
              }
            : {}),
        },
      });
    }

    const obj = parsedRange
      ? await env.MEDIA_BUCKET.get(key, {
          range: { offset: parsedRange.offset, length: parsedRange.length },
        })
      : await env.MEDIA_BUCKET.get(key);
    check(obj, "Media unavailable.", 404);

    return new Response(obj.body, {
      status: parsedRange ? 206 : 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(parsedRange ? parsedRange.length : head.size),
        ...(parsedRange
          ? {
              "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${head.size}`,
            }
          : {}),
      },
    });
  }

  // Uploaded product photo route (reads R2 first, falls back to D1 base64)
  if (m === "GET" && p.startsWith("/api/image/")) {
    const id = decodeURIComponent(p.slice("/api/image/".length));
    check(id && id.length <= 80 && !id.includes("/"), "Photo unavailable", 404);
    const seller = isSeller(env, await who(ctx));
    const row = await env.DB.prepare(
      "SELECT data, r2_key, photo_b64, mime FROM shop_catalog WHERE id = ?1",
    )
      .bind(id)
      .first<Record<string, any>>();
    check(row, "Photo unavailable", 404);
    const data = parseJson<Record<string, any>>(row.data, {});
    check(seller || data.hidden !== true, "Photo unavailable", 404);

    const mime = String(row.mime || "image/webp");
    const cc = data.hidden
      ? "private, no-store"
      : "public, max-age=31536000, immutable";

    if (row.r2_key && env.MEDIA_BUCKET) {
      const obj = await env.MEDIA_BUCKET.get(String(row.r2_key));
      if (obj) {
        return new Response(obj.body, {
          status: 200,
          headers: {
            "Content-Type": obj.httpMetadata?.contentType || mime,
            "Cache-Control": cc,
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    }
    check(row.photo_b64, "Photo unavailable", 404);
    const bytes = base64ToBytes(String(row.photo_b64));
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": cc,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (m === "GET" && p === "/api/coverage") {
    await checkRateLimit(env, req, "coverage", 60, 60);
    const pin = url.searchParams.get("pin") || "";
    check(INDIAN_PIN_RE.test(pin), "Enter a six-digit PIN.");
    const row = await env.DB.prepare(
      "SELECT pins FROM shop_settings WHERE id = 1",
    ).first<{ pins: string }>();
    const covered = (row?.pins || "")
      .split(",")
      .filter(Boolean)
      .includes(pin);
    return json({ covered });
  }

  if (m === "GET" && p === "/api/seller/catalog") {
    await requireSeller(ctx);
    return json(await listCatalog(env, true));
  }

  if (m === "POST" && p === "/api/seller/catalog") {
    const actor = await requireSeller(ctx);
    const dto = await readJsonBody(req, 1_600_000);
    const isEdit = typeof dto.id === "string" && dto.id.length > 0;
    const id = isEdit ? String(dto.id) : crypto.randomUUID();
    const data: Record<string, any> = {
      name: cleanText(dto.name, 80, 2),
      category: cleanText(dto.category),
      size: cleanText(dto.size, 60, 1),
      description: cleanText(dto.description, 650, 3),
      ingredients: cleanText(dto.ingredients || "", 400),
      storage: cleanText(dto.storage || "", 350),
      ...(typeof dto.group === "string" && dto.group.trim()
        ? { group: cleanText(dto.group, 60, 1) }
        : {}),
      featured: dto.featured === true,
      hidden: dto.hidden === true,
      archived: dto.archived === true,
    };
    check(
      (PRODUCT_CATEGORIES as readonly string[]).includes(data.category),
      "Check the text length and remove special characters.",
    );
    if (data.archived) data.hidden = true;

    let r2Key: string | null = null;
    let photoB64: string | null = null;
    let mime: string | null = null;
    if (dto.image) {
      check(typeof dto.image === "string", "Use a JPEG, PNG or WebP.");
      const match = /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(
        dto.image,
      );
      check(match, "Use a JPEG, PNG or WebP.");
      const bytes = base64ToBytes(match[2]);
      check(validateImageBytes(bytes, match[1]), "Use a valid image under 1 MB.");
      mime = `image/${match[1]}`;
      if (env.MEDIA_BUCKET) {
        r2Key = `catalog/${id}.${match[1]}`;
        await env.MEDIA_BUCKET.put(r2Key, bytes, {
          httpMetadata: { contentType: mime },
        });
      } else {
        photoB64 = bytesToBase64(bytes);
      }
    }
    check(isEdit || r2Key || photoB64, "Add a product photo.");

    if (isEdit) {
      const saved = await env.DB.prepare(
        `UPDATE shop_catalog
         SET data = ?2,
             r2_key = COALESCE(?3, r2_key),
             photo_b64 = CASE WHEN ?3 IS NOT NULL THEN NULL ELSE COALESCE(?4, photo_b64) END,
             mime = COALESCE(?5, mime),
             version = version + 1
         WHERE id = ?1 AND version = ?6
         RETURNING id`,
      )
        .bind(id, JSON.stringify(data), r2Key, photoB64, mime, Number(dto.version))
        .first<{ id: string }>();
      check(saved, "Refresh the catalog before editing.", 409);
      await logAudit(env.DB, actor.id, "/seller/catalog", id);
      return json(saved);
    }

    const posRow = await env.DB.prepare(
      "SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM shop_catalog",
    ).first<{ next_pos: number }>();
    await env.DB.prepare(
      `INSERT INTO shop_catalog(id, data, r2_key, photo_b64, mime, version, position)
       VALUES(?1, ?2, ?3, ?4, ?5, 1, ?6)`,
    )
      .bind(id, JSON.stringify(data), r2Key, photoB64, mime, Number(posRow?.next_pos || 1))
      .run();
    await logAudit(env.DB, actor.id, "/seller/catalog", id);
    return json({ id });
  }

  if (m === "GET" && p === "/api/seller/overview") {
    await requireSeller(ctx);
    const orders = await env.DB.prepare(
      "SELECT status, price, cancellation, manual_shipment, delivery_partner FROM shop_orders",
    ).all<Record<string, any>>();

    const byStatus = new Map<string, { status: string; count: number; value: number }>();
    let failed = 0;
    let unassigned = 0;
    let cancellations = 0;
    const confirmedSet = new Set(["Confirmed", "Dispatched", "Delivered", "Closed"]);
    for (const o of orders.results || []) {
      const st = String(o.status);
      const entry = byStatus.get(st) || { status: st, count: 0, value: 0 };
      entry.count += 1;
      if (confirmedSet.has(st) && o.price !== null) entry.value += Number(o.price);
      byStatus.set(st, entry);

      const ms = parseJson<Record<string, any> | null>(o.manual_shipment, null);
      if (ms?.status === "Delivery attempt failed") failed += 1;
      if (st === "Confirmed" && !o.delivery_partner) unassigned += 1;
      if (o.cancellation === "Requested") cancellations += 1;
    }

    const enqRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM shop_enquiries WHERE stage = 'New'",
    ).first<{ cnt: number }>();
    const mailRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM shop_updates WHERE delivery = 'Failed'",
    ).first<{ cnt: number }>();
    const pinsRow = await env.DB.prepare(
      "SELECT pins FROM shop_settings WHERE id = 1",
    ).first<{ pins: string }>();

    return json({
      metrics: [...byStatus.values()],
      summary: {
        failed,
        unassigned,
        cancellations,
        enquiries: Number(enqRow?.cnt || 0),
        mail: Number(mailRow?.cnt || 0),
        pins: pinsRow?.pins || "",
      },
    });
  }

  if (m === "POST" && p === "/api/seller/coverage") {
    const actor = await requireSeller(ctx);
    const body = await readJsonBody(req);
    const pins = cleanText(body.pins ?? "", 10000)
      .split(/[\s,]+/)
      .filter(Boolean);
    check(
      pins.every((x) => INDIAN_PIN_RE.test(x)),
      "Check each PIN code.",
    );
    await env.DB.prepare("UPDATE shop_settings SET pins = ?1 WHERE id = 1")
      .bind(pins.join(","))
      .run();
    await logAudit(env.DB, actor.id, "/seller/coverage", "");
    return json({ ok: true });
  }

  if (m === "GET" && p === "/api/seller/customers") {
    await requireSeller(ctx);
    const rawQ = String(url.searchParams.get("q") || "").toLowerCase();
    const offset = parseOffset(url.searchParams.get("offset"));

    if (!rawQ) {
      const totalRow = await env.DB.prepare(
        "SELECT COUNT(DISTINCT customer) AS cnt FROM shop_orders",
      ).first<{ cnt: number }>();
      const rows = await env.DB.prepare(
        `SELECT c.id, c.email, c.profile, COUNT(o.id) AS orders, MAX(o.created) AS latest
         FROM shop_customers c
         JOIN shop_orders o ON c.id = o.customer
         GROUP BY c.id
         ORDER BY latest DESC, c.id ASC
         LIMIT 50 OFFSET ?1`,
      )
        .bind(offset)
        .all<Record<string, any>>();
      const items = (rows.results || []).map((r) => {
        const prof = parseJson<Record<string, any>>(r.profile, {});
        return {
          email: String(r.email),
          name: prof.name || null,
          city: prof.city || null,
          orders: Number(r.orders),
          latest: String(r.latest),
        };
      });
      return pagedJson(items, Number(totalRow?.cnt || 0), offset);
    }

    const rows = await env.DB.prepare(
      `SELECT c.id, c.email, c.profile, COUNT(o.id) AS orders, MAX(o.created) AS latest
       FROM shop_customers c
       JOIN shop_orders o ON c.id = o.customer
       GROUP BY c.id
       ORDER BY latest DESC, c.id ASC`,
    ).all<Record<string, any>>();

    const matched = (rows.results || [])
      .filter((r) => `${r.email}${r.profile}`.toLowerCase().includes(rawQ))
      .map((r) => {
        const prof = parseJson<Record<string, any>>(r.profile, {});
        return {
          email: String(r.email),
          name: prof.name || null,
          city: prof.city || null,
          orders: Number(r.orders),
          latest: String(r.latest),
        };
      });

    return pagedJson(matched.slice(offset, offset + 50), matched.length, offset);
  }

  if (m === "GET" && p === "/api/seller/audit") {
    await requireSeller(ctx);
    const offset = parseOffset(url.searchParams.get("offset"));
    const totalRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM shop_audit",
    ).first<{ cnt: number }>();
    const rows = await env.DB.prepare(
      `SELECT a.action, a.created, a.target, c.email
       FROM shop_audit a
       LEFT JOIN shop_customers c ON a.actor = c.id
       ORDER BY a.id DESC LIMIT 50 OFFSET ?1`,
    )
      .bind(offset)
      .all<Record<string, any>>();
    return pagedJson(rows.results || [], Number(totalRow?.cnt || 0), offset);
  }

  return null;
}
