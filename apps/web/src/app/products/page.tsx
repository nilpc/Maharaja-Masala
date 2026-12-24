import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = {
  title: "All spices",
};

export default function ProductsPage() {
  return <CatalogBrowser standalone />;
}
