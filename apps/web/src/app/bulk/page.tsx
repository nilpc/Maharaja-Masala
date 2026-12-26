import type { Metadata } from "next";
import Link from "next/link";
import { BulkOrderClient } from "@/components/storefront/BulkOrderClient";
import { EnquiryForm } from "@/components/storefront/EnquiryForm";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = { title: "Wholesale & Bulk Orders" };

export default function BulkPage() {
  return (
    <>
      <section className="banner spread trade">
        <div className="wrap">
          <small>Wholesale orders</small>
          <h1>
            Order spices <em className="italic">in bulk.</em>
          </h1>
          <p>Mix retail packs and kitchen supplies in one order. Review your quote before you confirm.</p>
          <a className="cta" href="#builder">
            Build a quote <Icon name="arrow" />
          </a>
        </div>
      </section>

      <section className="wrap section">
        <SectionHeading eyebrow="For trade buyers" title="Who we supply" />
        <div className="columns">
          <div>
            <small>01</small>
            <h3>Retailers</h3>
            <p>Choose shelf packs across the range.</p>
          </div>
          <div>
            <small>02</small>
            <h3>Restaurants &amp; caterers</h3>
            <p>Plan quantities for daily menus and events.</p>
          </div>
          <div>
            <small>03</small>
            <h3>Distributors</h3>
            <p>Discuss supply for your sales territory.</p>
          </div>
        </div>
      </section>

      <section className="linen" id="builder">
        <div className="wrap section">
          <SectionHeading eyebrow="Pack comparison" title="Build your order" />
          <BulkOrderClient />
        </div>
      </section>

      <section className="journey">
        <div className="wrap section">
          <SectionHeading eyebrow="How it works" title="From selection to quote" />
          <div className="columns">
            <div>
              <small>01</small>
              <h3>Select</h3>
              <p>Choose the number of packs for each spice above.</p>
            </div>
            <div>
              <small>02</small>
              <h3>Review</h3>
              <p>Check your selection and provide your delivery city.</p>
            </div>
            <div>
              <small>03</small>
              <h3>Track</h3>
              <p>Follow your request from the account page.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="banner spread distribution">
        <div className="wrap">
          <small>Distribution</small>
          <h2>
            Distribute <em className="italic">Maharaja.</em>
          </h2>
          <p>Tell us where you supply shops and which spices your customers ask for.</p>
          <Link className="cta" href="/contact?topic=distributor">
            Discuss distribution <Icon name="arrow" />
          </Link>
        </div>
      </section>

      <EnquiryForm initialCategory="Wholesale" source="Wholesale" />
    </>
  );
}
