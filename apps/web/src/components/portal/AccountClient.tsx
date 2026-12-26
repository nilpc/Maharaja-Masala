"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  formatAccountLabel,
  formatDateIN,
  formatDeliveryDates,
  formatMoneyIN,
  isPhoneAccountEmail,
  orderRef,
  type CustomerPreferences,
  type DeviceSession,
  type OrderRecord,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch, apiPaged } from "@/lib/api";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { PaginationStrip } from "@/components/ui/PaginationStrip";
import { AuthBox } from "./AuthBox";

const TABS = [
  ["orders", "Orders"],
  ["addresses", "Addresses"],
  ["notifications", "Notifications"],
  ["devices", "Devices"],
  ["profile", "Profile"],
] as const;

export function AccountClient() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") || "orders";
  const openParam = params.get("open") || "";

  const { session, refreshSession, requestConfirm, openHandoverModal, showToast } =
    useStore();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [orderTotal, setOrderTotal] = useState(0);
  const [orderOffset, setOrderOffset] = useState(0);
  const [prefs, setPrefs] = useState<CustomerPreferences>({
    addresses: [],
    saved: [],
    emailUpdates: true,
  });
  const [notices, setNotices] = useState<Array<{ order_id: string; event: string; created: string }>>([]);
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [error, setError] = useState("");
  const [profileForm, setProfileForm] = useState({
    name: "",
    phone: "",
    street: "",
    city: "",
    pin: "",
  });
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});

  const loadOrders = useCallback(
    async (offset = 0) => {
      if (!session?.user) return;
      try {
        const res = await apiPaged<OrderRecord[]>(`orders?offset=${offset}`);
        setOrders(res.items);
        setOrderTotal(res.total);
        setOrderOffset(res.offset);
      } catch (err: any) {
        setError(err.message || "Could not load orders.");
      }
    },
    [session?.user],
  );

  const loadAll = useCallback(async () => {
    if (!session?.user) return;
    setError("");
    try {
      const [p] = await Promise.all([
        apiFetch<CustomerPreferences>("preferences"),
        loadOrders(0),
      ]);
      setPrefs({
        addresses: p.addresses || [],
        saved: p.saved || [],
        emailUpdates: p.emailUpdates !== false,
      });
      if (tab === "notifications") {
        setNotices(await apiFetch("notifications"));
      }
      if (tab === "devices") {
        setDevices(await apiFetch("devices"));
      }
    } catch (err: any) {
      setError(err.message || "Could not load account data.");
    }
  }, [loadOrders, session?.user, tab]);

  useEffect(() => {
    if (session?.user?.profile) {
      setProfileForm({
        name: session.user.profile.name || "",
        phone: session.user.profile.phone || "",
        street: session.user.profile.street || "",
        city: session.user.profile.city || "",
        pin: session.user.profile.pin || "",
      });
    }
  }, [session?.user?.profile]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const setTab = (next: string) => router.push(`/account?tab=${next}`);

  const toggleEmails = async (checked: boolean) => {
    setError("");
    try {
      const saved = await apiFetch<CustomerPreferences>("preferences", {
        emailUpdates: checked,
      });
      setPrefs(saved);
      showToast(checked ? "Email updates enabled." : "Optional email updates paused.");
    } catch (err: any) {
      setError(err.message || "Could not update email preferences.");
    }
  };

  const storeProfileAddress = async () => {
    setError("");
    try {
      const source = {
        name: profileForm.name.trim(),
        phone: profileForm.phone.trim(),
        street: profileForm.street.trim(),
        city: profileForm.city.trim(),
        pin: profileForm.pin.trim(),
      };
      const nextAddresses = [...(prefs.addresses || []), source].slice(0, 10);
      const saved = await apiFetch<CustomerPreferences>("preferences", {
        addresses: nextAddresses,
      });
      setPrefs(saved);
      showToast("Saved to address book.");
    } catch (err: any) {
      setError(err.message || "Check your profile address before saving.");
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("profile", profileForm);
      await refreshSession();
      showToast("Profile updated.");
    } catch (err: any) {
      setError(err.message || "Check your profile details.");
    }
  };

  const acceptQuote = (o: OrderRecord) => {
    requestConfirm({
      title: "Accept Cash on Delivery quote?",
      message: `Accept ${orderRef(o.id)} for ${formatMoneyIN(o.price)}. Pay in cash when delivered.`,
      confirmLabel: "Accept quote",
      onConfirm: async () => {
        setError("");
        try {
          await apiFetch("orders/accept", { id: o.id, revision: o.revision });
          showToast("Quote accepted.");
          await loadOrders(orderOffset);
        } catch (err: any) {
          setError(err.message || "Quote changed. Refresh and try again.");
        }
      },
    });
  };

  const respondQuote = async (o: OrderRecord, decision: "Decline" | "Revise") => {
    setError("");
    try {
      await apiFetch("orders/respond", {
        id: o.id,
        revision: o.revision,
        decision,
        note: noteDraft[o.id] || "",
      });
      showToast(decision === "Decline" ? "Quote declined." : "Revision requested.");
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Could not update quote.");
    }
  };

  const sendMessage = async (o: OrderRecord) => {
    const msg = (noteDraft[o.id] || "").trim();
    if (msg.length < 3) {
      setError("Write a short message first.");
      return;
    }
    setError("");
    try {
      await apiFetch("orders/message", {
        id: o.id,
        revision: o.revision,
        message: msg,
      });
      setNoteDraft((prev) => ({ ...prev, [o.id]: "" }));
      showToast("Message sent to seller.");
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Could not send message.");
    }
  };

  const cancelOrder = async (o: OrderRecord) => {
    setError("");
    try {
      await apiFetch("orders/cancel", { id: o.id, revision: o.revision });
      showToast("Cancellation requested.");
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Cancellation unavailable.");
    }
  };

  const showHandover = async (o: OrderRecord) => {
    setError("");
    try {
      const res = await apiFetch<{ code: string; until: string }>(
        `orders/${o.id}/handover`,
      );
      openHandoverModal({
        title: `Handover code · ${orderRef(o.id)}`,
        code: res.code,
        until: res.until,
      });
    } catch (err: any) {
      setError(err.message || "Handover code unavailable.");
    }
  };

  const logout = async (all = false) => {
    await apiFetch(all ? "logout-all" : "logout", {});
    await refreshSession();
    showToast(all ? "Signed out of all devices." : "Signed out.");
  };

  if (session === null) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Your account" title="Orders & preferences" level={1} />
        <p role="status" style={{ color: "var(--muted)" }}>
          Checking your session…
        </p>
      </section>
    );
  }

  if (!session.user) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Your account" title="Sign in to track orders" level={1} />
        <AuthBox />
      </section>
    );
  }

  return (
    <section className="wrap section page">
      <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
        <div>
          <SectionHeading eyebrow="Your account" title="Orders & preferences" level={1} />
          <p style={{ margin: "6px 0 0", color: "var(--muted)" }}>
            {formatAccountLabel(session.user.email, session.user.profile?.phone)}
            {session.user.seller && (
              <>
                {" · "}
                <Link href="/admin" className="line">
                  Seller console
                </Link>
              </>
            )}
            {session.user.seller && (
              <>
                {" · "}
                <Link href="/delivery-team" className="line">
                  Delivery team
                </Link>
              </>
            )}
            {session.user.deliveryPartner && (
              <>
                {" · "}
                <Link href="/deliveries" className="line">
                  Partner deliveries
                </Link>
              </>
            )}
          </p>
          {isPhoneAccountEmail(session.user.email) && (
            <p
              style={{
                margin: "8px 0 0",
                fontSize: 13,
                color: "var(--muted)",
                maxWidth: 680,
              }}
            >
              Account created automatically from your order details — your
              mobile number and address stay pre-filled on this device for
              future orders, and our team can call you for serviceability or
              delivery updates.
            </p>
          )}
        </div>
        <button type="button" className="line" onClick={() => void logout(false)}>
          Sign out
        </button>
      </div>

      <div className="account-nav" role="navigation" aria-label="Account sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <p id="accountError" role="alert" className="pin-no" style={{ minHeight: 0, margin: "8px 0" }}>
        {error}
      </p>

      {tab === "orders" && (
        <div>
          {orders.length ? (
            <>
              {orders.map((o) => {
                const defaultOpen = Boolean(openParam && o.id === openParam);
                const sh = o.manual_shipment;
                const receipts = (o.payments || []).filter(
                  (p) =>
                    !["Refund pending", "Refund approved", "Settled"].includes(p.kind),
                );
                return (
                  <details
                    key={o.id}
                    className="work-item"
                    data-record={o.id}
                    open={defaultOpen || undefined}
                  >
                    <summary>
                      <span>
                        <b>{orderRef(o.id)}</b> · {formatDateIN(o.created)} ·{" "}
                        {o.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}
                      </span>
                      <span className={`work-status os-${o.status}`}>
                        {o.status}
                        {o.price ? ` · ${formatMoneyIN(o.price)}` : ""}
                      </span>
                    </summary>

                    <div style={{ marginTop: 14 }}>
                      <p style={{ margin: "6px 0" }}>
                        <b>Items:</b>{" "}
                        {o.lines.map((l) => `${l.name} (${l.size}) × ${l.qty}`).join(" · ")}
                      </p>
                      <p style={{ margin: "6px 0", color: "var(--muted)" }}>
                        Deliver to: {o.contact?.name}, {o.contact?.street},{" "}
                        {o.contact?.city} {o.contact?.pin}
                      </p>

                      {o.quote_window && (
                        <div className="ops-box" style={{ marginBlock: 12 }}>
                          <p style={{ margin: 0 }}>
                            <b>Quote valid through:</b> {o.quote_window.expiry} ·{" "}
                            <b>Delivery window:</b>{" "}
                            {formatDeliveryDates(o.quote_window)} ·{" "}
                            <b>Total:</b> {formatMoneyIN(o.price)} (Cash on delivery)
                          </p>
                          <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--muted)" }}>
                            Tax {formatMoneyIN(o.quote_window.tax)} · Freight{" "}
                            {formatMoneyIN(o.quote_window.freight)} · Discount{" "}
                            {formatMoneyIN(o.quote_window.discount)}
                          </p>
                        </div>
                      )}

                      {sh && (
                        <p style={{ margin: "8px 0" }}>
                          <b>Delivery:</b> {sh.status} · {sh.partner} ·{" "}
                          {formatDeliveryDates(sh.window)}
                        </p>
                      )}

                      <div className="pair" style={{ gap: 10, marginTop: 12 }}>
                        {o.status === "Priced" && o.cancellation !== "Requested" && (
                          <>
                            <button
                              type="button"
                              className="cta"
                              data-accept={o.id}
                              onClick={() => acceptQuote(o)}
                            >
                              Accept COD quote
                            </button>
                            <button
                              type="button"
                              className="line"
                              onClick={() => void respondQuote(o, "Revise")}
                            >
                              Request revision
                            </button>
                            <button
                              type="button"
                              className="line"
                              onClick={() => void respondQuote(o, "Decline")}
                            >
                              Decline
                            </button>
                          </>
                        )}

                        {sh?.status === "Out for delivery" && (
                          <button
                            type="button"
                            className="cta"
                            data-handover={o.id}
                            onClick={() => void showHandover(o)}
                          >
                            Show delivery code
                          </button>
                        )}

                        {o.price && o.status !== "Cancelled" && (
                          <a
                            className="line"
                            href={`/api/orders/${o.id}/invoice${["Confirmed", "Dispatched", "Delivered", "Closed"].includes(o.status) ? "?confirm=1" : ""}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Download PDF ↓
                          </a>
                        )}

                        {receipts.map((r) => (
                          <a
                            key={r.receipt}
                            className="line"
                            href={`/api/orders/${o.id}/invoice?receipt=${encodeURIComponent(r.receipt)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Receipt ({r.kind}) ↓
                          </a>
                        ))}

                        {["Received", "Reviewing", "Priced", "Confirmed"].includes(o.status) &&
                          o.cancellation === "" && (
                            <button
                              type="button"
                              className="line"
                              style={{ color: "var(--wine)" }}
                              onClick={() => void cancelOrder(o)}
                            >
                              Request cancellation
                            </button>
                          )}
                      </div>

                      {["Received", "Reviewing", "Priced"].includes(o.status) && (
                        <div className="inline" style={{ marginTop: 14 }}>
                          <input
                            type="text"
                            placeholder="Add a note or question about this quote"
                            value={noteDraft[o.id] || ""}
                            onChange={(e) =>
                              setNoteDraft((prev) => ({
                                ...prev,
                                [o.id]: e.target.value,
                              }))
                            }
                            style={{ flex: 1, marginTop: 0 }}
                          />
                          <button
                            type="button"
                            className="line"
                            onClick={() => void sendMessage(o)}
                          >
                            Send message
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                );
              })}
              <PaginationStrip
                total={orderTotal}
                offset={orderOffset}
                pageSize={50}
                onPage={(next) => void loadOrders(next)}
              />
            </>
          ) : (
            <p>
              No quote requests yet.{" "}
              <Link href="/products" className="line">
                Browse spices →
              </Link>
            </p>
          )}
        </div>
      )}

      {tab === "addresses" && (
        <div className="ops-box">
          <h2>Address book · {(prefs.addresses || []).length}</h2>
          <p>
            Save your default delivery profile so future requests fill in quickly.
          </p>
          <button
            type="button"
            className="cta"
            data-store="true"
            onClick={() => void storeProfileAddress()}
          >
            Save current profile to address book
          </button>
          <div style={{ marginTop: 18 }}>
            {(prefs.addresses || []).map((a, i) => (
              <div key={i} className="ops-row">
                <span>
                  <b>{a.name}</b> — {a.street}, {a.city} {a.pin} ({a.phone})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "notifications" && (
        <div>
          <div className="ops-box">
            {session?.emailUpdatesAvailable === false ? (
              <p>Track updates here. Email notifications are currently unavailable for this account.</p>
            ) : (
            <label className="row" style={{ gap: 12, justifyContent: "flex-start" }}>
              <input
                type="checkbox"
                data-emails="true"
                checked={prefs.emailUpdates !== false}
                onChange={(e) => void toggleEmails(e.target.checked)}
              />
              <span>Receive optional order status email updates</span>
            </label>
            )}
          </div>
          {notices.map((n, i) => (
            <div key={i} className="ops-row">
              <span>
                <b>{orderRef(n.order_id)}</b> · {n.event}
              </span>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>
                {formatDateIN(n.created, true)}
              </span>
            </div>
          ))}
        </div>
      )}

      {tab === "devices" && (
        <div className="ops-box">
          <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
            <h2>Active sessions</h2>
            <button type="button" className="line" onClick={() => void logout(true)}>
              Sign out everywhere
            </button>
          </div>
          {devices.map((d) => (
            <div key={d.device_id} className="ops-row">
              <span>
                <b>{d.device}</b>
                {d.current ? " (this device)" : ""} · Last active{" "}
                {formatDateIN(d.seen, true)}
              </span>
              {!d.current && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch("devices/remove", { id: d.device_id });
                    setDevices(await apiFetch("devices"));
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "profile" && (
        <form className="ops-box" style={{ maxWidth: 600 }} onSubmit={saveProfile}>
          <h2>Default delivery profile</h2>
          <label>
            Name
            <input
              name="name"
              required
              value={profileForm.name}
              onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
            />
          </label>
          <label>
            Mobile
            <input
              name="phone"
              required
              value={profileForm.phone}
              onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
            />
          </label>
          <label>
            Street address
            <input
              name="street"
              required
              value={profileForm.street}
              onChange={(e) => setProfileForm((p) => ({ ...p, street: e.target.value }))}
            />
          </label>
          <div className="inline">
            <label>
              City
              <input
                name="city"
                required
                value={profileForm.city}
                onChange={(e) => setProfileForm((p) => ({ ...p, city: e.target.value }))}
              />
            </label>
            <label>
              PIN code
              <input
                name="pin"
                required
                value={profileForm.pin}
                onChange={(e) => setProfileForm((p) => ({ ...p, pin: e.target.value }))}
              />
            </label>
          </div>
          <button type="submit" className="cta" style={{ marginTop: 14 }}>
            Save profile
          </button>
        </form>
      )}
    </section>
  );
}
