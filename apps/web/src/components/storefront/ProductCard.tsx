"use client";

import { useState } from "react";
import Link from "next/link";
import { variantsOf, type CatalogProduct } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";
import { Icon } from "@/components/ui/Icons";
import { QuantityStepper } from "@/components/ui/QuantityStepper";

export function ProductCard({
  product,
  headingLevel = "h3",
}: {
  product: CatalogProduct;
  headingLevel?: "h2" | "h3";
}) {
  const { products, saved, toggleSaved, addToCart } = useStore();
  const options = variantsOf(product, products);
  const [selectedId, setSelectedId] = useState(product.id);
  const [qty, setQty] = useState(1);

  const active = options.find((o) => o.id === selectedId) || product;
  const isSaved = saved.includes(active.id);
  const Heading = headingLevel;

  return (
    <article className="card">
      <button
        type="button"
        className="fav"
        data-do="fav"
        data-id={active.id}
        aria-label={`Save ${active.name}`}
        aria-pressed={isSaved}
        onClick={() => toggleSaved(active.id)}
      >
        <Icon name="heart" />
      </button>

      <Link href={`/products/${active.id}`} prefetch={false}>
        <div className="photo">
          <img
            src={productImageUrl(active)}
            alt={active.name}
            loading="lazy"
            decoding="async"
          />
        </div>
        <Heading>{active.name}</Heading>
        <div className="desc">
          {active.category} · {active.size}
        </div>
      </Link>

      {options.length > 1 && (
        <div
          className="packs"
          role="group"
          aria-label={`Pack sizes for ${active.name}`}
        >
          {options.map((v) => (
            <button
              key={v.id}
              type="button"
              data-do="pack"
              data-id={v.id}
              aria-pressed={v.id === active.id}
              onClick={() => setSelectedId(v.id)}
            >
              {v.size}
            </button>
          ))}
        </div>
      )}

      <div className="buy">
        <QuantityStepper value={qty} label={active.name} onChange={setQty} />
        <button
          type="button"
          className="add"
          data-do="add"
          data-id={active.id}
          onClick={() => addToCart(active.id, qty)}
        >
          Add to quote
        </button>
      </div>
    </article>
  );
}
