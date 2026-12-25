import type { CatalogProduct } from "@maharaja/shared";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = any>(
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`/api/${path.replace(/^\/+/, "")}`, {
    method: body !== undefined ? "POST" : "GET",
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ApiError(
      data?.error ||
        data?.message ||
        "Unable to complete this request. Please try again.",
      res.status,
    );
  }
  return data as T;
}

export async function apiPaged<T = any>(
  path: string,
): Promise<{ items: T; total: number; offset: number }> {
  const res = await fetch(`/api/${path.replace(/^\/+/, "")}`, {
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      data?.error || data?.message || "Unable to load records. Please try again.",
      res.status,
    );
  }
  return {
    items: data as T,
    total: Number(res.headers.get("X-Total-Count") || 0),
    offset: Number(res.headers.get("X-Page-Offset") || 0),
  };
}

export function productImageUrl(
  product: Pick<CatalogProduct, "id" | "image">,
  large = false,
): string {
  if (product.image) return product.image;
  return `/images/${product.id}${large ? 1080 : 480}.webp?v=2`;
}
