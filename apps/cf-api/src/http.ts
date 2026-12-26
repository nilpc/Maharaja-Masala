import {
  EMAIL_RE,
  INDIAN_PHONE_RE,
  INDIAN_PIN_RE,
  ISO_DATE_RE,
  UUID_V4_RE,
  todayInIndia,
  type CatalogProduct,
  type CustomerProfile,
  type DeliveryWindow,
  type OrderLine,
} from "@maharaja/shared";
import type { Env, ReqCtx } from "./types";

export class AppError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function check(
  ok: unknown,
  message = "Check your contact details and quantities.",
  status = 400,
): asserts ok {
  if (!ok) throw new AppError(message, status);
}

export function normalize(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function emailOf(raw: unknown): string {
  const email = normalize(raw);
  check(
    email.length <= 254 && EMAIL_RE.test(email),
    "Enter a valid email address.",
  );
  return email;
}

export function details(body: Record<string, any>): Required<CustomerProfile> {
  const { name, phone, street, city, pin } = body || {};
  check(
    [name, street, city].every(
      (v, i) =>
        typeof v === "string" &&
        v.trim().length >= 2 &&
        v.length <= (i === 1 ? 180 : 80),
    ),
  );
  check(
    typeof phone === "string" &&
      INDIAN_PHONE_RE.test(phone) &&
      typeof pin === "string" &&
      INDIAN_PIN_RE.test(pin),
  );
  return {
    name: String(name).trim(),
    phone: String(phone),
    street: String(street).trim(),
    city: String(city).trim(),
    pin: String(pin),
  };
}

export function orderLines(
  items: unknown,
  products: CatalogProduct[],
): OrderLine[] {
  check(
    Array.isArray(items) && items.length > 0 && items.length <= products.length,
  );
  const seen = new Set<string>();
  return items.map((item: any) => {
    const p = products.find((x) => x.id === item?.id);
    check(
      p &&
        !seen.has(p.id) &&
        Number.isInteger(item.qty) &&
        item.qty >= 1 &&
        item.qty <= 999,
    );
    seen.add(p.id);
    return { id: p.id, name: p.name, size: p.size, qty: item.qty };
  });
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && UUID_V4_RE.test(value);
}

export function checkOrderVersion(id: unknown, revision: unknown): void {
  check(
    isId(id) &&
      Number.isInteger(revision) &&
      (revision as number) >= 0 &&
      (revision as number) < 2147483647,
    "Invalid order version.",
  );
}

export function deliveryWindow(body: {
  from?: unknown;
  to?: unknown;
}): DeliveryWindow {
  const from = body?.from;
  const to = body?.to;
  const valid = (value: unknown): value is string =>
    typeof value === "string" &&
    ISO_DATE_RE.test(value) &&
    /^2\d{3}-/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  check(
    valid(from) && valid(to) && from <= to && to >= todayInIndia(),
    "Enter a valid current or future delivery window.",
  );
  return { from, to };
}

export function likePattern(raw: unknown, stripPrefix = false): string {
  let s = String(raw || "").toLowerCase();
  if (stripPrefix) s = s.replace(/^mm-/, "");
  return "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
}

export function cleanText(s: unknown, max = 150, min = 0): string {
  check(
    typeof s === "string" &&
      s.trim().length >= min &&
      s.length <= max &&
      !/[<>"&]/.test(s),
    "Check the text length and remove special characters.",
  );
  return s.trim();
}

export function cleanReason(value: unknown, min = 3): string {
  check(
    typeof value === "string" &&
      value.trim().length >= min &&
      value.length <= 500,
    "Please enter a clear reason or message.",
  );
  return value.trim();
}

export function parseOffset(raw: unknown): number {
  const n = Number(raw || 0);
  return Number.isSafeInteger(n) && n >= 0 && n < 10000000 ? n : 0;
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost";
}

export function isLocalRequest(ctx: ReqCtx): boolean {
  const host = ctx.url.hostname;
  if (isLocalHostname(host)) return true;
  if (host === "api.internal") {
    const xfHost = ctx.req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || "";
    return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(xfHost);
  }
  return false;
}

function isSecureRequest(req: Request): boolean {
  const u = new URL(req.url);
  if (u.hostname === "api.internal") {
    const proto = req.headers.get("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim().toLowerCase() === "https";
    return true;
  }
  return u.protocol === "https:";
}

export function buildCookie(
  req: Request,
  name: string,
  value: string,
  maxAgeSec: number,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/api",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(req: Request, name: string): string {
  return buildCookie(req, name, "", 0);
}

export function json(
  data: unknown,
  init: { status?: number; headers?: Record<string, string>; setCookies?: string[] } = {},
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (init.headers) {
    for (const [k, v] of Object.entries(init.headers)) headers.set(k, v);
  }
  if (init.setCookies) {
    for (const c of init.setCookies) headers.append("Set-Cookie", c);
  }
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers,
  });
}

export function pagedJson(
  items: unknown[],
  total: number,
  offset: number,
  extra?: Record<string, unknown>,
): Response {
  const body = extra ? { items, ...extra } : items;
  return json(body, {
    headers: {
      "X-Total-Count": String(total),
      "X-Page-Offset": String(offset),
    },
  });
}

const bodyEnc = new TextEncoder();

export async function readJsonBody(
  req: Request,
  maxBytes = 65_536,
): Promise<Record<string, any>> {
  const ct = (req.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    throw new AppError("JSON request body required.", 415);
  }
  const cl = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new AppError("Request payload too large.", 413);
  }
  const text = await req.text();
  if (bodyEnc.encode(text).length > maxBytes) {
    throw new AppError("Request payload too large.", 413);
  }
  if (!text.trim()) return {};
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppError("Invalid JSON request body.", 400);
    }
    return body as Record<string, any>;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Invalid JSON request body.", 400);
  }
}

export function assertSameOrigin(ctx: ReqCtx): void {
  const method = ctx.req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  if (ctx.url.pathname === "/api/internal/cron") return;

  const isLocal = isLocalRequest(ctx);
  const allowed = new Set<string>();
  if (ctx.url.hostname !== "api.internal") {
    allowed.add(ctx.url.origin.toLowerCase());
  }
  if (ctx.env.APP_ORIGIN) {
    for (const o of ctx.env.APP_ORIGIN.split(",")) {
      const trimmed = o.trim().replace(/\/+$/, "").toLowerCase();
      if (trimmed) allowed.add(trimmed);
    }
  }

  const origin = ctx.req.headers.get("origin");
  if (origin) {
    if (isLocal && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
      return;
    }
    check(allowed.has(origin.toLowerCase()), "Cross-site request blocked.", 403);
    return;
  }

  const referer = ctx.req.headers.get("referer");
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin.toLowerCase();
      if (isLocal && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(refOrigin)) {
        return;
      }
      check(allowed.has(refOrigin), "Cross-site request blocked.", 403);
      return;
    } catch {
      throw new AppError("Cross-site request blocked.", 403);
    }
  }

  const secFetchSite = (ctx.req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (secFetchSite === "same-origin") return;

  throw new AppError("Cross-site request blocked.", 403);
}

export async function checkRateLimit(
  env: Env,
  req: Request,
  name: string,
  maxHits: number,
  windowSec: number,
  extraKey = "",
): Promise<void> {
  const host = new URL(req.url).hostname;
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  const ip =
    cfIp ||
    (isLocalHostname(host)
      ? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"
      : "unknown");
  const bucket = `${name}:${ip}:${extraKey}`.slice(0, 180);
  const nowIso = new Date().toISOString();
  const untilIso = new Date(Date.now() + windowSec * 1000).toISOString();

  const row = await env.DB.prepare(
    `INSERT INTO shop_limits(bucket, hits, until_at) VALUES(?1, 1, ?2)
     ON CONFLICT(bucket) DO UPDATE SET
       hits = CASE WHEN shop_limits.until_at <= ?3 THEN 1 ELSE shop_limits.hits + 1 END,
       until_at = CASE WHEN shop_limits.until_at <= ?3 THEN ?2 ELSE shop_limits.until_at END
     RETURNING hits`,
  )
    .bind(bucket, untilIso, nowIso)
    .first<{ hits: number }>();

  if (row && Number(row.hits) > maxHits) {
    throw new AppError("Too many requests. Please wait and try again.", 429);
  }
}

// Only enabled on the D1 Worker when the operator provisions a widget.
export async function checkChallenge(ctx: ReqCtx, token: unknown, action: string) {
  const { TURNSTILE_SECRET_KEY: secret, TURNSTILE_SITE_KEY: siteKey, APP_ORIGIN } = ctx.env;
  if (!secret && !siteKey) return;
  check(secret && siteKey && APP_ORIGIN, "Verification is unavailable. Please contact us.", 503);
  check(typeof token === "string" && token.length > 0 && token.length <= 2048,
    "Complete the verification and try again.", 400);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST", body: new URLSearchParams({ secret, response: token }),
    signal: AbortSignal.timeout(8000),
  });
  check(response.ok, "Verification unavailable. Please retry.", 503);
  const result = await response.json<{success: boolean; action: string; hostname: string}>();
  check(result.success && result.action === action && result.hostname === new URL(APP_ORIGIN).hostname,
    "Verification expired. Please retry.", 403);
}
