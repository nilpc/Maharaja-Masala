"use client";

import Link from "next/link";
import { useStore } from "@/context/StoreContext";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { AuthBox } from "./AuthBox";

export function AccountRequired() {
  const { session } = useStore();

  if (!session) {
    return <p className="wrap section" role="status">Checking your session…</p>;
  }

  return (
    <section className="wrap section page">
      {session.user ? (
        <>
          <SectionHeading eyebrow="Your account" title="Page unavailable" level={1} />
          <p>This page isn’t available to your account.</p>
          <Link className="line" href="/account">Back to account</Link>
        </>
      ) : (
        <>
          <SectionHeading eyebrow="Your account" title="Sign in to continue" level={1} />
          <AuthBox />
        </>
      )}
    </section>
  );
}
