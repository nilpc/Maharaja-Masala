"use client";

import { useState } from "react";
import Link from "next/link";
import { FLAVOUR_NOTES, groupKey, groupedProducts } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { Icon } from "@/components/ui/Icons";
import { SectionHeading } from "@/components/ui/SectionHeading";

export function SpiceGuideClient() {
  const { products } = useStore();
  const list = groupedProducts(products);
  const [index, setIndex] = useState(0);
  const active = list[index] || list[0];
  const note = active
    ? FLAVOUR_NOTES[groupKey(active)] || FLAVOUR_NOTES[active.id]
    : undefined;

  return (
    <>
      <section className="banner spread story">
        <div className="wrap">
          <small>Spice guide</small>
          <h1>
            Know your <em className="italic">spices.</em>
          </h1>
          <p>
            Explore the aromas, heat and cooking techniques behind Indian
            kitchen essentials.
          </p>
          <a className="cta" href="#library">
            Open guide <Icon name="arrow" />
          </a>
        </div>
      </section>

      <section className="wrap section">
        <SectionHeading eyebrow="The spice library" title="Find your flavour" />
        <div id="library" className="filters">
          {list.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              {p.name}
            </button>
          ))}
        </div>

        {active && note && (
          <div className="split guidePane">
            <img
              src={`/images/detail${note.detailIndex}.webp`}
              alt={`${active.name} illustration`}
              style={{ width: "100%", borderRadius: 10 }}
            />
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
              <Link className="cta" href={`/products/${active.id}`}>
                View {active.name} <Icon name="arrow" />
              </Link>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
