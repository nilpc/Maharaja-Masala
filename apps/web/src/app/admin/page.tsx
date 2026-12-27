import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminClient } from "@/components/portal/AdminClient";

export const metadata: Metadata = {
  title: "Orders · Admin",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="wrap section page">Checking your session…</div>}>
      <AdminClient />
    </Suspense>
  );
}
