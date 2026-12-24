import type { ReportResponse } from "@maharaja/shared";
import { hydrateOrderRow, isIsoBetweenIstDates, parseJson, toIstDate, toIstMonth } from "../db";
import { check } from "../http";
import { buildReportXlsx, renderReportPdf } from "../pdf-xlsx";
import type { ReqCtx } from "../types";
import { requireSeller } from "./auth";

const SECTIONS: ReadonlyArray<[string, string, string[], number[], string]> = [
  [
    "monthly",
    "Monthly sales",
    ["Month", "Orders", "Delivered", "Gross", "Refunds", "Net sales", "COD due"],
    [3, 4, 5, 6],
    "Grouped by order month. Net sales equal delivered value less completed COD refunds.",
  ],
  [
    "statuses",
    "Order status",
    ["Status", "Orders", "Gross", "Collected", "Refunds"],
    [2, 3, 4],
    "Current order status. Gross includes delivered orders subsequently closed.",
  ],
  [
    "products",
    "Product demand",
    ["Product", "Pack size", "Requests", "Packs requested", "Packs delivered"],
    [],
    "Requested packs include cancelled and unconfirmed requests. Delivered packs count fulfilled orders only.",
  ],
  [
    "customers",
    "Customers",
    ["Customer", "Email", "Orders", "Delivered", "Gross", "Refunds", "Last order"],
    [4, 5],
    "Customers ranked by delivered value. Repeat orders are grouped by customer account.",
  ],
  [
    "partners",
    "Delivery partners",
    ["Partner", "Jobs", "Delivered", "Failed attempts", "Returned", "Settled", "COD due"],
    [5, 6],
    "Grouped by the current partner. Failed attempts include earlier attempts on reassigned jobs.",
  ],
  [
    "outstanding",
    "Outstanding COD",
    ["Order", "Partner", "Customer", "Collected on", "COD due"],
    [4],
    "Cash collected at delivery and still awaiting settlement with the seller.",
  ],
];

function validateDate(value: string | null): string | null {
  if (!value) return null;
  check(
    /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    "Choose a valid report date.",
  );
  return value;
}

export async function handleReportsRoute(
  ctx: ReqCtx,
): Promise<Response | null> {
  if (ctx.req.method !== "GET" || ctx.url.pathname !== "/api/seller/reports") {
    return null;
  }
  await requireSeller(ctx);

  const format = ctx.url.searchParams.get("format") || "json";
  check(["json", "xlsx", "pdf"].includes(format), "Choose Excel or PDF.");
  const from = validateDate(ctx.url.searchParams.get("from"));
  const to = validateDate(ctx.url.searchParams.get("to"));
  check(!from || !to || from <= to, "Start date must be on or before the end date.");

  const [orderRes, custRes, partRes] = await Promise.all([
    ctx.env.DB.prepare("SELECT * FROM shop_orders").all<Record<string, any>>(),
    ctx.env.DB.prepare("SELECT id, email, profile FROM shop_customers").all<Record<string, any>>(),
    ctx.env.DB.prepare("SELECT customer_id, name FROM shop_delivery_partners").all<Record<string, any>>(),
  ]);

  const customers = new Map(
    (custRes.results || []).map((c) => [
      String(c.id),
      { email: String(c.email), profile: parseJson<Record<string, any>>(c.profile, {}) },
    ]),
  );
  const partners = new Map(
    (partRes.results || []).map((p) => [String(p.customer_id), String(p.name)]),
  );

  const orders = (orderRes.results || [])
    .map((r) => hydrateOrderRow(r)!)
    .filter((o) => isIsoBetweenIstDates(o.created, from, to));

  let totalDelivered = 0;
  let totalGross = 0;
  let totalRefunds = 0;
  let totalCollected = 0;
  let totalSettled = 0;
  const buyerSet = new Set<string>();

  const monthlyMap = new Map<string, [number, number, number, number, number, number]>();
  const statusMap = new Map<string, [number, number, number, number]>();
  const demandMap = new Map<string, { product: string; pack: string; reqs: Set<string>; packs: number; shipped: number }>();
  const custMap = new Map<string, { name: string; email: string; reqs: number; deliv: number; gross: number; refunds: number; latest: string }>();
  const partMap = new Map<string, { id: string; name: string; jobs: number; deliv: number; attempts: number; returns: number; settled: number; due: number }>();
  const outstanding: Array<{ sortAt: string; id: string; row: [string, string, string, string, number] }> = [];

  for (const o of orders) {
    buyerSet.add(o.customer);
    const delivered =
      o.status === "Delivered" ||
      (o.status === "Closed" && o.activity.some((a) => a.status === "Delivered"));
    const gross = delivered ? Number(o.price || 0) : 0;

    let collected = 0;
    let settled = 0;
    let refunded = 0;
    let paidAt = "";
    for (const pay of o.payments) {
      if (pay.method !== "COD") continue;
      if (pay.kind === "Collected") {
        collected += Number(pay.amount || 0);
        if (pay.at && pay.at > paidAt) paidAt = String(pay.at);
      } else if (pay.kind === "Settled") {
        settled += Number(pay.amount || 0);
      } else if (pay.kind === "Refunded") {
        refunded += Number(pay.amount || 0);
      }
    }
    const due = collected - settled;
    const month = toIstMonth(o.created);
    const istDate = toIstDate(o.created);

    if (delivered) totalDelivered += 1;
    totalGross += gross;
    totalRefunds += refunded;
    totalCollected += collected;
    totalSettled += settled;

    const mRow = monthlyMap.get(month) || [0, 0, 0, 0, 0, 0];
    mRow[0] += 1;
    if (delivered) mRow[1] += 1;
    mRow[2] += gross;
    mRow[3] += refunded;
    mRow[4] += gross - refunded;
    mRow[5] += due;
    monthlyMap.set(month, mRow);

    const sRow = statusMap.get(o.status) || [0, 0, 0, 0];
    sRow[0] += 1;
    sRow[1] += gross;
    sRow[2] += collected;
    sRow[3] += refunded;
    statusMap.set(o.status, sRow);

    for (const ln of o.lines) {
      const k = `${ln.name}\0${ln.size}`;
      const d = demandMap.get(k) || {
        product: ln.name,
        pack: ln.size,
        reqs: new Set<string>(),
        packs: 0,
        shipped: 0,
      };
      d.reqs.add(o.id);
      d.packs += Number(ln.qty || 0);
      if (delivered) d.shipped += Number(ln.qty || 0);
      demandMap.set(k, d);
    }

    const cust = customers.get(o.customer);
    const cEntry = custMap.get(o.customer) || {
      name: String(cust?.profile?.name || o.contact?.name || ""),
      email: cust?.email || "",
      reqs: 0,
      deliv: 0,
      gross: 0,
      refunds: 0,
      latest: "",
    };
    cEntry.reqs += 1;
    if (delivered) cEntry.deliv += 1;
    cEntry.gross += gross;
    cEntry.refunds += refunded;
    if (istDate > cEntry.latest) cEntry.latest = istDate;
    custMap.set(o.customer, cEntry);

    if (o.delivery_partner && partners.has(o.delivery_partner)) {
      const pEntry = partMap.get(o.delivery_partner) || {
        id: o.delivery_partner,
        name: partners.get(o.delivery_partner)!,
        jobs: 0,
        deliv: 0,
        attempts: 0,
        returns: 0,
        settled: 0,
        due: 0,
      };
      pEntry.jobs += 1;
      if (delivered) pEntry.deliv += 1;
      const evs = Array.isArray(o.manual_shipment?.events) ? o.manual_shipment!.events : [];
      pEntry.attempts += evs.filter((e: any) => e.status === "Delivery attempt failed").length;
      if (o.manual_shipment?.status === "Returned") pEntry.returns += 1;
      pEntry.settled += settled;
      pEntry.due += due;
      partMap.set(o.delivery_partner, pEntry);
    }

    if (due > 0) {
      outstanding.push({
        sortAt: paidAt,
        id: o.id,
        row: [
          `MM-${o.id.slice(0, 8).toUpperCase()}`,
          String(o.manual_shipment?.partner || ""),
          String(o.contact?.name || ""),
          paidAt ? toIstDate(paidAt) : "",
          due,
        ],
      });
    }
  }

  const sectionRows: Record<string, Array<Array<string | number>>> = {
    monthly: [...monthlyMap.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, vals]) => [m, ...vals]),
    statuses: [...statusMap.entries()]
      .sort((a, b) => b[1][0] - a[1][0] || a[0].localeCompare(b[0]))
      .map(([st, vals]) => [st, ...vals]),
    products: [...demandMap.values()]
      .sort(
        (a, b) =>
          b.packs - a.packs ||
          a.product.localeCompare(b.product) ||
          a.pack.localeCompare(b.pack),
      )
      .map((d) => [d.product, d.pack, d.reqs.size, d.packs, d.shipped]),
    customers: [...custMap.values()]
      .sort(
        (a, b) =>
          b.gross - a.gross || b.reqs - a.reqs || a.email.localeCompare(b.email),
      )
      .map((c) => [c.name, c.email, c.reqs, c.deliv, c.gross, c.refunds, c.latest]),
    partners: [...partMap.values()]
      .sort(
        (a, b) =>
          b.due - a.due || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      )
      .map((p) => [p.name, p.jobs, p.deliv, p.attempts, p.returns, p.settled, p.due]),
    outstanding: outstanding
      .sort((a, b) => a.sortAt.localeCompare(b.sortAt) || a.id.localeCompare(b.id))
      .map((x) => x.row),
  };

  const scope = `Order dates (IST)   ${from || "First order"}  to  ${to || "Latest order"}`;
  const report: ReportResponse = {
    from,
    to,
    scope,
    stats: {
      orders: orders.length,
      delivered: totalDelivered,
      buyers: buyerSet.size,
      gross: totalGross,
      refunds: totalRefunds,
      collected: totalCollected,
      settled: totalSettled,
      due: totalCollected - totalSettled,
      net: totalGross - totalRefunds,
    },
    sections: SECTIONS.map(([key, title, columns, money, note]) => ({
      key,
      title,
      columns,
      money,
      note,
      rows: sectionRows[key] || [],
    })),
  };

  if (format === "json") {
    return new Response(JSON.stringify(report), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (format === "pdf") {
    const { filename, bytes } = renderReportPdf(report);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const { filename, bytes } = buildReportXlsx(report);
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
