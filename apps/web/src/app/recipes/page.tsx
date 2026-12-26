import type { Metadata } from "next";
import { RecipesClient } from "@/components/storefront/RecipesClient";

export const metadata: Metadata = { title: "Recipes" };

export default function RecipesPage() {
  return <RecipesClient />;
}
