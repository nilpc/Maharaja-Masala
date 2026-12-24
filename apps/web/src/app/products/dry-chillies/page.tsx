import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = { title: "Dry Chilli" };

export default function DryChilliesPage() {
  return <CatalogBrowser activeCategory="Dry Chilli" standalone />;
}
