"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  formatMoneyIN,
  type DeliveryPartner,
  type PartnerPerformance,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch } from "@/lib/api";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { AuthBox } from "./AuthBox";

export function DeliveryTeamClient() {
  const { session, showToast } = useStore();
  const [partners, setPartners] = useState<DeliveryPartner[]>([]);
  const [perf, setPerf] = useState<PartnerPerformance[]>([]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session?.user?.seller) return;
    try {
      const [list, stats] = await Promise.all([
        apiFetch<DeliveryPartner[]>("seller/delivery-partners"),
        apiFetch<PartnerPerformance[]>("seller/performance"),
      ]);
      setPartners(list);
      setPerf(stats);
    } catch (err: any) {
      setError(err.message || "Could not load delivery partners.");
    }
  }, [session?.user?.seller]);

  useEffect(() => {
    void load();
  }, [load]);

  if (session === null) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Seller console" title="Delivery team" level={1} />
        <p role="status" style={{ color: "var(--muted)" }}>
          Checking your session…
        </p>
      </section>
    );
  }

  if (!session.user) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Seller console" title="Delivery team" level={1} />
        <AuthBox />
      </section>
    );
  }

  if (!session.user.seller) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Restricted" title="Seller access required" level={1} />
        <p>Sign in with the seller Google account to manage delivery partners.</p>
        <Link className="line" href="/account">
          Back to account
        </Link>
      </section>
    );
  }

  const savePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await apiFetch("seller/delivery-partners", {
        email: email.trim(),
        name: name.trim(),
        businessPhone: businessPhone.trim(),
      });
      setEmail("");
      setName("");
      setBusinessPhone("");
      showToast("Delivery partner saved.");
      await load();
    } catch (err: any) {
      setError(err.message || "Could not save delivery partner.");
    } finally {
      setBusy(false);
    }
  };

  const disablePartner = async (id: string) => {
    setError("");
    try {
      await apiFetch("seller/delivery-partners/disable", { id });
      showToast("Delivery partner disabled.");
      await load();
    } catch (err: any) {
      setError(err.message || "Could not disable partner.");
    }
  };

  return (
    <section id="deliveryTeam" className="wrap section page">
      <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
        <SectionHeading eyebrow="Seller console" title="Delivery team" level={1} />
        <Link className="line" href="/admin">
          ← Back to orders
        </Link>
      </div>

      <div className="split" style={{ alignItems: "start", marginTop: 24 }}>
        <form className="ops-box" style={{ marginTop: 0 }} onSubmit={savePartner}>
          <h2>Approve delivery partner</h2>
          <p>The partner must sign in once with Google before being approved.</p>
          <label>
            Partner Google email
            <input
              name="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Partner / dispatch name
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
            Business dispatch phone
            <input
              name="businessPhone"
              type="tel"
              required
              placeholder="+919000000002"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
            />
          </label>
          <button type="submit" className="cta" disabled={busy} style={{ marginTop: 12 }}>
            {busy ? "Saving…" : "Save partner"}
          </button>
          {error && (
            <p role="alert" className="pin-no" style={{ marginBottom: 0 }}>
              {error}
            </p>
          )}
        </form>

        <div>
          <h2>Approved partners</h2>
          <div className="delivery-team-list">
            {partners.length ? (
              partners.map((p) => (
                <article key={p.id} className="shipment-card">
                  <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <strong>{p.name}</strong>
                      <div style={{ fontSize: 14, color: "var(--muted)" }}>
                        {p.email} · {p.business_phone}
                      </div>
                    </div>
                    <span className="work-status">
                      {!p.active
                        ? "Disabled"
                        : p.available
                          ? "Available"
                          : "Unavailable"}
                    </span>
                  </div>
                  {p.active && (
                    <button
                      type="button"
                      className="line"
                      style={{ color: "var(--wine)", marginTop: 8 }}
                      onClick={() => void disablePartner(p.id)}
                    >
                      Disable partner
                    </button>
                  )}
                </article>
              ))
            ) : (
              <p>No delivery partners approved yet.</p>
            )}
          </div>
        </div>
      </div>

      {perf.length > 0 && (
        <div style={{ marginTop: 32 }}>
          <h2>COD performance</h2>
          <table className="business-table">
            <thead>
              <tr>
                <th>Partner</th>
                <th className="amount">Jobs</th>
                <th className="amount">Delivered</th>
                <th className="amount">Settled</th>
                <th className="amount">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {perf.map((row) => (
                <tr key={row.customer_id}>
                  <td data-label="Partner">{row.name}</td>
                  <td data-label="Jobs" className="amount">
                    {row.jobs}
                  </td>
                  <td data-label="Delivered" className="amount">
                    {row.delivered}
                  </td>
                  <td data-label="Settled" className="amount">
                    {formatMoneyIN(row.settled)}
                  </td>
                  <td data-label="Outstanding" className="amount">
                    {formatMoneyIN(row.outstanding)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
