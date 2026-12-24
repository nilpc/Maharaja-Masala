"use client";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";

export function BulkOrderClient() {
  const { products, addToCart, setBagOpen, showToast } = useStore();
  const [counts, setCounts] = useState<Record<string, number>>({});

  const totalPacks = Object.values(counts).reduce((a, b) => a + (b || 0), 0);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalPacks <= 0) {
      showToast("Choose at least one pack");
      return;
    }
    for (const [id, n] of Object.entries(counts)) {
      if (n > 0) addToCart(id, n);
    }
    setCounts({});
    setBagOpen(true);
  };

  return (
    <form id="catalogue" onSubmit={onSubmit}>
      {products.map((p) => (
        <div key={p.id} className="packRow">
          <img src={productImageUrl(p)} alt={p.name} loading="lazy" />
          <Link href={`/products/${p.id}`}>{p.name}</Link>
          <span>{p.size}</span>
          <label>
            Packs
            <input
              type="number"
              min={0}
              max={999}
              name={p.id}
              aria-label={`${p.name} ${p.size} packs`}
              value={counts[p.id] ?? 0}
              onChange={(e) => {
                const n = Math.max(0, Math.min(999, Number(e.target.value) || 0));
                setCounts((prev) => ({ ...prev, [p.id]: n }));
              }}
            />
          </label>
        </div>
      ))}
      <div className="row total">
        <b id="selectedPacks">
          {totalPacks} {totalPacks === 1 ? "pack" : "packs"}
        </b>
        <button type="submit" className="cta">
          Add to quote →
        </button>
      </div>
    </form>
  );
}
