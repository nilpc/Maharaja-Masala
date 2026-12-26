"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useStore } from "@/context/StoreContext";
import { productImageUrl } from "@/lib/api";

export function SearchModal() {
  const { searchOpen, setSearchOpen, products, searches, addSearch } = useStore();
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (searchOpen && !el.open) {
      el.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!searchOpen && el.open) {
      el.close();
    }
  }, [searchOpen]);

  const term = query.trim().toLowerCase();
  const results = !searchOpen ? [] : products.filter((p) =>
    [p.name, p.category, p.size, p.description]
      .join(" ")
      .toLowerCase()
      .includes(term),
  );
  const suggestions = !searchOpen ? [] : [...new Set([...searches, ...products.map((p) => p.name)])];

  return (
    <dialog
      ref={ref}
      aria-labelledby="dt-search"
      onCancel={(e) => {
        e.preventDefault();
        setSearchOpen(false);
      }}
      onClick={(e) => {
        if (e.target === ref.current) setSearchOpen(false);
      }}
    >
      <button
        type="button"
        className="x"
        aria-label="Close search"
        onClick={() => setSearchOpen(false)}
      >
        ×
      </button>
      <h2 id="dt-search">Search spices</h2>
      <input
        ref={inputRef}
        id="query"
        type="search"
        list="mm-suggestions"
        aria-label="Search by spice or size"
        placeholder="Try cumin or 10 kg"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onBlur={() => addSearch(query)}
      />
      <datalist id="mm-suggestions">
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div id="results" style={{ maxHeight: "55dvh", overflowY: "auto", marginTop: 12 }}>
        {results.length ? (
          results.map((p) => (
            <Link
              key={p.id}
              href={`/products/${p.id}`}
              prefetch={false}
              className="result"
              onClick={() => {
                addSearch(query);
                setSearchOpen(false);
              }}
            >
              <img src={productImageUrl(p)} alt="" loading="lazy" decoding="async" />
              <span>
                {p.name} · {p.size} →
              </span>
            </Link>
          ))
        ) : (
          <p>No matches. Try “cumin” or “chilli”.</p>
        )}
      </div>
    </dialog>
  );
}
