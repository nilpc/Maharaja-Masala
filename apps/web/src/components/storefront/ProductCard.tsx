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
            key={active.id}
            src={productImageUrl(active)}
            srcSet={active.image ? undefined : `${productImageUrl(active)} 480w, ${productImageUrl(active, true)} 1080w`}
            width={480}
            height={480}
            sizes="auto, (max-width: 760px) 42vw, clamp(215px, 23vw, 335px)"
            alt=""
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
          onClick={(e) => {
            addToCart(active.id, qty);
            if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
            const bag = document.querySelector('button[data-do="bag"]');
            const img = e.currentTarget.closest("article")?.querySelector("img");
            if (!img || !bag) return;
            const a = img.getBoundingClientRect(), b = bag.getBoundingClientRect();
            if (b.bottom <= 0 || !b.width) return;
            const ghost = img.cloneNode() as HTMLImageElement;
            Object.assign(ghost.style, { position:"fixed", pointerEvents:"none", zIndex:"9999",
              top:a.top+"px", left:a.left+"px", height:a.height+"px", width:a.width+"px", objectFit:"contain" });
            document.body.append(ghost);
            const x = b.left+b.width/2-a.left-a.width/2, y = b.top+b.height/2-a.top-a.height/2;
            ghost.animate([{ transform:"scale(.78)" },
              {transform:"translate("+x+"px,"+y+"px) scale(.08)", opacity: .5}],
              {duration:490, easing:"cubic-bezier(.35,0,.25,1)"}).finished.finally(() => ghost.remove());
          }}
        >
          Add to quote
        </button>
      </div>
    </article>
  );
}
