import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = { title: "Whole Spices" };

export default function WholeSpicesPage() {
  return <CatalogBrowser activeCategory="Whole Spices" standalone />;
}
