import type { Metadata } from "next";
import { CartClient } from "@/components/portal/CartClient";

export const metadata: Metadata = {
  title: "Quote Bag",
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return <CartClient />;
}
