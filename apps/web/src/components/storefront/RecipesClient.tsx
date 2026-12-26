"use client";

import { useState } from "react";
import Link from "next/link";
import { RECIPES } from "@maharaja/shared";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

const MEALS = ["All", "Breakfast", "Lunch", "Dinner", "Snacks"] as const;

export function RecipesClient() {
  const [meal, setMeal] = useState<(typeof MEALS)[number]>("All");
  const filtered = RECIPES.filter((r) => meal === "All" || r.meal === meal);

  return (
    <>
      <section className="banner spread kitchen">
        <div className="wrap">
          <small>Maharaja recipes · 35 min</small>
          <h1>
            Golden dal, <em>hot tadka.</em>
          </h1>
          <p>
            Cumin, dried chilli and hot ghee. Three ingredients that bring a pot
            of lentils to life.
          </p>
          <Link className="cta" href="/recipes/1">
            Cook dal tadka <Icon name="arrow" />
          </Link>
        </div>
      </section>

      <section className="wrap section center">
        <SectionHeading eyebrow="The Maharaja cookbook" title="What’s cooking?" />
        <div className="filters">
          {MEALS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={meal === m}
              onClick={() => setMeal(m)}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="supper">
          {filtered.map((r) => (
            <Link key={r.id} href={`/recipes/${r.id + 1}`}>
              <div
                className="dishImage"
                style={{ backgroundImage: `url(/images/plate${r.id}.webp)` }}
              />
              <div>
                <small>
                  {r.meal} · {r.minutes} min
                </small>
                <h3>{r.name} ↗</h3>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="banner spread pitika">
        <div className="wrap">
          <small>Flavours of Assam</small>
          <h2>
            Assamese <em className="italic">aloo pitika.</em>
          </h2>
          <p>
            Mash warm potatoes with mustard oil and a crumbled chilli for a
            simple side to serve with rice and dal.
          </p>
          <Link className="cta" href="/recipes/4">
            Try aloo pitika <Icon name="arrow" />
          </Link>
        </div>
      </section>
    </>
  );
}
