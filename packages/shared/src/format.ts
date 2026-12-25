import type { CatalogProduct, DeliveryWindow } from "./types";

export function formatMoneyIN(value: number | string | null | undefined): string {
  return "₹" + Number(value ?? 0).toLocaleString("en-IN");
}

export function formatDateIN(
  value: string | Date,
  withTime = false,
): string {
  const d = typeof value === "string" ? new Date(value) : value;
  return withTime
    ? d.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : d.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      });
}

export function formatDeliveryDates(window?: DeliveryWindow | null): string {
  if (!window) return "";
  const fmt = (value: string) =>
    new Date(value + "T00:00:00Z").toLocaleDateString("en-IN", {
      dateStyle: "medium",
      timeZone: "UTC",
    });
  return window.from === window.to
    ? fmt(window.from)
    : `${fmt(window.from)} – ${fmt(window.to)}`;
}

export function orderRef(id: string): string {
  return "MM-" + String(id).slice(0, 8).toUpperCase();
}

export function enquiryRef(id: string): string {
  return "EN-" + String(id).slice(0, 8).toUpperCase();
}

export function todayInIndia(): string {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

export function groupKey(p: Pick<CatalogProduct, "id" | "group">): string {
  return p.group || p.id;
}

export function groupedProducts<T extends Pick<CatalogProduct, "id" | "group">>(
  items: T[],
): T[] {
  const seen = new Set<string>();
  return items.filter((p) => {
    const k = groupKey(p);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function variantsOf<T extends Pick<CatalogProduct, "id" | "group">>(
  p: T,
  all: T[],
): T[] {
  const k = groupKey(p);
  const found = all.filter((x) => groupKey(x) === k);
  return found.length ? found : [p];
}

export const PHONE_ACCOUNT_DOMAIN = "@guest.maharajamasala.local";

export function isPhoneAccountEmail(email?: string | null): boolean {
  return Boolean(email && email.toLowerCase().endsWith(PHONE_ACCOUNT_DOMAIN));
}

export function formatAccountLabel(
  email?: string | null,
  phone?: string | null,
): string {
  if (isPhoneAccountEmail(email)) {
    const cleanPhone = String(phone || "").replace(/\D/g, "");
    const match = /^phone-([6-9]\d{9})-/i.exec(String(email || ""));
    const digits = cleanPhone.length === 10 ? cleanPhone : match?.[1] || "";
    return digits ? `Mobile account · +91 ${digits}` : "Mobile account";
  }
  return String(email || "");
}

