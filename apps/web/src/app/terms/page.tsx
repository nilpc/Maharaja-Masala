import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export const metadata: Metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <section className="wrap section page">
      <Link className="back" href="/">
        ← Home
      </Link>
      <SectionHeading eyebrow="Star Food Udyog" title="Terms of use" level={1} />
      <p>
        Requesting a quote is free. Review pack sizes, freight, tax, payment
        terms and the validity date before accepting. Acceptance confirms your
        order. Pay the delivery partner the full amount in cash when your parcel
        arrives. The website records payments and does not collect card details.
      </p>
      <p>
        Packaging may vary. Check the label on your batch for ingredients,
        allergens and the best-before date. Contact us before ordering if you
        need a label or certificate.
      </p>
      <Link className="cta" href="/shipping">
        Delivery and refunds <Icon name="arrow" />
      </Link>
    </section>
  );
}
