import type { Metadata } from "next";
import Link from "next/link";
import { SEED_PRODUCTS, groupedProducts } from "@maharaja/shared";
import { ProductCard } from "@/components/storefront/ProductCard";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = { title: "Our story · Silchar, Assam" };

export default function OurStoryPage() {
  const products = SEED_PRODUCTS;
  const featured = groupedProducts(products.filter((p) => p.featured));

  return (
    <>
      <section className="banner spread valley">
        <div className="wrap">
          <small>Our story</small>
          <h1>
            From Silchar,
            <em className="italic">with spice.</em>
          </h1>
          <p>
            In our corner of Assam, the first sound of a meal is often the
            crackle of cumin in hot oil.
          </p>
          <a className="cta" href="#origins">
            <span>↓</span> Meet Maharaja
          </a>
        </div>
      </section>

      <section id="origins" className="wrap origins section">
        <div className="portrait">
          <img
            src="/images/spices.webp"
            srcSet="/images/spices-768.webp 768w, /images/spices.webp 1280w"
            sizes="(max-width: 760px) 91vw, 44vw"
            width="1280"
            height="1280"
            decoding="async"
            alt="Cumin seeds, turmeric and dried red chillies"
          />
        </div>
        <div>
          <SectionHeading
            eyebrow="Star Food Udyog"
            title="Every kitchen has its own"
            accent="measure."
          />
          <p>
            A pinch of turmeric in the dal. A whole chilli in the tadka. A
            little roasted jeera stirred into cool yoghurt. The measures change
            from family to family.
          </p>
          <p>
            On Kathal Road in Silchar, Star Food Udyog packs the Maharaja spices
            that go into those everyday dishes. Our range brings together whole
            seeds, ground spices, dried chillies and Maharaja Besan.
          </p>
          <Link className="line" href="/contact">
            Find us in Silchar ↗
          </Link>
        </div>
      </section>

      <section className="journey">
        <div className="wrap section">
          <SectionHeading
            eyebrow="Our journey"
            title="From Kathal Road to your kitchen"
          />
          <div className="columns">
            <div>
              <small>01</small>
              <h3>Silchar</h3>
              <p>
                Star Food Udyog packs Maharaja spices on Kathal Road, opposite
                Goshala.
              </p>
            </div>
            <div>
              <small>02</small>
              <h3>The collection</h3>
              <p>
                Whole seeds for tempering, finely ground powders for colour,
                dried chillies for heat and 1 kg besan.
              </p>
            </div>
            <div>
              <small>03</small>
              <h3>Your kitchen</h3>
              <p>
                The same spice can finish a family meal or season a restaurant
                pot. Choose packs to suit your kitchen.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="linen">
        <div className="wrap section center">
          <SectionHeading eyebrow="The collection" title="Meet the range" />
          <div className="grid">
            {featured.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
          <div style={{ marginTop: 32 }}>
            <Link className="cta" href="/products">
              View all spices <Icon name="arrow" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
