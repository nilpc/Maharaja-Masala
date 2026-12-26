import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = { title: "Ground Spices" };

export default function GroundSpicesPage() {
  return <CatalogBrowser activeCategory="Ground Spices" standalone />;
}
