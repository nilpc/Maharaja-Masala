"use client";

import { useState } from "react";
import Link from "next/link";
import { RECIPES, type RecipeItem } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { ProductCard } from "./ProductCard";

export function RecipeDetailClient({ recipe }: { recipe: RecipeItem }) {
  const { products, cookbook, toggleCookbook } = useStore();
  const [serves, setServes] = useState(2);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const isSaved = cookbook.includes(recipe.id);

  const spiceItems = recipe.productIds
    .map((id) => products.find((p) => p.id === id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const nextRecipes = [1, 3, 5].map((n) => RECIPES[(recipe.id + n) % RECIPES.length]);

  return (
    <div className="recipe-detail">
      <section className="wrap section">
        <Link className="back" href="/recipes">
          ← All recipes
        </Link>
        <div className="split">
          <div
            className="dishImage"
            style={{
              backgroundImage: `url(/images/plate${recipe.id}.webp)`,
              minHeight: 300,
              marginBottom: 0,
            }}
          />
          <div>
            <small>
              {recipe.meal} · {recipe.minutes} min ·{" "}
              {recipe.minutes >= 35 ? "Intermediate" : "Easy"}
            </small>
            <h1>{recipe.name}</h1>
            <p>
              With{" "}
              {spiceItems
                .map((p) => p.name.toLowerCase())
                .join(", ") || "Maharaja spices"}
              .
            </p>
            <button
              type="button"
              className="cta"
              onClick={() => toggleCookbook(recipe.id)}
            >
              {isSaved ? "Saved ✓" : "Save recipe"}
            </button>
          </div>
        </div>
      </section>

      <section className="linen">
        <div className="wrap section split" style={{ alignItems: "start" }}>
          <div>
            <div className="row" style={{ gap: 16, flexWrap: "wrap", marginBottom: 16 }}>
              <h2>Ingredients ({serves} servings)</h2>
              <QuantityStepper
                value={serves}
                label="servings"
                min={1}
                max={12}
                onChange={setServes}
              />
            </div>
            {recipe.ingredients.map((line, i) => {
              const parts = line.split(" ");
              const num = Number(parts[0]);
              const scaled = Number.isFinite(num)
                ? `${Number(((num * serves) / 2).toFixed(2))} ${parts.slice(1).join(" ")}`
                : line;
              return (
                <label key={i} className="check">
                  <input
                    type="checkbox"
                    checked={Boolean(checked[i])}
                    onChange={(e) =>
                      setChecked((prev) => ({ ...prev, [i]: e.target.checked }))
                    }
                  />
                  <span>{scaled}</span>
                </label>
              );
            })}
            <p>Adjust salt and chilli to taste.</p>
          </div>

          <div>
            <SectionHeading eyebrow="Step by step" title="Method" />
            {recipe.steps.map((s, k) => (
              <p key={k}>
                <b style={{ color: "var(--wine)" }}>0{k + 1}</b> &nbsp;{s}
              </p>
            ))}
          </div>
        </div>
      </section>

      <section className="wrap section">
        <SectionHeading eyebrow="From the collection" title="Shop the ingredients" />
        <div className="grid">
          {spiceItems.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      <section className="linen">
        <div className="wrap section">
          <SectionHeading eyebrow="More to try" title="Keep cooking" />
          <div className="supper">
            {nextRecipes.map((r) => (
              <Link key={r.id} href={`/recipes/${r.id + 1}`}>
                <div
                  className="dishImage"
                  style={{ backgroundImage: `url(/images/plate${r.id}.webp)` }}
                />
                <small>
                  {r.meal} · {r.minutes} min
                </small>
                <h3>{r.name} ↗</h3>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
