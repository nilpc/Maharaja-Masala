import { SEED_PRODUCTS, type CatalogProduct } from "@maharaja/shared";
import { getApiServiceBinding, getConfiguredApiBase } from "@/lib/proxy";

export async function getServerCatalog(): Promise<CatalogProduct[]> {
  const base = getConfiguredApiBase();
  const apiBinding = base ? null : await getApiServiceBinding();
  if (!apiBinding && !base) return SEED_PRODUCTS;
  try {
    const res = apiBinding
      ? await apiBinding.fetch("https://api.internal/api/catalog")
      : await fetch(`${base}/api/catalog`, {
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
