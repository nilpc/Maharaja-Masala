"use client";

import Link from "next/link";
import { groupedProducts } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { ProductCard } from "./ProductCard";

export function WishlistClient() {
  const { products, saved, recent } = useStore();
  const savedItems = products.filter((p) => saved.includes(p.id));
  const suggestions = groupedProducts(
    products.filter((p) => !saved.includes(p.id)),
  ).slice(0, 3);
  const recentItems = recent
    .map((id) => products.find((p) => p.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  return (
    <>
      <section className="wrap section page">
        <Link className="back" href="/">
          ← Home
        </Link>
        <SectionHeading eyebrow="Wishlist" title="Saved spices" level={1} />
        {savedItems.length ? (
          <div className="grid">
            {savedItems.map((p) => (
              <ProductCard key={p.id} product={p} headingLevel="h2" />
            ))}
          </div>
        ) : (
          <div>
            <p>Use the heart on any packet to keep it here.</p>
            <Link className="cta" href="/products">
              Discover spices →
            </Link>
          </div>
        )}
      </section>

      <section className="wrap section">
        <SectionHeading eyebrow="Suggestions" title="Try these next" />
        <div className="grid">
          {suggestions.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      {recentItems.length > 0 && (
        <section className="linen">
          <div className="wrap section">
            <SectionHeading eyebrow="Your history" title="Recently viewed" />
            <div className="grid">
              {recentItems.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
