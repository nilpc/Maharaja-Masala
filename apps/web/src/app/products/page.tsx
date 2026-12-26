import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/storefront/CatalogBrowser";

export const metadata: Metadata = {
  title: "All spices",
};

export default function ProductsPage() {
  return <>
    <section className="banner spread royal-pantry"><div className="wrap">
      <small>The spice collection</small>
      <h1>The Maharaja <em>pantry.</em></h1>
      <p>Whole seeds, ground spices, dry chillies and besan, packed in Silchar.</p>
    </div></section>
    <CatalogBrowser standalone />
  </>;
}
