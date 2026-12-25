"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStore } from "@/context/StoreContext";
import { apiFetch, productImageUrl } from "@/lib/api";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { AuthBox } from "./AuthBox";

const PENDING_KEY = "mmCheckoutReq";

export function CartClient() {
  const router = useRouter();
  const { products, cart, setCartQty, clearCart, session, showToast } = useStore();
  const items = products.filter((p) => (cart[p.id] || 0) > 0);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const p = session?.user?.profile;
    if (!p) return;
    if (!name && p.name) setName(p.name);
    if (!phone && p.phone) setPhone(p.phone);
    if (!street && p.street) setStreet(p.street);
    if (!city && p.city) setCity(p.city);
    if (!pin && p.pin) setPin(p.pin);
  }, [session?.user?.profile]);

  const placeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.user || busy) return;
    setError("");
    setBusy(true);

    const payload = {
      name: name.trim(),
      phone: phone.trim(),
      street: street.trim(),
      city: city.trim(),
      pin: pin.trim(),
      email: session.user.email,
      items: items.map((p) => ({ id: p.id, qty: cart[p.id] })),
    };

    const snapshot = JSON.stringify(payload);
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
      const res = await apiFetch<{ id: string }>("orders", {
        ...payload,
        requestId,
      });
      try {
        window.sessionStorage.removeItem(PENDING_KEY);
      } catch {}
      clearCart();
      showToast("Quote request submitted.");
      router.push(`/account?open=${encodeURIComponent(res.id)}`);
    } catch (err: any) {
      setError(err.message || "Could not submit request. Please try again.");
    } finally {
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
            Requesting a quote is free. The seller confirms pricing, freight and
            delivery window before you accept. Payment is cash on delivery only.
          </p>
        </div>

        <div>
          {session === null ? (
            <div className="ops-box" style={{ marginTop: 0 }}>
              <h2>Checking sign-in…</h2>
              <p role="status" style={{ color: "var(--muted)", marginBottom: 0 }}>
                Verifying your session before checkout.
              </p>
            </div>
          ) : !session.user ? (
            <AuthBox />
          ) : (
            <form id="place" className="ops-box" style={{ marginTop: 0 }} onSubmit={placeOrder}>
              <h2>Delivery details</h2>
              <p style={{ marginTop: 4, color: "var(--muted)" }}>
                Signed in as {session.user.email}
              </p>
              <label>
                Full name or business
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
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
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="cta"
                disabled={busy}
                style={{ marginTop: 18, width: "100%" }}
              >
                {busy ? "Submitting…" : "Submit quote request →"}
              </button>
              {error && (
                <p role="alert" className="pin-no" style={{ marginBottom: 0 }}>
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
