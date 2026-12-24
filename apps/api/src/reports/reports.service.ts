import { Injectable } from "@nestjs/common";
import type { ReportResponse } from "@maharaja/shared";
import { DatabaseService } from "../common/database.service";
import { check } from "../common/errors";

const REPORT_SQL = `WITH base AS (
 SELECT o.id,o.customer,o.delivery_partner,o.created,o.status,o.price,o.lines,o.contact->>'name' AS buyer,
 o.manual_shipment->>'status' AS stage, o.manual_shipment->>'partner' AS carrier,
 o.status='Delivered' OR (o.status='Closed' AND o.activity @> '[{"status":"Delivered"}]') AS delivered,
 to_char(o.created AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month,
 (SELECT count(*) FROM jsonb_array_elements(o.manual_shipment->'events') e WHERE e->>'status'='Delivery attempt failed') AS attempts,
 cash.*
 FROM shop_orders o
 CROSS JOIN LATERAL (
 SELECT coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Collected'),0) AS collected,
 coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Settled'),0) AS settled,
 coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Refunded'),0) AS refunded,
 max(p->>'at') FILTER(WHERE p->>'kind'='Collected') AS paid_at
 FROM jsonb_array_elements(o.payments) p WHERE p->>'method'='COD'
 ) cash
 WHERE ($1::date IS NULL OR o.created>=($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
 AND ($2::date IS NULL OR o.created<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
), orders AS (
 SELECT *,CASE WHEN delivered THEN coalesce(price,0) ELSE 0 END AS gross, collected-settled AS due FROM base
), demand AS (
 SELECT l->>'name' AS product,l->>'size' AS pack,count(distinct o.id) AS requests,
 sum((l->>'qty')::bigint) AS packs,coalesce(sum((l->>'qty')::bigint) FILTER(WHERE o.delivered),0) AS shipped
 FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.lines) l
 GROUP BY 1,2
), buyers AS (
 SELECT c.email,coalesce(nullif(c.profile->>'name',''),max(o.buyer)) AS name,count(*) AS requests,count(*) FILTER(WHERE delivered) AS deliveries,
 sum(gross) AS gross,sum(refunded) AS refunds,to_char(max(o.created) AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS latest
 FROM orders o JOIN shop_customers c ON c.id=o.customer GROUP BY c.id,c.email,c.profile
), partners AS (
 SELECT p.customer_id,p.name,count(*) AS jobs,count(*) FILTER(WHERE delivered) AS deliveries,
 sum(attempts) AS attempts,count(*) FILTER(WHERE stage='Returned') AS returns,sum(settled) AS settled,sum(due) AS due
 FROM orders o JOIN shop_delivery_partners p ON o.delivery_partner=p.customer_id GROUP BY p.customer_id,p.name
), months AS (
 SELECT month,count(*) AS requests,count(*) FILTER(WHERE delivered) AS deliveries,sum(gross) AS gross,sum(refunded) AS refunds,
 sum(gross-refunded) AS net,sum(due) AS due FROM orders GROUP BY month
), states AS (
 SELECT status,count(*) AS requests,sum(gross) AS gross,sum(collected) AS collected,sum(refunded) AS refunds FROM orders GROUP BY status
)
SELECT count(*) AS orders,count(*) FILTER(WHERE delivered) AS delivered,count(distinct customer) AS buyers,
 coalesce(sum(gross),0) AS gross,coalesce(sum(refunded),0) AS refunds,coalesce(sum(collected),0) AS collected,coalesce(sum(settled),0) AS settled,
 (SELECT json_agg(json_build_array(month,requests,deliveries,gross,refunds,net,due) ORDER BY month DESC) FROM months) AS monthly,
 (SELECT json_agg(json_build_array(status,requests,gross,collected,refunds) ORDER BY requests DESC,status) FROM states) AS statuses,
 (SELECT json_agg(json_build_array(product,pack,requests,packs,shipped) ORDER BY packs DESC,product,pack) FROM demand) AS products,
 (SELECT json_agg(json_build_array(name,email,requests,deliveries,gross,refunds,latest) ORDER BY gross DESC,requests DESC,email) FROM buyers) AS customers,
 (SELECT json_agg(json_build_array(name,jobs,deliveries,attempts,returns,settled,due) ORDER BY due DESC,name,customer_id) FROM partners) AS partners,
 json_agg(json_build_array('MM-'||upper(left(id::text,8)),carrier,buyer,to_char(paid_at::timestamptz AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD'),due) ORDER BY paid_at,id) FILTER(WHERE due>0) AS outstanding
 FROM orders`;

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

function validateDate(value: unknown): string | null {
  if (value === undefined || value === "") return null;
  check(
    typeof value === "string" &&
      /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    "Choose a valid report date.",
  );
  return value;
}

@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async buildReport(query: Record<string, any>): Promise<ReportResponse> {
    const from = validateDate(query.from);
    const to = validateDate(query.to);
    check(
      !from || !to || from <= to,
      "Start date must be on or before the end date.",
    );
    const row = (await this.db.one<Record<string, any>>(REPORT_SQL, [from, to]))!;
    const collected = Number(row.collected);
    const settled = Number(row.settled);
    const gross = Number(row.gross);
    const refunds = Number(row.refunds);
    const scope =
      "Order dates (IST)   " +
      (from || "First order") +
      "  to  " +
      (to || "Latest order");
    return {
      from,
      to,
      scope,
      stats: {
        orders: Number(row.orders),
        delivered: Number(row.delivered),
        buyers: Number(row.buyers),
        gross,
        refunds,
        collected,
        settled,
        due: collected - settled,
        net: gross - refunds,
      },
      sections: SECTIONS.map(([key, title, columns, money, note]) => ({
        key,
        title,
        columns,
        money,
        note,
        rows: row[key] || [],
      })),
    };
  }
}
