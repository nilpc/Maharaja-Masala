import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Icon } from "@/components/ui/Icons";

export default function NotFound() {
  return (
    <section className="wrap section page">
      <SectionHeading eyebrow="404" title="Page unavailable" level={1} />
      <p>The page you asked for could not be found.</p>
      <Link className="cta" href="/products">
        Browse spices <Icon name="arrow" />
      </Link>
    </section>
  );
}
