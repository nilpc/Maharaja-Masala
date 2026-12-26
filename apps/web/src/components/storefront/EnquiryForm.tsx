"use client";

import { Challenge } from "@/components/ui/Challenge";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { enquiryRef, isPhoneAccountEmail } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch } from "@/lib/api";
import { SectionHeading } from "@/components/ui/SectionHeading";

export function ContactEnquiryForm() {
  const params = useSearchParams();
  const initialCategory =
    params.get("topic") === "distributor" ? "Distribution" : "General";
  return <EnquiryForm initialCategory={initialCategory} source="Contact" />;
}

const OPTIONS: Array<[string, string]> = [
  ["General", "General enquiry"],
  ["Product information", "Product enquiry"],
  ["Wholesale", "Wholesale enquiry"],
  ["Distribution", "Distributor partnership"],
  ["Delivery", "Order support"],
  ["Retail", "Retail"],
  ["Quality documents", "Quality documents"],
];

const GUIDES: Record<string, string> = {
  Distribution:
    "Tell us about your distribution business, the towns and retailers you serve, and your expected monthly volumes.",
  Delivery:
    "Include your order reference and the help you need. Keep your delivery code private.",
  Wholesale:
    "List the spices, pack sizes, quantities and delivery PIN code you need.",
  "Product information":
    "Tell us which spice or pack size you are asking about.",
  Retail: "Tell us where you shop and which product you are looking for.",
  "Quality documents": "Mention the product and the document you need.",
};

export function EnquiryForm({
  initialCategory = "General",
  source = "Contact",
}: {
  initialCategory?: string;
  source?: "Contact" | "Wholesale";
}) {
  const { session } = useStore();
  const [category, setCategory] = useState(initialCategory);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const touched = useRef(new Set<string>());
  const pendingRef = useRef<{ snapshot: string; id: string } | null>(null);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    const user = session?.user;
    if (!user) return;
    if (!touched.current.has("name") && user.profile?.name) setName((prev) => prev || user.profile?.name || "");
    if (!touched.current.has("city") && user.profile?.city) setCity((prev) => prev || user.profile?.city || "");
    if (!touched.current.has("email") && user.email && !isPhoneAccountEmail(user.email)) {
      setEmail((prev) => prev || user.email);
    }
  }, [session?.user]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const challenge = new FormData(e.currentTarget as HTMLFormElement).get("cf-turnstile-response");
    if (busy) return;
    setStatus("");
    setError("");
    const payload = { source, category, name, city, email, message };
    const snapshot = JSON.stringify(payload);
    if (pendingRef.current?.snapshot !== snapshot) {
      pendingRef.current = { snapshot, id: crypto.randomUUID() };
    }
    setBusy(true);
    try {
      const receipt = await apiFetch<{ id: string }>("enquiries", {
        ...payload,
        ...(challenge ? { challenge } : {}),
        requestId: pendingRef.current.id,
      });
      pendingRef.current = null;
      setName("");
      setCity("");
      setEmail("");
      setMessage("");
      setStatus(
        `Enquiry received. Your reference is ${enquiryRef(receipt.id)}.`,
      );
    } catch (err: any) {
      setError(err.message || "Unable to send enquiry. Please try again.");
    } finally {
      setAttempt((n) => n + 1);
      setBusy(false);
    }
  };

  return (
    <section className="linen" id="enquiry">
      <div className="wrap section split">
        <div>
          <SectionHeading eyebrow="Contact the team" title="How can we help?" />
          <p id="enquiryGuide" aria-live="polite">
            {GUIDES[category] || "Tell us what you need and where you’re based."}
          </p>
          <p>
            The Maharaja team will use your email to respond.{" "}
            <Link href="/privacy" prefetch={false} className="line">
              Privacy information
            </Link>
          </p>
        </div>

        <form id="ask" data-source={source} onInput={(e) => touched.current.add((e.target as HTMLInputElement).name)} onSubmit={onSubmit}>
          <label>
            Enquiry type
            <select
              name="category"
              aria-describedby="enquiryGuide"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {OPTIONS.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Name or business
            <input
              name="name"
              required
              minLength={2}
              maxLength={80}
              autoComplete="organization"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            City or service area
            <input
              name="city"
              required
              minLength={2}
              maxLength={100}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
          <label>
            Email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Message
            <textarea
              name="message"
              required
              minLength={5}
              maxLength={600}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          {session?.turnstileSiteKey && <Challenge key={attempt} siteKey={session.turnstileSiteKey} action="enquiry" />}
          <button type="submit" className="cta" disabled={busy}>
            {category === "Distribution"
              ? "Send partnership enquiry →"
              : "Send enquiry →"}
          </button>
          <p role="status" className="enquiry-feedback">
            {status}
          </p>
          <p role="alert" className="enquiry-feedback">
            {error}
          </p>
        </form>
      </div>
    </section>
  );
}
