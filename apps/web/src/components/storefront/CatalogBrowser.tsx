"use client";

import Link from "next/link";
import {
  CATEGORY_META,
  groupedProducts,
  type ProductCategory,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { ProductCard } from "./ProductCard";

export function CatalogBrowser({
  activeCategory,
  standalone = false,
}: {
  activeCategory?: ProductCategory;
  standalone?: boolean;
}) {
  const { products } = useStore();
  const filtered = activeCategory
    ? products.filter((p) => p.category === activeCategory)
    : products;
  const items = groupedProducts(filtered);

  return (
    <section
      className={`wrap section center${standalone ? " page-head" : ""}`}
      id="products"
    >
      {(!standalone || activeCategory) && <SectionHeading
        eyebrow="Shop Maharaja"
        title={activeCategory || "The spice collection"}
        level={standalone ? 1 : 2}
      />}

      <div className="filters" role="navigation" aria-label="Product categories">
        <Link
          href="/products"
          prefetch={false}
          aria-current={!activeCategory ? "page" : undefined}
        >
          All spices
        </Link>
        {CATEGORY_META.map((c) => (
          <Link
            key={c.slug}
            href={`/products/${c.slug}`}
            prefetch={false}
            aria-current={activeCategory === c.category ? "page" : undefined}
          >
            {c.category}
          </Link>
        ))}
      </div>

      <div id="listing">
        <div className="grid">
          {items.length ? (
            items.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                headingLevel={standalone ? "h2" : "h3"}
              />
            ))
          ) : (
            <p>No spices here yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
