import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RECIPES } from "@maharaja/shared";
import { RecipeDetailClient } from "@/components/storefront/RecipeDetailClient";

export const dynamicParams = false;

export function generateStaticParams() {
  return RECIPES.map((r) => ({ id: String(r.id + 1) }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const idx = Number(id) - 1;
  const recipe = Number.isInteger(idx) ? RECIPES[idx] : undefined;
  return { title: recipe ? recipe.name : "Recipe unavailable" };
}

export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const idx = Number(id) - 1;
  const recipe = Number.isInteger(idx) ? RECIPES[idx] : undefined;
  if (!recipe) notFound();
  return <RecipeDetailClient recipe={recipe} />;
}
