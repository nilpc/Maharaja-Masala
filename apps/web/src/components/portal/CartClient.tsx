"use client";

import { Challenge } from "@/components/ui/Challenge";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatAccountLabel } from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch, productImageUrl } from "@/lib/api";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { AuthBox } from "./AuthBox";

const PENDING_KEY = "mmCheckoutReq";

export function CartClient() {
  const router = useRouter();
  const {
    products,
    cart,
    setCartQty,
    clearCart,
    session,
    refreshSession,
    showToast,
  } = useStore();
  const items = products.filter((p) => (cart[p.id] || 0) > 0);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [pin, setPin] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const p = session?.user?.profile;
    if (!p) return;
    if (p.name) setName((prev) => prev || p.name || "");
    if (p.phone) setPhone((prev) => prev || p.phone || "");
    if (p.street) setStreet((prev) => prev || p.street || "");
    if (p.city) setCity((prev) => prev || p.city || "");
    if (p.pin) setPin((prev) => prev || p.pin || "");
  }, [session?.user?.profile]);

  const placeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const challenge = new FormData(e.currentTarget as HTMLFormElement).get("cf-turnstile-response");
    if (session === null || busy) return;
    setError("");
    setBusy(true);

    const signedIn = Boolean(session.user);
    const payload = {
      name: name.trim(),
      phone: phone.trim(),
      street: street.trim(),
      city: city.trim(),
      pin: pin.trim(),
      ...(signedIn && session.user ? { email: session.user.email } : {}),
      items: items.map((p) => ({ id: p.id, qty: cart[p.id] })),
    };

    const snapshot = JSON.stringify({ signedIn, ...payload });
    let requestId: string;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(PENDING_KEY) || "null");
      if (saved?.snapshot === snapshot && saved?.id) {
        requestId = saved.id;
      } else {
        requestId = crypto.randomUUID();
        window.sessionStorage.setItem(
          PENDING_KEY,
          JSON.stringify({ snapshot, id: requestId }),
        );
      }
    } catch {
      requestId = crypto.randomUUID();
    }

    try {
      const endpoint = signedIn ? "orders" : "orders/guest";
      const res = await apiFetch<{ id: string; guestAccount?: boolean }>(endpoint, {
        ...payload,
        ...(challenge ? { challenge } : {}),
        requestId,
      });
      try {
        window.sessionStorage.removeItem(PENDING_KEY);
      } catch {}
      if (!signedIn) {
        await refreshSession();
      }
      clearCart();
      showToast(
        signedIn
          ? "Quote request submitted."
          : "Order request submitted. Your details are saved for next time.",
      );
      router.push(`/account?open=${encodeURIComponent(res.id)}`);
    } catch (err: any) {
      setError(err.message || "Could not submit request. Please try again.");
    } finally {
      setAttempt((n) => n + 1);
      setBusy(false);
    }
  };

  if (!items.length) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Quote bag" title="Your bag is empty" level={1} />
        <p>Add spices from our collection to request a mixed quote.</p>
        <Link className="cta" href="/products">
          Browse spices →
        </Link>
      </section>
    );
  }

  return (
    <section className="wrap section page">
      <SectionHeading eyebrow="Quote bag" title="Review your request" level={1} />
      <div className="split" style={{ alignItems: "start", marginTop: 28 }}>
        <div>
          {items.map((p) => (
            <div key={p.id} className="lineitem">
              <img src={productImageUrl(p)} alt={p.name} />
              <div>
                <Link href={`/products/${p.id}`}>
                  <b>{p.name}</b>
                </Link>
                <div>{p.size}</div>
                <QuantityStepper
                  value={cart[p.id]}
                  label={p.name}
                  min={0}
                  onChange={(q) => setCartQty(p.id, q)}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => setCartQty(p.id, 0)}
              >
                ×
              </button>
            </div>
          ))}
          <p style={{ color: "var(--muted)" }}>
            Requesting a quote is free and requires a valid mobile number. Not
            all small orders are serviceable in every area — Star Food Udyog may
            call you to confirm availability, total and delivery. Cash on delivery
            only.
          </p>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          {session === null ? (
            <div className="ops-box" style={{ marginTop: 0 }}>
              <h2>Checking sign-in…</h2>
              <p role="status" style={{ color: "var(--muted)", marginBottom: 0 }}>
                Verifying your session before checkout.
              </p>
            </div>
          ) : (
            <>
              <form
                id="place"
                className="ops-box"
                style={{ marginTop: 0 }}
                onSubmit={placeOrder}
              >
                <h2>Delivery &amp; mobile details</h2>
                {session.user ? (
                  <p style={{ marginTop: 4, color: "var(--muted)" }}>
                    Signed in as{" "}
                    {formatAccountLabel(
                      session.user.email,
                      session.user.profile?.phone,
                    )}
                  </p>
                ) : (
                  <p style={{ marginTop: 4, color: "var(--muted)", fontSize: 14 }}>
                    No sign-in required. Enter your 10-digit mobile number so our
                    team can call to confirm area serviceability, rate and
                    delivery. Your details will be saved to an account
                    automatically for future orders.
                  </p>
                )}
                <label>
                  Full name or business
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  10-digit Indian mobile number
                  <input
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    required
                    pattern="[6-9]\d{9}"
                    maxLength={10}
                    autoComplete="tel-national"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
                <label>
                  Street address
                  <input
                    name="street"
                    required
                    minLength={2}
                    maxLength={180}
                    autoComplete="street-address"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                  />
                </label>
                <div className="inline">
                  <label>
                    City
                    <input
                      name="city"
                      required
                      minLength={2}
                      maxLength={80}
                      autoComplete="address-level2"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </label>
                  <label>
                    PIN code
                    <input
                      name="pin"
                      type="text"
                      inputMode="numeric"
                      required
                      pattern="[1-9]\d{5}"
                      maxLength={6}
                      autoComplete="postal-code"
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                    />
                  </label>
                </div>
                {!session.user && session.turnstileSiteKey && <Challenge key={attempt} siteKey={session.turnstileSiteKey} action="guest" />}
                <button
                  type="submit"
                  className="cta"
                  disabled={busy}
                  style={{ marginTop: 18, width: "100%" }}
                >
                  {busy
                    ? "Submitting…"
                    : session.user
                      ? "Submit quote request →"
                      : "Place order request with mobile →"}
                </button>
                {error && (
                  <p role="alert" className="pin-no" style={{ marginBottom: 0 }}>
                    {error}
                  </p>
                )}
              </form>

              {!session.user && (
                <div>
                  <p
                    style={{
                      margin: "0 0 10px",
                      fontSize: 14,
                      color: "var(--muted)",
                    }}
                  >
                    Optional: sign in to ask queries online or sync orders across
                    devices.{" "}
                    <Link href="/contact" className="line" prefetch={false}>
                      Just have a question without sharing your mobile number?
                      Ask a query online →
                    </Link>
                  </p>
                  <AuthBox />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
