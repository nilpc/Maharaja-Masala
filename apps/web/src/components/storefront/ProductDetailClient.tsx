"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DishImage } from "./DishImage";
import { useRouter } from "next/navigation";
import {
  FLAVOUR_NOTES,
  RECIPES,
  groupKey,
  groupedProducts,
  variantsOf,
  type CatalogProduct,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";
import { Icon } from "@/components/ui/Icons";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { ProductCard } from "./ProductCard";

export function ProductDetailClient({ product }: { product: CatalogProduct }) {
  const router = useRouter();
  const { products, saved, toggleSaved, addToCart, markRecent, openZoomModal } =
    useStore();
  const liveProduct = products.find((p) => p.id === product.id) || product;
  const g = groupKey(liveProduct);
  const note = FLAVOUR_NOTES[g] || FLAVOUR_NOTES[liveProduct.id] || {
    title: liveProduct.name,
    heat: 0,
    pair: "Everyday Indian cooking",
    tip: "Reseal after use to preserve aroma.",
    recipes: [0, 1, 2],
    detailIndex: 0,
  };
  const options = variantsOf(liveProduct, products);
  const thumbs = liveProduct.image
    ? [{ src: liveProduct.image, label: "Packet" }]
    : [
        { src: productImageUrl(liveProduct, true), preview: productImageUrl(liveProduct), label: "Packet" },
        { src: `/images/detail${note.detailIndex}.webp`, preview: `/images/detail${note.detailIndex}-160.webp`, label: "Spice illustration" },
        { src: `/images/plate${note.recipes[0]}.webp`, preview: `/images/plate${note.recipes[0]}-512.webp`, label: "Serving suggestion" },
      ];

  const [activePic, setActivePic] = useState(0);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    markRecent(liveProduct.id);
  }, [liveProduct.id, markRecent]);

  const related = groupedProducts(
    products.filter((x) => groupKey(x) !== g),
  ).slice(0, 3);

  const isSaved = saved.includes(liveProduct.id);

  return (
    <div className="product-detail">
      <div className="wrap section">
        <Link className="back" href="/products">
          ← All spices
        </Link>
        <div className="split">
          <div>
            <button
              type="button"
              className="magnify"
              aria-label="Enlarge selected photo"
              onClick={() =>
                openZoomModal({
                  title: liveProduct.name,
                  src: thumbs[activePic].src,
                  alt: liveProduct.name,
                })
              }
            >
              <img
                src={thumbs[activePic]?.src || productImageUrl(liveProduct, true)}
                fetchPriority="high"
                alt={liveProduct.name}
              />
            </button>
            {thumbs.length > 1 && (
              <div className="thumbs">
                {thumbs.map((t, i) => (
                  <button
                    key={t.src}
                    type="button"
                    aria-label={t.label}
                    aria-pressed={activePic === i}
                    onClick={() => setActivePic(i)}
                  >
                    <img src={"preview" in t ? t.preview : t.src} width={72} height={72} alt="" decoding="async" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <small>{liveProduct.category}</small>
            <div className="row" style={{ gap: 12 }}>
              <h1>{liveProduct.name}</h1>
              <button
                type="button"
                className="fav"
                aria-label={`Save ${liveProduct.name}`}
                aria-pressed={isSaved}
                onClick={() => toggleSaved(liveProduct.id)}
              >
                <Icon name="heart" />
              </button>
            </div>
            <p>{liveProduct.description}</p>

            <label>
              Pack size
              <select
                aria-label="Pack size"
                value={liveProduct.id}
                disabled={options.length <= 1}
                onChange={(e) => router.push(`/products/${e.target.value}`)}
              >
                {options.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.size} · {v.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="buy product-detail-main-buy" style={{ justifyContent: "flex-start" }}>
              <QuantityStepper
                value={qty}
                label={liveProduct.name}
                onChange={setQty}
              />
              <button
                type="button"
                className="add"
                data-do="add"
                data-id={liveProduct.id}
                onClick={() => addToCart(liveProduct.id, qty)}
              >
                Add to quote
              </button>
            </div>

            <p style={{ marginTop: 14, color: "var(--muted)" }}>
              Price by quote · Confirm freight and payment at handover with the seller
            </p>

            <details>
              <summary>Ingredients &amp; label</summary>
              <p>
                {liveProduct.ingredients ||
                  "Confirm exact ingredients and allergens on the pack or request a label from the seller."}
              </p>
            </details>
            <details>
              <summary>Storage &amp; shelf life</summary>
              <p>
                {liveProduct.storage ||
                  "Keep sealed in a cool, dry cupboard. Follow the best-before date printed on your batch."}
              </p>
            </details>
          </div>
        </div>
      </div>

      <div className="stickyBuy">
        <div className="buy">
          <QuantityStepper value={qty} label={liveProduct.name} onChange={setQty} />
          <button
            type="button"
            className="add"
            data-do="add"
            data-id={liveProduct.id}
            onClick={() => addToCart(liveProduct.id, qty)}
          >
            Add to quote
          </button>
        </div>
      </div>

      <section className="linen">
        <div className="wrap section split">
          <div>
            <small>Kitchen notes</small>
            <h2>{note.title}</h2>
            <div className="heat" aria-label={`Estimated heat ${note.heat} of 5`}>
              {Array.from({ length: 5 }, (_, k) => (
                <i key={k} className={k < note.heat ? "on" : undefined} />
              ))}
              <span>Estimated heat · {note.heat}/5</span>
            </div>
            <p>{note.tip}</p>
            <b>Pairs well with</b>
            <p>{note.pair}</p>
          </div>
          <DishImage id={note.recipes[0]} style={{ minHeight: 280 }} />
        </div>
      </section>

      <section className="wrap section">
        <small>Recommended dishes</small>
        <h2>In the kitchen</h2>
        <div className="supper">
          {note.recipes.map((rid) => {
            const r = RECIPES[rid];
            if (!r) return null;
            return (
              <Link key={rid} href={`/recipes/${rid + 1}`}>
                <DishImage id={rid} />
                <small>
                  {r.meal} · {r.minutes} min
                </small>
                <h3>{r.name} ↗</h3>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="linen">
        <div className="wrap section">
          <small>Pairings</small>
          <h2>Complete your spice box</h2>
          <div className="grid">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
