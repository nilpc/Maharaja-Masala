import type { Metadata } from "next";
import { SectionHeading } from "@/components/ui/SectionHeading";

export const metadata: Metadata = { title: "Frequently Asked Questions" };

const ITEMS: Array<[string, string]> = [
  [
    "Can I mix spices in a quote?",
    "Yes. Add any combination of products and specify the number of packs for each.",
  ],
  [
    "Which packs can I order?",
    "Pack sizes range from ₹10 and ₹20 pouches and 100 g packs up to 1 kg, 5 kg and 10 kg trade bags.",
  ],
  [
    "How much does delivery cost?",
    "Share your city and PIN code. The seller confirms coverage, freight and timing before you commit.",
  ],
  [
    "Do I need to sign in or pay?",
    "You can browse as a guest. Verify your email or use Google when submitting a request. Payment is due in cash only at delivery.",
  ],
];

export default function FaqPage() {
  return (
    <section className="wrap section faq page">
      <SectionHeading eyebrow="Ordering & delivery" title="Common questions" level={1} />
      {ITEMS.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}
