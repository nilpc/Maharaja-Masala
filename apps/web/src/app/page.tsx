import Link from "next/link";
import {
  CATEGORY_META,
  RECIPES,
  SEED_PRODUCTS,
  groupedProducts,
} from "@maharaja/shared";
import { HomeCarousel } from "@/components/storefront/HomeCarousel";
import { HeroFilm } from "@/components/storefront/HeroFilm";
import { ProductCard } from "@/components/storefront/ProductCard";

import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export default function HomePage() {
  const products = SEED_PRODUCTS;
  const featured = groupedProducts(products.filter((p) => p.featured || p.id === "besan"));
  const groupedCount = groupedProducts(products).length;

  return (
    <>
      <link rel="preload" as="image" type="image/avif" href="/media/mob-cover.1ca1114635.avif" media="(max-width: 760px)" fetchPriority="high" />
      <link rel="preload" as="image" type="image/avif" href="/media/motion-poster.8187b875f1.avif" media="(width > 760px)" fetchPriority="high" />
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
        <HomeCarousel label="The Royal Collection">
          {featured.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </HomeCarousel>
      </section>

      <section className="banner valley with-photo">
        <picture>
          <source type="image/avif" media="(max-width: 1200px)" srcSet="/media/valley-1200.dc957438a1.avif" />
          <source type="image/avif" srcSet="/media/valley.9ee3502709.avif" />
          <img className="banner-photo" src="/images/valley.webp" alt="" loading="lazy" decoding="async" />
        </picture>
        <div className="wrap">
          <SectionHeading
            eyebrow="Our story"
            title="Rooted in Assam."
            accent="Packed in Silchar."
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

      <section className="wrap wholesale-banner">
        <div className="wholesale-note">
          <small>For shops and restaurants</small>
          <h2>Stock your shelves.<br /><em>Supply your kitchen.</em></h2>
          <p>Combine retail pouches and bulk packs up to 10 kg in one quote, including delivery.</p>
          <Link href="/bulk" prefetch={false} className="cta">
            Get a wholesale quote <Icon name="arrow" />
          </Link>
        </div>
        <picture className="case-art">
          <source type="image/avif" media="(max-width: 512px) and (max-resolution: 1.25dppx)" srcSet="/media/trade-kitchen-512.40a43e2e07.avif" />
          <source type="image/avif" srcSet="/media/trade-kitchen-768.6688fcc2bb.avif 768w, /media/trade-kitchen.6c8819e545.avif 1536w" sizes="auto, (max-width: 760px) 100vw, 50vw" />
          <img
            src="/images/trade-kitchen.webp"
            srcSet="/images/trade-kitchen-768.webp 768w, /images/trade-kitchen.webp 1536w"
            sizes="auto, (max-width: 760px) 100vw, 50vw"
            alt="A chef adding ground chilli to a copper kadai"
            loading="lazy"
            decoding="async"
            width="1536"
            height="1024"
          />
        </picture>
      </section>

      <section className="wrap section center" id="recipes">
        <SectionHeading eyebrow="From our kitchen" title="Cook with Maharaja" />
        <HomeCarousel label="Cook with Maharaja" className="recipes" continuous>
          {RECIPES.slice(0, 4).map((r, i) => (
            <Link key={r.id} href={`/recipes/${r.id + 1}`} prefetch={false}>
              <div
                className={i < 3 ? "food" : "food plate"}
                style={{ ["--pos" as string]: i * 50 + "%" }}
              />
              <h3>{r.name}</h3>
              <span>{r.minutes} min · View recipe →</span>
            </Link>
          ))}
        </HomeCarousel>
      </section>

      <section className="banner kitchen with-photo">
        <picture>
          <source type="image/avif" media="(max-width: 1200px)" srcSet="/media/dal-1200.053c085d92.avif" />
          <source type="image/avif" srcSet="/media/dal.27ba3a14d1.avif" />
          <img className="banner-photo" src="/images/dal.webp" alt="" loading="lazy" decoding="async" />
        </picture>
        <div className="wrap">
          <SectionHeading
            eyebrow="Featured recipe · 35 min"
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
