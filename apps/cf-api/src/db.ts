import { SEED_PRODUCTS } from "@maharaja/shared";
import type { OrderRecord } from "./types";

export function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== "string") return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function hydrateOrderRow(row: Record<string, any> | null): OrderRecord | null {
  if (!row) return null;
  return {
    id: String(row.id),
    customer: String(row.customer || ""),
    request_id: String(row.request_id || ""),
    contact: parseJson(row.contact, {}),
    lines: parseJson(row.lines, []),
    status: String(row.status || "Received"),
    price: row.price === null || row.price === undefined ? null : Number(row.price),
    created: String(row.created || ""),
    updated: String(row.updated || ""),
    tracking: String(row.tracking || ""),
    internal_note: String(row.internal_note || ""),
    revision: Number(row.revision || 0),
    activity: parseJson(row.activity, []),
    cancellation: String(row.cancellation || ""),
    mock_shipment: row.mock_shipment ? parseJson(row.mock_shipment, null) : null,
    manual_workflow: Boolean(row.manual_workflow),
    quote_window: row.quote_window ? parseJson(row.quote_window, null) : null,
    manual_shipment: row.manual_shipment
      ? parseJson(row.manual_shipment, null)
      : null,
    delivery_partner: row.delivery_partner ? String(row.delivery_partner) : null,
    payments: parseJson(row.payments, []),
    challenge: row.challenge ? String(row.challenge) : null,
    valid_until: row.valid_until ? String(row.valid_until) : null,
    tries: Number(row.tries || 0),
    quotes: parseJson(row.quotes, []),
    discussion: parseJson(row.discussion, []),
    reminded: Boolean(row.reminded),
    reschedule: row.reschedule ? parseJson(row.reschedule, null) : null,
  };
}

let seededInIsolate = false;

export async function ensureCatalogSeeded(db: D1Database): Promise<void> {
  if (seededInIsolate) return;
  const existing = await db
    .prepare("SELECT COUNT(*) AS cnt FROM shop_catalog")
    .first<{ cnt: number }>();
  if (existing && Number(existing.cnt) > 0) {
    seededInIsolate = true;
    return;
  }
  const stmts = SEED_PRODUCTS.map((p, idx) => {
    const { featured: _f, ...rest } = p;
    const data = JSON.stringify({
      ...rest,
      featured: ["turmeric", "seeds", "teja"].includes(p.id),
    });
    return db
      .prepare(
        "INSERT OR IGNORE INTO shop_catalog(id, data, version, position) VALUES(?1, ?2, 1, ?3)",
      )
      .bind(p.id, data, idx + 1);
  });
  await db.batch(stmts);
  seededInIsolate = true;
}

export async function logAudit(
  db: D1Database,
  actorId: string | null,
  action: string,
  target: string,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO shop_audit(actor, action, target, created) VALUES(?1, ?2, ?3, ?4)",
    )
    .bind(actorId, action, target, new Date().toISOString())
    .run();
}

export async function queueOrderUpdate(
  db: D1Database,
  orderId: string,
  revision: number,
  event: string,
  price: number | null,
  tracking: string,
  deliveryDetails: Record<string, any> | null = null,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO shop_updates(
        order_id, revision, event, price, tracking, delivery, delivery_details, attempts, due, created
      ) VALUES(?1, ?2, ?3, ?4, ?5, 'Pending', ?6, 0, ?7, ?7)`,
    )
    .bind(
      orderId,
      revision,
      event,
      price,
      tracking,
      deliveryDetails ? JSON.stringify(deliveryDetails) : null,
      nowIso,
    )
    .run();
}

export function isIsoBetweenIstDates(
  iso: string,
  from: string | null,
  to: string | null,
): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return false;
  // Convert UTC instant to IST YYYY-MM-DD (+05:30)
  const ist = new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  if (from && ist < from) return false;
  if (to && ist > to) return false;
  return true;
}

export function toIstDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function toIstMonth(iso: string): string {
  return toIstDate(iso).slice(0, 7);
}
