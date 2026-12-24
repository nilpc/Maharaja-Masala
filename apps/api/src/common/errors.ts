import { HttpException } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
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

export class AppException extends HttpException {
  constructor(message: string, status = 400) {
    super({ message }, status);
  }
}

export function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function normalize(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function check(
  ok: unknown,
  message = "Check your contact details and quantities.",
  status = 400,
): asserts ok {
  if (!ok) throw new AppException(message, status);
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
