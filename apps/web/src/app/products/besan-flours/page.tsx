import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = { title: "Besan & Flours" };

export default function BesanFloursPage() {
  return <CatalogBrowser activeCategory="Besan & Flours" standalone />;
}
