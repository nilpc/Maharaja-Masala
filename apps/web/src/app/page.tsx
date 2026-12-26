import Link from "next/link";
import {
  CATEGORY_META,
  RECIPES,
  SEED_PRODUCTS,
  groupedProducts,
} from "@maharaja/shared";
import { HeroFilm } from "@/components/storefront/HeroFilm";
import { ProductCard } from "@/components/storefront/ProductCard";

import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export default function HomePage() {
  const products = SEED_PRODUCTS;
  const featured = groupedProducts(products.filter((p) => p.featured));
  const groupedCount = groupedProducts(products).length;

  return (
    <>
      <HeroFilm />

      <div className="wrap benefits">
        <div>
          <Icon name="leaf" />
          <div>
            <b>Whole &amp; ground</b>
            <span>
              {groupedCount} products ({products.length} packs)
            </span>
          </div>
        </div>
        <div>
          <Icon name="pin" />
          <div>
            <b>Packed in Assam</b>
            <span>Silchar, Cachar</span>
          </div>
        </div>
        <div>
          <Icon name="box" />
          <div>
            <b>Packs from ₹10 to 10 kg</b>
            <span>For home and trade</span>
          </div>
        </div>
        <div>
          <Icon name="doc" />
          <div>
            <b>One mixed quote</b>
            <span>Choose any combination</span>
          </div>
        </div>
      </div>

      <section className="wrap section center">
        <SectionHeading eyebrow="The Maharaja pantry" title="Shop by" accent="category" />
        <div className="cats">
          {CATEGORY_META.map((c) => (
            <Link key={c.slug} href={`/products/${c.slug}`} prefetch={false}>
              <span className={`circle ${c.imageClass}`} />
              {c.label}
            </Link>
          ))}
        </div>
      </section>

      <section className="wrap section featured">
        <div className="row">
          <SectionHeading eyebrow="Kitchen essentials" title="The Royal" accent="Collection" />
          <Link className="line" href="/products" prefetch={false}>
            View all →
          </Link>
        </div>
        <div className="grid">
          {featured.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      <section className="banner story">
        <div className="wrap">
          <SectionHeading
            eyebrow="Our story"
            title="Rooted in Assam."
            accent="Made for Indian kitchens."
          />
          <p>
            Our story begins on Kathal Road in Silchar, with the familiar
            crackle of cumin in hot oil.
          </p>
          <Link className="cta" href="/our-story" prefetch={false}>
            Discover our story <Icon name="arrow" />
          </Link>
        </div>
      </section>

      <section className="wholesale-banner">
        <div className="wrap section wholesale-note">
          <div>
            <small>For shops and restaurants</small>
            <h2>From a single pouch<br/>to a <em>full case.</em></h2>
            <p>Mix pack sizes and request a single price for your entire order, including delivery.</p>
            <Link href="/bulk" prefetch={false} className="cta">Build a wholesale quote <Icon name="arrow" /></Link>
          </div>
          <Link href="/bulk" prefetch={false} className="case-art" aria-label="See wholesale pack sizes">
            {["guntur","teja","besan"].map((id) => <img key={id} src={"/images/"+id+"480.webp"} alt="" loading="lazy" />)}
          </Link>
        </div>
      </section>

      <section className="wrap section center" id="recipes">
        <SectionHeading eyebrow="From our kitchen" title="Cook with Maharaja" />
        <div className="grid recipes">
          {RECIPES.slice(0, 3).map((r, i) => (
            <Link key={r.id} href={`/recipes/${r.id + 1}`} prefetch={false}>
              <div
                className="food"
                style={{ ["--pos" as string]: `${i * 50}%` }}
              />
              <h3>{r.name}</h3>
              <span>{r.minutes} min · View recipe →</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="banner kitchen">
        <div className="wrap">
          <SectionHeading
            eyebrow="Recipe of the day"
            title="A spoonful of"
            accent="tadka."
          />
          <p>
            Finish a bowl of golden dal with cumin, whole chillies and hot ghee.
          </p>
          <Link className="cta" href="/recipes/1" prefetch={false}>
            Cook dal tadka <Icon name="arrow" />
          </Link>
        </div>
      </section>

      <section className="reviews center">
        <div className="wrap">
          <SectionHeading
            eyebrow="Quality & assurance"
            title="Packed honestly in Silchar"
          />
          <div className="assurance-grid">
            <div>
              <b>FSSAI licensed</b>
              <span>Lic. No. 10322025000151</span>
            </div>
            <div>
              <b>Small-batch milling</b>
              <span>Freshly ground at Star Food Udyog, Kathal Road</span>
            </div>
            <div>
              <b>Zero added colour</b>
              <span>Pure whole seeds, dry chillies &amp; ground powders</span>
            </div>
            <div>
              <b>Quote before COD</b>
              <span>Approve itemized pricing before cash handover</span>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap section faq" id="faq">
        <SectionHeading eyebrow="Ordering & delivery" title="Common questions" />
        <details>
          <summary>Can I mix spices in a quote?</summary>
          <p>
            Yes. Add any combination of products and specify the number of packs
            for each.
          </p>
        </details>
        <details>
          <summary>Which packs can I order?</summary>
          <p>
            Pack sizes range from ₹10 and ₹20 pouches and 100 g packs up to 1 kg,
            5 kg and 10 kg trade bags.
          </p>
        </details>
        <details>
          <summary>How much does delivery cost?</summary>
          <p>
            Share your city and PIN code. The seller confirms coverage, freight
            and timing before you commit.
          </p>
        </details>
        <details>
          <summary>Do I need to sign in or pay?</summary>
          <p>
            You can browse as a guest. Verify your email or use Google when
            submitting a request. Payment is due in cash only at delivery.
          </p>
        </details>
      </section>
    </>
  );
}
