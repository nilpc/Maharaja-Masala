import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountClient } from "@/components/portal/AccountClient";

export const metadata: Metadata = {
  title: "Account",
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <Suspense fallback={<div className="wrap section page">Loading account…</div>}>
      <AccountClient />
    </Suspense>
  );
}
