"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { Icon } from "@/components/ui/Icons";

export function BagDrawer() {
  const { bagOpen, setBagOpen, cart, products, setCartQty } = useStore();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (bagOpen && !el.open) el.showModal();
    else if (!bagOpen && el.open) el.close();
  }, [bagOpen]);

  const items = products.filter((p) => (cart[p.id] || 0) > 0);

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="dt-bag"
      onCancel={(e) => {
        e.preventDefault();
        setBagOpen(false);
      }}
      onClick={(e) => {
        if (e.target === ref.current) setBagOpen(false);
      }}
    >
      <button
        type="button"
        className="x"
        aria-label="Close bag"
        onClick={() => setBagOpen(false)}
      >
        ×
      </button>
      <h2 id="dt-bag">Your quote bag</h2>
      {items.length ? (
        <>
          {items.map((p) => (
            <div key={p.id} className="lineitem">
              <img src={productImageUrl(p)} alt={p.name} />
              <div>
                <Link href={`/products/${p.id}`} prefetch={false} onClick={() => setBagOpen(false)}>
                  <b>{p.name}</b>
                </Link>
                <div>{p.size}</div>
                <QuantityStepper
                  value={cart[p.id]}
                  label={p.name}
                  min={0}
                  onChange={(q) => setCartQty(p.id, q)}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => setCartQty(p.id, 0)}
              >
                ×
              </button>
            </div>
          ))}
          <p>Pricing and delivery confirmed by the seller.</p>
          <Link href="/cart" prefetch={false} className="cta" onClick={() => setBagOpen(false)}>
            Review request <Icon name="arrow" />
          </Link>
        </>
      ) : (
        <>
          <p>Your bag is empty.</p>
          <Link
            href="/products"
            prefetch={false}
            className="cta"
            onClick={() => setBagOpen(false)}
          >
            Choose spices <Icon name="arrow" />
          </Link>
        </>
      )}
    </dialog>
  );
}
