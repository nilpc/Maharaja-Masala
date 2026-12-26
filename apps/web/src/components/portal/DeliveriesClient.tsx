"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  FAIL_REASONS,
  formatDeliveryDates,
  formatMoneyIN,
  orderRef,
  todayInIndia,
  type OrderRecord,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch, apiPaged } from "@/lib/api";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { AuthBox } from "./AuthBox";

export function DeliveriesClient() {
  const { session, requestConfirm, showToast } = useStore();
  const [jobs, setJobs] = useState<OrderRecord[]>([]);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { recipient: string; cash: string; otp: string; reason: string; note: string; early: string }>
  >({});

  const load = useCallback(async () => {
    if (!session?.user?.deliveryPartner) return;
    try {
      const [list, avail] = await Promise.all([
        apiPaged<OrderRecord[]>("partner/deliveries"),
        apiFetch<{ available: boolean }>("partner/availability"),
      ]);
      setJobs(list.items);
      setAvailable(avail.available);
    } catch (err: any) {
      setError(err.message || "Could not load deliveries.");
    }
  }, [session?.user?.deliveryPartner]);

  useEffect(() => {
    void load();
  }, [load]);

  const setDraft = (id: string, field: string, value: string) =>
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        recipient: prev[id]?.recipient || "",
        cash: prev[id]?.cash || "",
        otp: prev[id]?.otp || "",
        reason: prev[id]?.reason || FAIL_REASONS[0],
        note: prev[id]?.note || "",
        early: prev[id]?.early || "",
        [field]: value,
      },
    }));

  const sendAction = async (
    order: OrderRecord,
    action: string,
    extra: Record<string, unknown> = {},
  ) => {
    setError("");
    try {
      await apiFetch("partner/deliveries", {
        id: order.id,
        revision: order.revision,
        action,
        ...extra,
      });
      showToast(`Delivery updated (${action}).`);
      await load();
    } catch (err: any) {
      setError(err.message || "Action failed. Refresh jobs and retry.");
    }
  };

  if (session === null) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Partner console" title="Assigned deliveries" level={1} />
        <p role="status" style={{ color: "var(--muted)" }}>
          Checking your session…
        </p>
      </section>
    );
  }

  if (!session.user) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Partner console" title="Assigned deliveries" level={1} />
        <AuthBox />
      </section>
    );
  }

  if (!session.user.deliveryPartner) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Restricted" title="Delivery partner access required" level={1} />
        <p>Ask the seller to approve your Google account from the Delivery team page.</p>
        <Link className="line" href="/account">
          Back to account
        </Link>
      </section>
    );
  }

  return (
    <section className="wrap section page">
      <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
        <SectionHeading eyebrow="Partner console" title="Assigned deliveries" level={1} />
        <label className="row" style={{ gap: 10, margin: 0 }}>
          <input
            type="checkbox"
            checked={available}
            onChange={async (e) => {
              const next = e.target.checked;
              setAvailable(next);
              await apiFetch("partner/availability", { available: next }).catch(() => {});
            }}
          />
          <span>Available for new jobs</span>
        </label>
      </div>

      {error && (
        <p role="alert" className="pin-no">
          {error}
        </p>
      )}

      {jobs.length ? (
        jobs.map((order) => {
          const sh = order.manual_shipment;
          const d = drafts[order.id] || {
            recipient: "",
            cash: String(order.cod_amount || ""),
            otp: "",
            reason: FAIL_REASONS[0],
            note: "",
            early: "",
          };
          return (
            <details key={order.id} className="work-item" data-record={order.id}>
              <summary>
                <span>
                  <b>{orderRef(order.id)}</b> · {order.contact?.name} ·{" "}
                  {order.contact?.city}
                </span>
                <span className="work-status">
                  {order.status} · {sh?.status || "Assigned"}
                </span>
              </summary>

              <div style={{ marginTop: 14 }}>
                <p className="shipment-current" style={{ marginTop: 0 }}>
                  <b>Shipment:</b> {sh?.status || "Assigned"} ·{" "}
                  {formatDeliveryDates(sh?.window)} · COD due:{" "}
                  <b>{formatMoneyIN(order.cod_amount)}</b>
                </p>

                {sh?.status !== "Assigned" && (
                  <p style={{ margin: "6px 0", color: "var(--muted)" }}>
                    {order.contact?.street}, {order.contact?.city} {order.contact?.pin}
                  </p>
                )}

                <div className="pair" style={{ marginTop: 12, gap: 10 }}>
                  {sh?.status === "Assigned" && (
                    <>
                      <button
                        type="button"
                        className="cta"
                        data-shipment-action="accept"
                        onClick={() => void sendAction(order, "accept")}
                      >
                        Accept job
                      </button>
                      <button
                        type="button"
                        className="line"
                        data-shipment-action="reject"
                        onClick={() =>
                          void sendAction(order, "reject", {
                            note: d.note || "Unable to cover route",
                          })
                        }
                      >
                        Reject job
                      </button>
                    </>
                  )}
                  {sh?.status === "Accepted" && (
                    <button
                      type="button"
                      className="cta"
                      data-shipment-action="dispatch"
                      onClick={() => void sendAction(order, "dispatch")}
                    >
                      Mark dispatched
                    </button>
                  )}
                  {sh?.status === "Dispatched" && (
                    <button
                      type="button"
                      className="cta"
                      data-shipment-action="out"
                      onClick={() =>
                        void sendAction(order, "out", {
                          from: sh?.window?.from || todayInIndia(),
                          to: sh?.window?.to || todayInIndia(),
                        })
                      }
                    >
                      Out for delivery
                    </button>
                  )}
                  {sh?.status === "Delivery attempt failed" && (
                    <button
                      type="button"
                      className="cta"
                      data-shipment-action="retryOut"
                      onClick={() =>
                        void sendAction(order, "retryOut", {
                          from: sh?.window?.from || todayInIndia(),
                          to: sh?.window?.to || todayInIndia(),
                        })
                      }
                    >
                      Retry out for delivery
                    </button>
                  )}
                </div>

                {sh?.status === "Out for delivery" && (
                  <div className="ops-box" style={{ marginBottom: 0 }}>
                    <h3>Complete COD handover</h3>
                    <div className="inline">
                      <label>
                        Recipient name
                        <input
                          name="recipient"
                          value={d.recipient}
                          onChange={(e) => setDraft(order.id, "recipient", e.target.value)}
                        />
                      </label>
                      <label>
                        Cash collected (₹)
                        <input
                          name="cash"
                          type="number"
                          value={d.cash}
                          onChange={(e) => setDraft(order.id, "cash", e.target.value)}
                        />
                      </label>
                      <label>
                        6-digit handover OTP
                        <input
                          name="otp"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={d.otp}
                          onChange={(e) => setDraft(order.id, "otp", e.target.value)}
                        />
                      </label>
                    </div>
                    <label>
                      Early handover reason (only if before window)
                      <input
                        name="early"
                        value={d.early}
                        onChange={(e) => setDraft(order.id, "early", e.target.value)}
                      />
                    </label>
                    <div className="pair" style={{ marginTop: 12 }}>
                      <button
                        type="button"
                        className="cta"
                        data-shipment-action="deliver"
                        onClick={() =>
                          requestConfirm({
                            title: "Confirm COD handover",
                            message: `Confirm cash collection of ${formatMoneyIN(Number(d.cash))} from ${d.recipient || "recipient"}.`,
                            confirmLabel: "Confirm delivered",
                            onConfirm: () =>
                              void sendAction(order, "deliver", {
                                recipient: d.recipient.trim(),
                                cash: Number(d.cash),
                                method: "COD",
                                otp: d.otp.trim(),
                                ...(d.early.trim() ? { early: d.early.trim() } : {}),
                              }),
                          })
                        }
                      >
                        Mark delivered &amp; cash collected
                      </button>
                      <button
                        type="button"
                        className="line"
                        data-shipment-action="fail"
                        onClick={() =>
                          void sendAction(order, "fail", {
                            reason: d.reason,
                            note: d.note,
                          })
                        }
                      >
                        Mark failed attempt
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </details>
          );
        })
      ) : (
        <p>No deliveries assigned right now.</p>
      )}
    </section>
  );
}
