"use client";

import { useState } from "react";
import Link from "next/link";
import { CATEGORY_META } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";

export function BulkOrderClient() {
  const { products, addManyToCart, setBagOpen, showToast } = useStore();
  const [counts, setCounts] = useState<Record<string, number>>({});

  const totalPacks = Object.values(counts).reduce((a, b) => a + (b || 0), 0);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalPacks <= 0) {
      showToast("Choose at least one pack");
      return;
    }
    const entries = Object.entries(counts).filter(([, n]) => n > 0);
    addManyToCart(entries);
    setCounts({});
    setBagOpen(true);
  };

  const knownCategories = new Set<string>(CATEGORY_META.map((c) => c.category));
  const groups = [
    ...CATEGORY_META.map((c) => ({
      key: c.slug,
      label: c.label,
      items: products.filter((p) => p.category === c.category),
    })),
    {
      key: "other",
      label: "More products",
      items: products.filter((p) => !knownCategories.has(p.category)),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <form id="catalogue" onSubmit={onSubmit}>
      {groups.map((group) => (
        <div key={group.key}>
          <h3 className="bulk-cat">{group.label}</h3>
          {group.items.map((p) => (
            <div key={p.id} className="packRow">
              <img src={productImageUrl(p)} alt={p.name} loading="lazy" />
              <Link href={`/products/${p.id}`} prefetch={false}>
                {p.name}
              </Link>
              <span>{p.size}</span>
              <label>
                Packs
                <input
                  type="number"
                  min={0}
                  max={999}
                  name={p.id}
                  placeholder="0"
                  aria-label={`${p.name} ${p.size} packs`}
                  value={counts[p.id] ? String(counts[p.id]) : ""}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(999, Number(e.target.value) || 0));
                    setCounts((prev) => ({ ...prev, [p.id]: n }));
                  }}
                />
              </label>
            </div>
          ))}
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
