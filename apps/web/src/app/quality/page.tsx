import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = { title: "Quality & process" };

const STEPS = [
  ["Sourcing", "Variety, growing conditions and harvest timing shape flavour."],
  ["Sorting & cleaning", "Separating stems and debris prepares the harvest for use."],
  ["Grinding", "Milling releases aromatic oils. Whole spices skip this step."],
  ["Packing", "A good seal protects spices from humidity and light."],
];

export default function QualityPage() {
  return (
    <>
      <section className="banner spread harvest">
        <div className="wrap">
          <small>Quality &amp; process</small>
          <h1>
            From seed <em className="italic">to pack.</em>
          </h1>
          <p>Learn how spices are prepared and what to check when choosing a pack.</p>
          <a className="cta" href="#checks">
            See the quality checks <Icon name="arrow" />
          </a>
        </div>
      </section>

      <section className="linen">
        <div className="wrap section">
          <SectionHeading eyebrow="An illustrated guide" title="From spice to packet" />
          <div className="process">
            {STEPS.map(([title, body], i) => (
              <div key={title}>
                <img src={`/images/detail${i}.webp`} alt="" loading="lazy" />
                <small>0{i + 1}</small>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="wrap section" id="checks">
        <SectionHeading eyebrow="At the shelf" title="Check your pack" />
        <div className="columns">
          <div>
            <small>01</small>
            <h3>Seal</h3>
            <p>Look for a clean, intact seal and a dry packet.</p>
          </div>
          <div>
            <small>02</small>
            <h3>Label</h3>
            <p>Confirm the ingredient list, pack weight, batch number and best-before date.</p>
          </div>
          <div>
            <small>03</small>
            <h3>Storage</h3>
            <p>Reseal after use. Keep away from steam, heat and direct sunlight.</p>
          </div>
        </div>
        <div style={{ marginTop: 32 }}>
          <Link className="cta" href="/contact">
            Request batch documents <Icon name="arrow" />
          </Link>
        </div>
      </section>
    </>
  );
}
