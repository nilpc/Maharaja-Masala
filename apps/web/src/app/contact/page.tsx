import type { Metadata } from "next";
import Link from "next/link";
import { SilcharMap } from "@/components/storefront/SilcharMap";
import { EnquiryForm } from "@/components/storefront/EnquiryForm";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = {
  title: "Contact · Opposite Goshala, Kathal Road",
};

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string }>;
}) {
  const { topic } = await searchParams;
  const initialCategory = topic === "distributor" ? "Distribution" : "General";

  return (
    <>
      <section className="banner spread story">
        <div className="wrap">
          <small>Contact Maharaja</small>
          <h1>
            Let’s <em className="italic">talk.</em>
          </h1>
          <p>
            Ask about a spice, get help with an order or discuss distributing
            Maharaja in your area.
          </p>
          <a className="cta" href="#enquiry">
            Make an enquiry <Icon name="arrow" />
          </a>
        </div>
      </section>

      <SilcharMap />

      <section className="helpBand">
        <div className="wrap">
          <div>
            <Icon name="box" />
            <h3>Wholesale pricing</h3>
            <p>Choose your spices and pack quantities for a mixed quote.</p>
            <Link href="/bulk">Start a quote →</Link>
          </div>
          <div>
            <Icon name="doc" />
            <h3>Existing enquiries</h3>
            <p>Check the status of a request or review a price estimate.</p>
            <Link href="/account">Track a quote →</Link>
          </div>
          <div>
            <Icon name="pin" />
            <h3>Delivery &amp; coverage</h3>
            <p>Share your city and PIN code with your quote to confirm delivery.</p>
            <Link href="/faq">Delivery FAQs →</Link>
          </div>
        </div>
      </section>

      <EnquiryForm initialCategory={initialCategory} source="Contact" />
    </>
  );
}
