"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ENQUIRY_STAGES,
  ORDER_STATUSES,
  PRODUCT_CATEGORIES,
  formatAccountLabel,
  formatDateIN,
  formatDeliveryDates,
  formatMoneyIN,
  isPhoneAccountEmail,
  orderRef,
  todayInIndia,
  type AuditRecord,
  type CatalogProduct,
  type CustomerSummary,
  type DeliveryPartner,
  type EnquiryRecord,
  type OrderRecord,
  type OverviewResponse,
  type ReportResponse,
  type SellerOrdersSummary,
} from "@maharaja/shared";
import { useStore } from "@/context/StoreContext";
import { apiFetch, apiPaged } from "@/lib/api";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { PaginationStrip } from "@/components/ui/PaginationStrip";
import { AuthBox } from "./AuthBox";

const ADMIN_TABS = [
  ["orders", "Orders"],
  ["overview", "Overview"],
  ["reports", "Reports"],
  ["catalog", "Catalog"],
  ["enquiries", "Enquiries"],
  ["customers", "Customers"],
  ["settings", "Settings"],
  ["audit", "Audit"],
] as const;

export function AdminClient() {
  const router = useRouter();
  const params = useSearchParams();
  const view = params.get("view") || "orders";
  const orderParam = params.get("order") || "";

  const { session, requestConfirm, showToast } = useStore();

  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  // Orders state
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [orderTotal, setOrderTotal] = useState(0);
  const [orderOffset, setOrderOffset] = useState(0);
  const [summary, setSummary] = useState<SellerOrdersSummary | null>(null);
  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [daysFilter, setDaysFilter] = useState("0");
  const [sortOrder, setSortOrder] = useState("newest");
  const [selectedOrderId, setSelectedOrderId] = useState(orderParam);
  const [partners, setPartners] = useState<DeliveryPartner[]>([]);

  // Quote editor state
  const [editStatus, setEditStatus] = useState("Received");
  const [editUnits, setEditUnits] = useState<string[]>([]);
  const [editFreight, setEditFreight] = useState("0");
  const [editTax, setEditTax] = useState("0");
  const [editDiscount, setEditDiscount] = useState("0");
  const [editExpiry, setEditExpiry] = useState(todayInIndia());
  const [editFrom, setEditFrom] = useState(todayInIndia());
  const [editTo, setEditTo] = useState(todayInIndia());
  const [editStockChecked, setEditStockChecked] = useState(false);
  const [editTracking, setEditTracking] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editDecision, setEditDecision] = useState("");

  // Delivery assignment & COD state
  const [partnerId, setPartnerId] = useState("");
  const [deliveryRef, setDeliveryRef] = useState("");
  const [cashRef, setCashRef] = useState("");
  const [approvalCode, setApprovalCode] = useState("");

  // Hybrid phone-management state
  const [callPrice, setCallPrice] = useState("");
  const [callTracking, setCallTracking] = useState("");
  const [callNote, setCallNote] = useState("");
  const [callPreset, setCallPreset] = useState(
    "Small order not serviceable in this area",
  );
  const [callBusy, setCallBusy] = useState(false);

  // Other views
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [pinsText, setPinsText] = useState("");
  const pinsDirtyRef = useRef(false);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportTab, setReportTab] = useState("");
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [editingSku, setEditingSku] = useState<CatalogProduct | null>(null);
  const [skuForm, setSkuForm] = useState({
    name: "",
    category: PRODUCT_CATEGORIES[0] as string,
    size: "",
    description: "",
    ingredients: "",
    storage: "",
    group: "",
    featured: false,
    hidden: false,
    archived: false,
    image: "",
  });
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [auditRows, setAuditRows] = useState<AuditRecord[]>([]);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;

  useEffect(() => {
    if (orderParam) setSelectedOrderId(orderParam);
  }, [orderParam]);

  useEffect(() => {
    if (!selectedOrder) return;
    setEditStatus(selectedOrder.status);
    setEditUnits(
      selectedOrder.quote_window?.units?.map(String) ||
        selectedOrder.lines.map(() => ""),
    );
    setEditFreight(String(selectedOrder.quote_window?.freight ?? 0));
    setEditTax(String(selectedOrder.quote_window?.tax ?? 0));
    setEditDiscount(String(selectedOrder.quote_window?.discount ?? 0));
    setEditExpiry(selectedOrder.quote_window?.expiry || todayInIndia());
    setEditFrom(selectedOrder.quote_window?.from || todayInIndia());
    setEditTo(selectedOrder.quote_window?.to || todayInIndia());
    setEditStockChecked(false);
    setEditTracking(selectedOrder.tracking || "");
    setEditNote(selectedOrder.internal_note || "");
    setEditDecision("");
    setDeliveryRef(selectedOrder.manual_shipment?.reference || "");
    setCashRef("");
    setApprovalCode("");
    setCallPrice(selectedOrder.price ? String(selectedOrder.price) : "");
    setCallTracking(selectedOrder.tracking || "");
    setCallNote("");
    setCallPreset("Small order not serviceable in this area");
  }, [selectedOrder?.id, selectedOrder?.revision]);

  const loadOrders = useCallback(
    async (offset = 0) => {
      if (!session?.user?.seller) return;
      try {
        const qs = new URLSearchParams({
          offset: String(offset),
          q: searchQ,
          status: statusFilter,
          sort: sortOrder,
          summary: "1",
          days: daysFilter,
        });
        const res = await apiPaged<{
          items: OrderRecord[];
          summary: SellerOrdersSummary;
        }>(`seller/orders?${qs.toString()}`);
        setOrders(res.items.items || []);
        setSummary(res.items.summary || null);
        setOrderTotal(res.total);
        setOrderOffset(res.offset);
        const list = await apiFetch<DeliveryPartner[]>("seller/delivery-partners");
        setPartners(list.filter((p) => p.active));
      } catch (err: any) {
        setError(err.message || "Could not load orders.");
      }
    },
    [daysFilter, searchQ, session?.user?.seller, sortOrder, statusFilter],
  );

  const loadReport = useCallback(
    async (from = reportFrom, to = reportTo) => {
      if (!session?.user?.seller) return;
      try {
        const qs = new URLSearchParams();
        if (from) qs.set("from", from);
        if (to) qs.set("to", to);
        const data = await apiFetch<ReportResponse>(`seller/reports?${qs}`);
        setReport(data);
        if (!reportTab && data.sections[0]) setReportTab(data.sections[0].key);
      } catch (err: any) {
        setError(err.message || "Could not load reports.");
      }
    },
    [reportFrom, reportTab, reportTo, session?.user?.seller],
  );

  useEffect(() => {
    if (!session?.user?.seller) return;
    setError("");
    if (view === "orders") {
      void loadOrders(0);
    } else if (view === "overview" || view === "settings") {
      apiFetch<OverviewResponse>("seller/overview")
        .then((d) => {
          setOverview(d);
          if (!pinsDirtyRef.current) setPinsText(d.summary.pins || "");
        })
        .catch((err) => setError(err.message));
    } else if (view === "reports") {
      void loadReport();
    } else if (view === "catalog") {
      apiFetch<CatalogProduct[]>("seller/catalog")
        .then(setCatalog)
        .catch((err) => setError(err.message));
    } else if (view === "enquiries") {
      apiFetch<{ enquiries: EnquiryRecord[] }>("seller/enquiries")
        .then((d) => setEnquiries(d.enquiries || []))
        .catch((err) => setError(err.message));
    } else if (view === "customers") {
      apiPaged<CustomerSummary[]>("seller/customers")
        .then((d) => setCustomers(d.items))
        .catch((err) => setError(err.message));
    } else if (view === "audit") {
      apiPaged<AuditRecord[]>("seller/audit")
        .then((d) => setAuditRows(d.items))
        .catch((err) => setError(err.message));
    }
  }, [loadOrders, loadReport, session?.user?.seller, view]);

  if (session === null) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Seller console" title="Store operations" level={1} />
        <p role="status" style={{ color: "var(--muted)" }}>
          Checking your session…
        </p>
      </section>
    );
  }

  if (!session.user) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Seller console" title="Sign in as seller" level={1} />
        <AuthBox />
      </section>
    );
  }

  if (!session.user.seller) {
    return (
      <section className="wrap section page">
        <SectionHeading eyebrow="Restricted" title="Seller access required" level={1} />
        <p>Sign in with the configured seller Google account to continue.</p>
        <Link className="line" href="/account">
          Back to account
        </Link>
      </section>
    );
  }

  const saveOrderUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setError("");
    setInfo("");

    const isPriced = editStatus === "Priced" && !editDecision;
    const unitsNum = editUnits.map((u) => Number(u));
    const freightNum = Number(editFreight);
    const taxNum = Number(editTax);
    const discountNum = Number(editDiscount);
    const total = isPriced
      ? selectedOrder.lines.reduce(
          (sum, l, i) => sum + l.qty * (unitsNum[i] || 0),
          taxNum + freightNum - discountNum,
        )
      : selectedOrder.price;

    try {
      await apiFetch("seller/orders", {
        id: selectedOrder.id,
        revision: selectedOrder.revision,
        status: editStatus,
        price: total,
        tracking: editTracking,
        internal_note: editNote,
        decision: editDecision || undefined,
        ...(isPriced
          ? {
              from: editFrom,
              to: editTo,
              stockChecked: editStockChecked,
              quote: {
                units: unitsNum,
                freight: freightNum,
                tax: taxNum,
                discount: discountNum,
                expiry: editExpiry,
              },
            }
          : {}),
      });
      showToast("Order saved.");
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Could not update order.");
    }
  };

  const runCallAction = async (
    action:
      | "declineUnserviceable"
      | "confirmByCall"
      | "dispatchByCall"
      | "deliverByCall",
    extra: Record<string, unknown>,
    successMsg: string,
  ) => {
    if (!selectedOrder || callBusy) return;
    setError("");
    setInfo("");
    setCallBusy(true);
    try {
      await apiFetch("seller/call-action", {
        id: selectedOrder.id,
        revision: selectedOrder.revision,
        action,
        ...extra,
      });
      setCallNote("");
      showToast(successMsg);
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Could not apply phone update.");
    } finally {
      setCallBusy(false);
    }
  };

  const assignDelivery = async () => {
    if (!selectedOrder) return;
    setError("");
    try {
      await apiFetch("seller/manual-delivery", {
        id: selectedOrder.id,
        revision: selectedOrder.revision,
        action: selectedOrder.manual_shipment ? "reassign" : "assign",
        partnerAccount: partnerId,
        priority: "Standard",
        reference: deliveryRef.trim(),
        from: selectedOrder.quote_window?.from || todayInIndia(),
        to: selectedOrder.quote_window?.to || todayInIndia(),
      });
      showToast("Delivery assigned.");
      await loadOrders(orderOffset);
    } catch (err: any) {
      setError(err.message || "Could not assign delivery partner.");
    }
  };

  const requestApprovalCode = async () => {
    if (!selectedOrder) return;
    setError("");
    setInfo("");
    try {
      await apiFetch("seller/approval", {
        id: selectedOrder.id,
        revision: selectedOrder.revision,
        action: "Settled",
      });
      setInfo("Check your seller email for the approval code.");
    } catch (err: any) {
      setError(err.message || "Could not send approval code.");
    }
  };

  const settleCash = () => {
    if (!selectedOrder || !selectedOrder.price) return;
    requestConfirm({
      title: "Confirm COD settlement",
      message: `Mark ${formatMoneyIN(selectedOrder.price)} as settled for ${orderRef(selectedOrder.id)}.`,
      confirmLabel: "Confirm settlement",
      onConfirm: async () => {
        setError("");
        try {
          await apiFetch("seller/payment", {
            id: selectedOrder.id,
            revision: selectedOrder.revision,
            kind: "Settled",
            amount: selectedOrder.price,
            method: "COD",
            reference: cashRef.trim(),
            approval: approvalCode.trim(),
          });
          setInfo("Cash settlement recorded.");
          await loadOrders(orderOffset);
        } catch (err: any) {
          setError(err.message || "Could not record cash settlement.");
        }
      },
    });
  };

  const savePins = async () => {
    setError("");
    try {
      await apiFetch("seller/coverage", { pins: pinsText });
      showToast("Delivery PIN codes saved.");
    } catch (err: any) {
      setError(err.message || "Check each 6-digit PIN code.");
    }
  };

  const saveSku = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("seller/catalog", {
        ...(editingSku ? { id: editingSku.id, version: editingSku.version } : {}),
        name: skuForm.name,
        category: skuForm.category,
        size: skuForm.size,
        description: skuForm.description,
        ingredients: skuForm.ingredients,
        storage: skuForm.storage,
        group: skuForm.group || undefined,
        featured: skuForm.featured,
        hidden: skuForm.hidden,
        archived: skuForm.archived,
        ...(skuForm.image ? { image: skuForm.image } : {}),
      });
      showToast("Catalog item saved.");
      setEditingSku(null);
      setSkuForm({
        name: "",
        category: PRODUCT_CATEGORIES[0],
        size: "",
        description: "",
        ingredients: "",
        storage: "",
        group: "",
        featured: false,
        hidden: false,
        archived: false,
        image: "",
      });
      setCatalog(await apiFetch("seller/catalog"));
    } catch (err: any) {
      setError(err.message || "Could not save catalog item.");
    }
  };

  const activeReportSection =
    report?.sections.find((s) => s.key === reportTab) || report?.sections[0];
  const settledRatio = report?.stats.collected
    ? Math.round((report.stats.settled / report.stats.collected) * 100)
    : 0;
  const lastPaymentKind = selectedOrder?.payments?.at(-1)?.kind;

  return (
    <section className="wrap section page" id="sellerPanel">
      <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
        <SectionHeading eyebrow="Seller console" title="Store operations" level={1} />
        <div className="pair" style={{ gap: 14 }}>
          <Link className="line" href="/delivery-team">
            Delivery team →
          </Link>
          <Link className="line" href="/account">
            Buyer account
          </Link>
        </div>
      </div>

      <div className="account-nav" role="navigation" aria-label="Seller sections">
        {ADMIN_TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={view === id ? "page" : undefined}
            onClick={() =>
              router.push(id === "orders" ? "/admin" : `/admin?view=${id}`)
            }
          >
            {label}
          </button>
        ))}
      </div>

      {info && (
        <p role="status" className="pin-ok">
          {info}
        </p>
      )}
      {error && (
        <p role="alert" className="pin-no">
          {error}
        </p>
      )}

      {view === "orders" && (
        <div>
          <div className="sales-heading">
            <h2>Orders</h2>
            <select
              aria-label="Summary period"
              value={daysFilter}
              onChange={(e) => setDaysFilter(e.target.value)}
            >
              <option value="0">All time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </div>

          {summary && (
            <div className="os-metrics">
              <button
                type="button"
                aria-pressed={statusFilter === "Received"}
                onClick={() => setStatusFilter(statusFilter === "Received" ? "" : "Received")}
              >
                <span>New</span>
                <b>{summary.received}</b>
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "active"}
                onClick={() => setStatusFilter(statusFilter === "active" ? "" : "active")}
              >
                <span>Active</span>
                <b>{summary.active}</b>
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "Delivered"}
                onClick={() => setStatusFilter(statusFilter === "Delivered" ? "" : "Delivered")}
              >
                <span>Delivered</span>
                <b>{summary.completed}</b>
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "requests"}
                onClick={() => setStatusFilter(statusFilter === "requests" ? "" : "requests")}
              >
                <span>Cancel req.</span>
                <b>{summary.requests}</b>
              </button>
            </div>
          )}

          <div className="os-controls">
            <input
              type="search"
              aria-label="Search orders"
              placeholder="Search ref, mobile, name, city or spice"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="Cancelled">Cancelled</option>
              <option value="requests">Cancellation requested</option>
            </select>
            <select
              aria-label="Sort orders"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>

          <div>
            {orders.map((o) => (
              <button
                key={o.id}
                type="button"
                className="os-row"
                data-open={o.id}
                onClick={() => {
                  setSelectedOrderId(o.id);
                  router.push(`/admin?order=${o.id}`);
                }}
              >
                <span>
                  <b>{orderRef(o.id)}</b> · {o.contact?.name || o.email}
                  {o.contact?.phone ? ` · ${o.contact.phone}` : ""} ·{" "}
                  {o.contact?.city}
                  {isPhoneAccountEmail(o.email) && (
                    <span
                      style={{
                        marginLeft: 6,
                        fontSize: 11,
                        padding: "1px 6px",
                        borderRadius: 999,
                        border: "1px solid var(--edge)",
                        color: "var(--muted)",
                      }}
                    >
                      Phone
                    </span>
                  )}
                </span>
                <span>
                  {o.price ? `${formatMoneyIN(o.price)} · ` : ""}
                  <span className={`os-status os-${o.status}`}>{o.status}</span>
                </span>
              </button>
            ))}
            <PaginationStrip
              total={orderTotal}
              offset={orderOffset}
              pageSize={50}
              onPage={(next) => void loadOrders(next)}
            />
          </div>

          {selectedOrder && (
            <div style={{ marginTop: 28 }}>
              <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
                <h2>
                  {orderRef(selectedOrder.id)} ·{" "}
                  <span className={`os-status os-${selectedOrder.status}`}>
                    {selectedOrder.status}
                  </span>
                </h2>
                {selectedOrder.price && (
                  <b>{formatMoneyIN(selectedOrder.price)}</b>
                )}
              </div>

              <form id="os-edit" onSubmit={saveOrderUpdate}>
                {(() => {
                  const digits = String(
                    selectedOrder.contact?.phone || "",
                  ).replace(/\D/g, "");
                  const waText = encodeURIComponent(
                    `Namaste ${selectedOrder.contact?.name || ""}, regarding your Maharaja Masala request ${orderRef(selectedOrder.id)}.`,
                  );
                  return (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 10,
                        marginBottom: 12,
                      }}
                    >
                      <p style={{ margin: 0, color: "var(--muted)" }}>
                        {selectedOrder.contact?.name} (
                        {formatAccountLabel(
                          selectedOrder.email,
                          selectedOrder.contact?.phone,
                        )}
                        ) · {selectedOrder.contact?.street},{" "}
                        {selectedOrder.contact?.city}{" "}
                        {selectedOrder.contact?.pin}
                      </p>
                      {digits.length === 10 && (
                        <div className="pair" style={{ gap: 8 }}>
                          <a className="line" href={`tel:+91${digits}`}>
                            Call +91 {digits}
                          </a>
                          <a
                            className="line"
                            href={`https://wa.me/91${digits}?text=${waText}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            WhatsApp
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="inline">
                  <label>
                    Order status
                    <select
                      name="status"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedOrder.cancellation === "Requested" && (
                    <label>
                      Cancellation decision
                      <select
                        name="decision"
                        value={editDecision}
                        onChange={(e) => setEditDecision(e.target.value)}
                      >
                        <option value="">Choose decision…</option>
                        <option value="Approve">Approve cancellation</option>
                        <option value="Decline">Decline cancellation</option>
                      </select>
                    </label>
                  )}
                </div>

                {editStatus === "Priced" && !editDecision && (
                  <div className="ops-box" style={{ marginBlock: 16 }}>
                    <h3>Itemized quote (whole INR)</h3>
                    {selectedOrder.lines.map((line, i) => (
                      <label key={line.id}>
                        {line.name} ({line.size}) × {line.qty} — unit price (₹)
                        <input
                          name="unit"
                          type="number"
                          min={1}
                          required
                          value={editUnits[i] || ""}
                          onChange={(e) => {
                            const next = [...editUnits];
                            next[i] = e.target.value;
                            setEditUnits(next);
                          }}
                        />
                      </label>
                    ))}
                    <div className="inline">
                      <label>
                        Freight (₹)
                        <input
                          name="freight"
                          type="number"
                          min={0}
                          value={editFreight}
                          onChange={(e) => setEditFreight(e.target.value)}
                        />
                      </label>
                      <label>
                        Tax (₹)
                        <input
                          name="tax"
                          type="number"
                          min={0}
                          value={editTax}
                          onChange={(e) => setEditTax(e.target.value)}
                        />
                      </label>
                      <label>
                        Discount (₹)
                        <input
                          name="discount"
                          type="number"
                          min={0}
                          value={editDiscount}
                          onChange={(e) => setEditDiscount(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="inline" style={{ marginTop: 10 }}>
                      <label>
                        Quote expiry
                        <input
                          name="expiry"
                          type="date"
                          required
                          value={editExpiry}
                          onChange={(e) => setEditExpiry(e.target.value)}
                        />
                      </label>
                      <label>
                        Delivery from
                        <input
                          name="from"
                          type="date"
                          required
                          value={editFrom}
                          onChange={(e) => setEditFrom(e.target.value)}
                        />
                      </label>
                      <label>
                        Delivery to
                        <input
                          name="to"
                          type="date"
                          required
                          value={editTo}
                          onChange={(e) => setEditTo(e.target.value)}
                        />
                      </label>
                    </div>
                    <label
                      className="row"
                      style={{ justifyContent: "flex-start", gap: 10, marginTop: 12 }}
                    >
                      <input
                        name="stockChecked"
                        type="checkbox"
                        checked={editStockChecked}
                        onChange={(e) => setEditStockChecked(e.target.checked)}
                      />
                      <span>Availability confirmed for this quote</span>
                    </label>
                  </div>
                )}

                <label>
                  Tracking note
                  <input
                    name="tracking"
                    maxLength={150}
                    value={editTracking}
                    onChange={(e) => setEditTracking(e.target.value)}
                  />
                </label>
                <label>
                  Internal seller note
                  <textarea
                    name="internal_note"
                    maxLength={1500}
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                  />
                </label>
                <button type="submit" className="cta" style={{ marginTop: 12 }}>
                  Save order update
                </button>
              </form>

              {["Received", "Reviewing", "Priced", "Confirmed", "Dispatched"].includes(
                selectedOrder.status,
              ) &&
                !selectedOrder.manual_shipment &&
                selectedOrder.cancellation !== "Requested" && (
                  <div className="ops-box">
                    <h3>Manage by phone call (Hybrid)</h3>
                    <p style={{ marginTop: 0, fontSize: 14, color: "var(--muted)" }}>
                      Use these controls after speaking with the customer on the
                      phone — or keep using the itemized online quote &amp;
                      partner OTP workflow above.
                    </p>

                    {["Received", "Reviewing", "Priced"].includes(
                      selectedOrder.status,
                    ) && (
                      <div style={{ display: "grid", gap: 14 }}>
                        <div className="inline">
                          <label>
                            Agreed total (₹)
                            <input
                              type="number"
                              min={1}
                              max={999999999}
                              placeholder="e.g. 650"
                              value={callPrice}
                              onChange={(e) => setCallPrice(e.target.value)}
                            />
                          </label>
                          <label>
                            Call note (reason / agreed terms)
                            <input
                              type="text"
                              maxLength={500}
                              placeholder="e.g. Confirmed rate & tomorrow morning delivery"
                              value={callNote}
                              onChange={(e) => setCallNote(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="pair" style={{ flexWrap: "wrap", gap: 10 }}>
                          <button
                            type="button"
                            className="cta"
                            disabled={callBusy}
                            onClick={() => {
                              const p = Number(callPrice);
                              if (!Number.isSafeInteger(p) || p <= 0) {
                                setError("Enter the agreed total in whole rupees.");
                                return;
                              }
                              const note = callNote.trim() || "Confirmed by phone call";
                              void runCallAction(
                                "confirmByCall",
                                { price: p, note },
                                "Order confirmed by call.",
                              );
                            }}
                          >
                            Confirm order by call
                          </button>
                        </div>

                        <div
                          style={{
                            borderTop: "1px solid var(--edge)",
                            paddingTop: 12,
                            display: "grid",
                            gap: 10,
                          }}
                        >
                          <label>
                            Unserviceable / decline reason
                            <select
                              value={callPreset}
                              onChange={(e) => setCallPreset(e.target.value)}
                            >
                              <option value="Small order not serviceable in this area">
                                Small order not serviceable in this area
                              </option>
                              <option value="Below minimum delivery volume for this PIN">
                                Below minimum delivery volume for this PIN
                              </option>
                              <option value="Customer cancelled over phone call">
                                Customer cancelled over phone call
                              </option>
                              <option value="Custom note">Custom note (uses call note above)</option>
                            </select>
                          </label>
                          <div className="pair">
                            <button
                              type="button"
                              className="line"
                              disabled={callBusy}
                              onClick={() => {
                                const reason =
                                  callPreset === "Custom note"
                                    ? callNote.trim()
                                    : callNote.trim()
                                      ? `${callPreset} — ${callNote.trim()}`
                                      : callPreset;
                                if (reason.length < 5) {
                                  setError("Enter a clear reason before declining.");
                                  return;
                                }
                                requestConfirm({
                                  title: "Mark order not serviceable / decline?",
                                  message: `Close ${orderRef(selectedOrder.id)} as Cancelled: "${reason}"`,
                                  confirmLabel: "Decline order",
                                  onConfirm: () => {
                                    void runCallAction(
                                      "declineUnserviceable",
                                      { note: reason },
                                      "Order closed as not serviceable.",
                                    );
                                  },
                                });
                              }}
                            >
                              Mark not serviceable / Decline
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedOrder.status === "Confirmed" && (
                      <div style={{ display: "grid", gap: 12 }}>
                        <div className="inline">
                          <label>
                            Driver / van note (optional)
                            <input
                              type="text"
                              maxLength={150}
                              placeholder="e.g. Silchar van #2"
                              value={callTracking}
                              onChange={(e) => setCallTracking(e.target.value)}
                            />
                          </label>
                          <label>
                            Dispatch call note
                            <input
                              type="text"
                              maxLength={500}
                              placeholder="e.g. Customer informed, leaving now"
                              value={callNote}
                              onChange={(e) => setCallNote(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="pair">
                          <button
                            type="button"
                            className="cta"
                            disabled={callBusy}
                            onClick={() =>
                              void runCallAction(
                                "dispatchByCall",
                                {
                                  tracking: callTracking.trim(),
                                  note: callNote.trim() || "Dispatched directly by seller",
                                },
                                "Order marked Dispatched.",
                              )
                            }
                          >
                            Mark Dispatched by call
                          </button>
                        </div>
                      </div>
                    )}

                    {selectedOrder.status === "Dispatched" && (
                      <div style={{ display: "grid", gap: 12 }}>
                        <label>
                          Handover &amp; cash note ({formatMoneyIN(selectedOrder.price)})
                          <input
                            type="text"
                            maxLength={500}
                            placeholder="e.g. Handed to customer, full cash received"
                            value={callNote}
                            onChange={(e) => setCallNote(e.target.value)}
                          />
                        </label>
                        <div className="pair">
                          <button
                            type="button"
                            className="cta"
                            disabled={callBusy}
                            onClick={() => {
                              const note =
                                callNote.trim() || "Full cash collected at handover";
                              requestConfirm({
                                title: "Mark Delivered & Cash Collected?",
                                message: `Confirm ${formatMoneyIN(selectedOrder.price)} collected in cash for ${orderRef(selectedOrder.id)}.`,
                                confirmLabel: "Confirm delivered",
                                onConfirm: () => {
                                  void runCallAction(
                                    "deliverByCall",
                                    { note },
                                    "Order marked Delivered and cash collected.",
                                  );
                                },
                              });
                            }}
                          >
                            Mark Delivered &amp; Cash Collected
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {["Confirmed", "Dispatched", "Delivered", "Closed"].includes(
                selectedOrder.status,
              ) && (
                <div className="ops-box">
                  <h3>Delivery assignment</h3>
                  <p className="shipment-current">
                    {selectedOrder.manual_shipment
                      ? `${selectedOrder.manual_shipment.status} · ${selectedOrder.manual_shipment.partner} · ${formatDeliveryDates(selectedOrder.manual_shipment.window)}`
                      : "Unassigned"}
                  </p>
                  {["Confirmed", "Dispatched"].includes(selectedOrder.status) && (
                    <div className="inline">
                      <label>
                        Delivery partner
                        <select
                          name="partnerAccount"
                          value={partnerId}
                          onChange={(e) => setPartnerId(e.target.value)}
                        >
                          <option value="">Choose partner…</option>
                          {partners.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.email})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Dispatch reference
                        <input
                          name="reference"
                          value={deliveryRef}
                          onChange={(e) => setDeliveryRef(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className="cta"
                        data-shipment-action="assign"
                        onClick={() => void assignDelivery()}
                      >
                        Assign partner
                      </button>
                    </div>
                  )}
                </div>
              )}

              {["Delivered", "Closed"].includes(selectedOrder.status) && (
                <div className="ops-box">
                  <h3>
                    Cash on delivery ·{" "}
                    {lastPaymentKind === "Settled"
                      ? "Settled"
                      : lastPaymentKind || "Collected"}
                  </h3>
                  {lastPaymentKind !== "Settled" && (
                    <details>
                      <summary>Reconcile partner cash</summary>
                      <p>
                        Request a 6-digit 2FA email approval code before marking{" "}
                        {formatMoneyIN(selectedOrder.price)} as settled.
                      </p>
                      <button
                        type="button"
                        className="line"
                        data-flow="code"
                        onClick={() => void requestApprovalCode()}
                      >
                        Send approval code
                      </button>
                      <div className="inline" style={{ marginTop: 10 }}>
                        <label>
                          Receipt / handover reference
                          <input
                            name="reference"
                            value={cashRef}
                            onChange={(e) => setCashRef(e.target.value)}
                          />
                        </label>
                        <label>
                          6-digit approval code
                          <input
                            name="approval"
                            inputMode="numeric"
                            maxLength={6}
                            value={approvalCode}
                            onChange={(e) => setApprovalCode(e.target.value)}
                          />
                        </label>
                        <button
                          type="button"
                          className="cta"
                          data-flow="cash"
                          onClick={settleCash}
                        >
                          Mark COD settled
                        </button>
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {view === "overview" && (
        <div className="ops-panel">
          <h2>Operations overview</h2>
          {overview ? (
            <div className="ops-stats">
              <div>
                <span>Unassigned confirmed</span>
                <strong>{overview.summary.unassigned}</strong>
              </div>
              <div>
                <span>Failed attempts</span>
                <strong>{overview.summary.failed}</strong>
              </div>
              <div>
                <span>Cancellation requests</span>
                <strong>{overview.summary.cancellations}</strong>
              </div>
              <div>
                <span>New enquiries</span>
                <strong>{overview.summary.enquiries}</strong>
              </div>
              <div>
                <span>Failed emails</span>
                <strong>{overview.summary.mail}</strong>
              </div>
            </div>
          ) : (
            <p>Loading overview…</p>
          )}
        </div>
      )}

      {view === "reports" && (
        <div className="reports">
          <div className="reports-heading">
            <h2>Business reports</h2>
            <div id="reportFiles">
              <a
                href={`/api/seller/reports?format=xlsx&from=${encodeURIComponent(reportFrom)}&to=${encodeURIComponent(reportTo)}`}
                download
              >
                Excel ↓
              </a>
              <a
                href={`/api/seller/reports?format=pdf&from=${encodeURIComponent(reportFrom)}&to=${encodeURIComponent(reportTo)}`}
                download
              >
                PDF ↓
              </a>
            </div>
          </div>

          <form
            id="reportPeriod"
            onSubmit={(e) => {
              e.preventDefault();
              void loadReport(reportFrom, reportTo);
            }}
          >
            <label>
              Orders from
              <input
                type="date"
                name="from"
                value={reportFrom}
                onChange={(e) => setReportFrom(e.target.value)}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                name="to"
                value={reportTo}
                onChange={(e) => setReportTo(e.target.value)}
              />
            </label>
            <button type="submit" className="cta">
              Apply dates
            </button>
          </form>

          {report && (
            <>
              <dl className="report-kpis">
                <div>
                  <dt>Net sales</dt>
                  <dd>{formatMoneyIN(report.stats.net)}</dd>
                </div>
                <div>
                  <dt>Orders</dt>
                  <dd>{report.stats.orders}</dd>
                </div>
                <div>
                  <dt>COD collected</dt>
                  <dd>{formatMoneyIN(report.stats.collected)}</dd>
                </div>
                <div>
                  <dt>COD outstanding</dt>
                  <dd>{formatMoneyIN(report.stats.due)}</dd>
                </div>
              </dl>

              {report.stats.collected > 0 && (
                <div className="cash-meter">
                  <span>{settledRatio}% of COD settled</span>
                  <progress value={report.stats.settled} max={report.stats.collected} />
                </div>
              )}

              <div className="report-tabs" role="navigation" aria-label="Report sections">
                {report.sections.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    aria-current={activeReportSection?.key === s.key ? "page" : undefined}
                    onClick={() => setReportTab(s.key)}
                  >
                    {s.title}
                  </button>
                ))}
              </div>

              {activeReportSection && (
                <table className="business-table" aria-label={activeReportSection.title}>
                  <thead>
                    <tr>
                      {activeReportSection.columns.map((c, i) => (
                        <th
                          key={c}
                          className={activeReportSection.money.includes(i) ? "amount" : undefined}
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeReportSection.rows.length ? (
                      activeReportSection.rows.slice(0, 20).map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td
                              key={ci}
                              data-label={activeReportSection.columns[ci]}
                              className={
                                activeReportSection.money.includes(ci) ? "amount" : undefined
                              }
                            >
                              {activeReportSection.money.includes(ci)
                                ? formatMoneyIN(cell)
                                : String(cell ?? "—")}
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={activeReportSection.columns.length}>
                          No matching records.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      )}

      {view === "catalog" && (
        <div className="ops-panel">
          <h2>Catalog ({catalog.length} SKUs)</h2>
          <div style={{ marginBottom: 24 }}>
            {catalog.map((item) => (
              <div key={item.id} className="ops-row">
                <span>
                  <b>{item.name}</b> · {item.size} · {item.category}
                  {item.hidden ? " (Hidden)" : ""}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSku(item);
                    setSkuForm({
                      name: item.name,
                      category: item.category,
                      size: item.size,
                      description: item.description,
                      ingredients: item.ingredients || "",
                      storage: item.storage || "",
                      group: item.group || "",
                      featured: Boolean(item.featured),
                      hidden: Boolean(item.hidden),
                      archived: Boolean(item.archived),
                      image: "",
                    });
                  }}
                >
                  Edit
                </button>
              </div>
            ))}
          </div>

          <form className="ops-box" onSubmit={saveSku}>
            <h3>{editingSku ? `Edit ${editingSku.name}` : "Add new SKU"}</h3>
            <div className="inline">
              <label>
                Name
                <input
                  required
                  value={skuForm.name}
                  onChange={(e) => setSkuForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label>
                Category
                <select
                  value={skuForm.category}
                  onChange={(e) => setSkuForm((f) => ({ ...f, category: e.target.value }))}
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Pack size
                <input
                  required
                  value={skuForm.size}
                  onChange={(e) => setSkuForm((f) => ({ ...f, size: e.target.value }))}
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                required
                value={skuForm.description}
                onChange={(e) => setSkuForm((f) => ({ ...f, description: e.target.value }))}
              />
            </label>
            <label>
              Upload image (JPEG, PNG, or WebP under 1 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () =>
                    setSkuForm((f) => ({ ...f, image: String(reader.result || "") }));
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            <div className="pair" style={{ gap: 18, marginTop: 10 }}>
              <label className="row" style={{ gap: 8, margin: 0 }}>
                <input
                  type="checkbox"
                  checked={skuForm.featured}
                  onChange={(e) => setSkuForm((f) => ({ ...f, featured: e.target.checked }))}
                />
                <span>Featured</span>
              </label>
              <label className="row" style={{ gap: 8, margin: 0 }}>
                <input
                  type="checkbox"
                  checked={skuForm.hidden}
                  onChange={(e) => setSkuForm((f) => ({ ...f, hidden: e.target.checked }))}
                />
                <span>Hidden</span>
              </label>
            </div>
            <div className="pair" style={{ marginTop: 14 }}>
              <button type="submit" className="cta">
                Save SKU
              </button>
              {editingSku && (
                <button
                  type="button"
                  className="line"
                  onClick={() => setEditingSku(null)}
                >
                  Cancel edit
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {view === "enquiries" && (
        <div id="sellerEnquiries">
          <h2>Enquiries</h2>
          {enquiries.length ? (
            enquiries.map((enq) => (
              <article key={enq.id} className="enquiry-card">
                <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <strong>{enq.name}</strong>
                  <span className="work-status">
                    {enq.category === "Distribution"
                      ? "Distributor partnership"
                      : enq.category}{" "}
                    · {enq.stage}
                  </span>
                </div>
                <p style={{ margin: "6px 0", color: "var(--muted)" }}>
                  {enq.city} · {enq.email} · {formatDateIN(enq.created, true)}
                </p>
                <p style={{ margin: "8px 0" }}>{enq.message}</p>
                <div className="inline">
                  <select
                    aria-label="Enquiry stage"
                    defaultValue={enq.stage}
                    onChange={async (e) => {
                      await apiFetch("seller/enquiries", {
                        id: enq.id,
                        stage: e.target.value,
                        memo: enq.memo || "",
                        followup: enq.followup || null,
                      });
                      showToast("Stage updated.");
                    }}
                  >
                    {ENQUIRY_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </article>
            ))
          ) : (
            <p>No enquiries yet.</p>
          )}
        </div>
      )}

      {view === "customers" && (
        <div>
          <h2>Customers</h2>
          <table className="business-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>City</th>
                <th className="amount">Orders</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.email}>
                  <td data-label="Name">{c.name || "—"}</td>
                  <td data-label="Email">{c.email}</td>
                  <td data-label="City">{c.city || "—"}</td>
                  <td data-label="Orders" className="amount">
                    {c.orders}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === "settings" && (
        <div className="ops-box" style={{ maxWidth: 640 }}>
          <h2>Serviceable delivery PIN codes</h2>
          {overview ? (
            <>
              <p>Separate 6-digit Indian PIN codes by comma or newline.</p>
              <textarea
                name="pins"
                value={pinsText}
                onChange={(e) => {
                  pinsDirtyRef.current = true;
                  setPinsText(e.target.value);
                }}
              />
              <button
                type="button"
                className="cta"
                data-pins="true"
                style={{ marginTop: 12 }}
                onClick={() => void savePins()}
              >
                Save PIN coverage
              </button>
            </>
          ) : (
            <p>Loading settings…</p>
          )}
        </div>
      )}

      {view === "audit" && (
        <div>
          <h2>Audit log</h2>
          <table className="business-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {auditRows.map((a, i) => (
                <tr key={i}>
                  <td data-label="Time">{formatDateIN(a.created, true)}</td>
                  <td data-label="Actor">{a.email || "system"}</td>
                  <td data-label="Action">{a.action}</td>
                  <td data-label="Target">{a.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
