import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { PrivacyClearButton } from "@/components/storefront/PrivacyClearButton";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <section className="wrap section page">
      <Link className="back" href="/">
        ← Home
      </Link>
      <SectionHeading eyebrow="Account information" title="Privacy" level={1} />
      <p>
        We save your verified email, delivery profile and quote requests in our
        store database. When you send an enquiry, we save the details you
        provide so the team can respond. Use the account page to update delivery
        details for future orders. Sign out on shared devices.
      </p>
      <p>
        Your bag and cookbook stay on this browser. Your saved spices and
        addresses sync to your account. Your assigned delivery partner sees the
        delivery address while fulfilling the order. We use Google for sign-in,
        Neon for storage and Resend for email. Contact Star Food Udyog through
        the enquiry form for corrections, access or deletion requests. Clearing
        browser data leaves account records intact.
      </p>
      <PrivacyClearButton />
    </section>
  );
}
