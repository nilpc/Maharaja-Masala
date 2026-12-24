import type { Metadata } from "next";
import { DeliveryTeamClient } from "@/components/portal/DeliveryTeamClient";

export const metadata: Metadata = {
  title: "Delivery Team",
  robots: { index: false, follow: false },
};

export default function DeliveryTeamPage() {
  return <DeliveryTeamClient />;
}
