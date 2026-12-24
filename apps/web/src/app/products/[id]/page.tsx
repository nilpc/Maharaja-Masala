import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getServerCatalog } from "@/lib/server-catalog";
import { ProductDetailClient } from "@/components/storefront/ProductDetailClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const products = await getServerCatalog();
  const product = products.find((p) => p.id === id);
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
  const products = await getServerCatalog();
  const product = products.find((p) => p.id === id);
  if (!product) notFound();
  return <ProductDetailClient product={product} />;
}
