import type { Metadata } from "next";
import { SpiceGuideClient } from "@/components/storefront/SpiceGuideClient";

export const metadata: Metadata = { title: "Spice guide" };

export default function GuidePage() {
  return <SpiceGuideClient />;
}
