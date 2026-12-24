import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SEED_PRODUCTS } from "@maharaja/shared";
import { getServerCatalog } from "@/lib/server-catalog";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export function generateStaticParams() {
  return SEED_PRODUCTS.map((p) => ({ id: p.id }));
}

async function resolveProduct(id: string) {
  const seeded = SEED_PRODUCTS.find((p) => p.id === id);
  if (seeded) return seeded;
  const products = await getServerCatalog();
  return products.find((p) => p.id === id);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const product = await resolveProduct(id);
  if (!product) return { title: "Product unavailable" };
  return {
    title: `${product.name} (${product.size})`,
    description: product.description,
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const product = await resolveProduct(id);
  if (!product) notFound();
  return <ProductDetailClient product={product} />;
}
