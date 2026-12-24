import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = { title: "Shipping and cancellations" };

export default function ShippingPage() {
  return (
    <section className="wrap section page">
      <Link className="back" href="/">
        ← Home
      </Link>
      <SectionHeading
        eyebrow="Customer care"
        title="Shipping and cancellations"
        level={1}
      />
      <h2 style={{ fontSize: 28, marginTop: 24 }}>Delivery</h2>
      <p>
        We confirm the route and delivery charges with each quotation. Follow
        the delivery window in your account. If delivery fails, check the
        tracking history for a revised date. Share your delivery code only at
        handover.
      </p>
      <h2 style={{ fontSize: 28, marginTop: 24 }}>Cancellations and refunds</h2>
      <p>
        Use Request cancellation before dispatch. Check the seller’s decision in
        your order history. For a damaged parcel, return or refund, contact Star
        Food Udyog with your order reference. The team will confirm next steps
        and any applicable refund terms.
      </p>
      <Link className="cta" href="/contact">
        Contact the team <Icon name="arrow" />
      </Link>
    </section>
  );
}
