import type { Metadata } from "next";
import { DeliveriesClient } from "@/components/portal/DeliveriesClient";

export const metadata: Metadata = {
  title: "Assigned Deliveries",
  robots: { index: false, follow: false },
};

export default function DeliveriesPage() {
  return <DeliveriesClient />;
}
