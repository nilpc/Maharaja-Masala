import { SEED_PRODUCTS, type CatalogProduct } from "@maharaja/shared";

export async function getServerCatalog(): Promise<CatalogProduct[]> {
  const base = (
    process.env.API_INTERNAL_URL || "http://127.0.0.1:4000"
  ).replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/catalog`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return SEED_PRODUCTS;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) return data as CatalogProduct[];
  } catch {
    // Graceful fallback during static builds or before API startup
  }
  return SEED_PRODUCTS;
}
