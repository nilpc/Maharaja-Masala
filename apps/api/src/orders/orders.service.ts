import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Request, Response } from "express";
import { isPhoneAccountEmail, todayInIndia } from "@maharaja/shared";
import { AuthService } from "../auth/auth.service";
import { CatalogService } from "../catalog/catalog.service";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import {
  check,
  checkOrderVersion,
  cleanReason,
  cleanText,
  deliveryWindow,
  details,
  isId,
  likePattern,
  normalize,
  orderLines,
  parseOffset,
} from "../common/errors";
import { MailService } from "../common/mail.service";
import type {
  CreateGuestOrderDto,
  CreateOrderDto,
  OrderVersionDto,
  PreferencesDto,
  ProfileDto,
  RespondQuoteDto,
  SellerCallActionDto,
  SellerOrderUpdateDto,
} from "./dto/orders.dto";

const SELLER_STATUSES = [
  "Received",
  "Reviewing",
  "Priced",
  "Confirmed",
  "Dispatched",
  "Delivered",
  "Closed",
];

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly catalog: CatalogService,
    private readonly mail: MailService,
  ) {}

  private buildQuoteTerms(
    body: SellerOrderUpdateDto,
    lines: Array<{ qty: number }>,
    window: { from: string; to: string },
  ) {
    const q = body.quote as Record<string, any> | undefined;
    const amount = (x: unknown): x is number =>
      Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 1e9;
    check(
      q &&
        Array.isArray(q.units) &&
        q.units.length === lines.length &&
        q.units.every((x: unknown) => amount(x) && x > 0) &&
        [q.tax, q.freight, q.discount].every(amount),
      "Enter unit prices, tax, discount and freight in whole rupees.",
    );
    check(
      typeof q.expiry === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(q.expiry) &&
        Number.isFinite(Date.parse(q.expiry)) &&
        new Date(q.expiry).toISOString().slice(0, 10) === q.expiry &&
        q.expiry >= todayInIndia() &&
        q.expiry <= window.to,
      "Check the quote expiry date.",
    );
    const total = lines.reduce(
      (sum, l, i) => sum + l.qty * q.units[i],
      q.tax + q.freight - q.discount,
    );
    check(total > 0 && total === body.price, "Check the itemized quote total.");
    return {
      ...window,
      units: q.units,
      tax: q.tax,
      discount: q.discount,
      freight: q.freight,
      expiry: q.expiry,
      terms: "Cash on delivery. Pay the full amount in cash at handover.",
    };
  }

  getPreferences(user: ShopUserRow) {
    return user.preferences || {};
  }

  async savePreferences(user: ShopUserRow, dto: PreferencesDto) {
    const current = user.preferences || {};
    const addresses =
      dto.addresses === undefined ? current.addresses || [] : dto.addresses;
    const saved = dto.saved === undefined ? current.saved || [] : dto.saved;
    const emailUpdates =
      dto.emailUpdates === undefined ? current.emailUpdates : dto.emailUpdates;
    check(
      Array.isArray(addresses) &&
        addresses.length <= 10 &&
        Array.isArray(saved) &&
        saved.length <= 500 &&
        saved.every(
          (x) => typeof x === "string" && /^[a-z0-9-]{1,50}$/.test(x),
        ),
    );
    const p = {
      addresses: addresses.map((a) => details(a as Record<string, any>)),
      saved: [...new Set(saved)],
      emailUpdates: emailUpdates !== false,
    };
    await this.db.rows("UPDATE shop_customers SET preferences=$2 WHERE id=$1", [
      user.id,
      JSON.stringify(p),
    ]);
    return p;
  }

  notifications(user: ShopUserRow) {
    return this.db.rows(
      "SELECT m.order_id,m.event,m.created FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id WHERE o.customer=$1 ORDER BY m.created DESC LIMIT 50",
      [user.id],
    );
  }

  async saveProfile(user: ShopUserRow, dto: ProfileDto) {
    const profile = details(dto as unknown as Record<string, any>);
    await this.db.rows("UPDATE shop_customers SET profile=$1 WHERE id=$2", [
      JSON.stringify(profile),
      user.id,
    ]);
    return profile;
  }

  listBuyerOrders(
    user: ShopUserRow,
    res: Response,
    query: Record<string, any>,
  ) {
    const size = query.limit === "8" ? 8 : 50;
    return this.db.paged(
      res,
      "SELECT count(*) OVER() AS result_count,id,quotes,discussion,reschedule,payments,created,updated,lines,status,price,tracking,contact,cancellation,revision,mock_shipment,manual_workflow,quote_window,manual_shipment,(SELECT jsonb_agg(jsonb_build_object('label',u.event,'at',u.created) ORDER BY u.revision DESC) FROM shop_updates u WHERE u.order_id=shop_orders.id) AS timeline FROM shop_orders WHERE customer=$1 AND lower(id::text||lines::text||status||to_char(created,'YYYY-MM-DD')) LIKE $2 ESCAPE '\\' ORDER BY created DESC,id LIMIT " +
        size +
        " OFFSET $3",
      [user.id, likePattern(query.q, true), parseOffset(query.offset)],
      2,
      size,
    );
  }

  async createOrder(user: ShopUserRow, dto: CreateOrderDto) {
    return this.db.runTx(user.id, "/orders", "", async () => {
      const contact = details(dto as unknown as Record<string, any>);
      const lines = orderLines(dto.items, await this.catalog.list(false));
      check(
        isId(dto.requestId) && normalize(dto.email) === user.email,
        "Verify your email and try again.",
      );
      const result = await this.db.change(
        `placed AS (
          INSERT INTO shop_orders (id,customer,request_id,contact,lines,manual_workflow) VALUES ($1,$2,$3,$4,$5,true)
          ON CONFLICT(customer,request_id) DO NOTHING RETURNING id,customer,contact), changed AS (
          UPDATE shop_customers c SET profile=p.contact FROM placed p WHERE c.id=p.customer RETURNING p.id,0 AS revision, NULL::integer AS price,''::text AS tracking,'Received'::text AS event)`,
        [
          randomUUID(),
          user.id,
          dto.requestId,
          JSON.stringify(contact),
          JSON.stringify(lines),
        ],
      );
      if (result) return { id: result.id, created: true };
      const previous = await this.db.one<{ id: string }>(
        "SELECT id FROM shop_orders WHERE customer=$1 AND request_id=$2 AND contact=$3::jsonb AND lines=$4::jsonb",
        [
          user.id,
          dto.requestId,
          JSON.stringify(contact),
          JSON.stringify(lines),
        ],
      );
      check(
        previous,
        "This request changed. Refresh your history before trying again.",
        409,
      );
      return { id: previous.id, created: false };
    });
  }

  async createGuestOrder(
    req: Request,
    res: Response,
    dto: CreateGuestOrderDto,
  ) {
    const existingUser = await this.auth.who(req);
    const contact = details(dto as unknown as Record<string, any>);
    const lines = orderLines(dto.items, await this.catalog.list(false));
    check(isId(dto.requestId), "Check your request and try again.");

    if (existingUser) {
      return this.db.runTx(existingUser.id, "/orders/guest", "", async () => {
        const result = await this.db.change(
          `placed AS (
            INSERT INTO shop_orders (id,customer,request_id,contact,lines,manual_workflow) VALUES ($1,$2,$3,$4,$5,true)
            ON CONFLICT(customer,request_id) DO NOTHING RETURNING id,customer,contact), changed AS (
            UPDATE shop_customers c SET profile=p.contact,
              preferences = CASE WHEN jsonb_array_length(COALESCE(c.preferences->'addresses','[]'::jsonb)) = 0
                THEN COALESCE(c.preferences,'{}'::jsonb) || jsonb_build_object('addresses', jsonb_build_array(p.contact))
                ELSE c.preferences END
            FROM placed p WHERE c.id=p.customer RETURNING p.id,0 AS revision, NULL::integer AS price,''::text AS tracking,'Received'::text AS event)`,
          [
            randomUUID(),
            existingUser.id,
            dto.requestId,
            JSON.stringify(contact),
            JSON.stringify(lines),
          ],
        );
        if (result) return { id: result.id, created: true };
        const previous = await this.db.one<{ id: string }>(
          "SELECT id FROM shop_orders WHERE customer=$1 AND request_id=$2 AND contact=$3::jsonb AND lines=$4::jsonb",
          [
            existingUser.id,
            dto.requestId,
            JSON.stringify(contact),
            JSON.stringify(lines),
          ],
        );
        check(
          previous,
          "This request changed. Refresh your history before trying again.",
          409,
        );
        return { id: previous.id, created: false };
      });
    }

    const prevGuest = await this.db.one<{
      id: string;
      contact: Record<string, any>;
      lines: unknown;
      email: string;
    }>(
      "SELECT o.id,o.contact,o.lines,c.email FROM shop_orders o JOIN shop_customers c ON c.id=o.customer WHERE o.request_id=$1",
      [dto.requestId],
    );
    if (prevGuest && isPhoneAccountEmail(prevGuest.email)) {
      check(
        isDeepStrictEqual(prevGuest.contact, contact) &&
          isDeepStrictEqual(prevGuest.lines, lines),
        "This request changed. Refresh your history before trying again.",
        409,
      );
      return { id: prevGuest.id, created: false };
    }

    const customerId = randomUUID();
    const orderId = randomUUID();
    const guestEmail = `phone-${contact.phone}-${customerId.slice(0, 8)}@guest.maharajamasala.local`;
    const prefs = JSON.stringify({
      addresses: [contact],
      saved: [],
      emailUpdates: false,
    });
    const out = await this.db.runTx(customerId, "/orders/guest", "", async () => {
      await this.db.rows(
        "INSERT INTO shop_customers(id,email,google_sub,profile,preferences) VALUES($1,$2,NULL,$3::jsonb,$4::jsonb)",
        [customerId, guestEmail, JSON.stringify(contact), prefs],
      );
      const inserted = await this.db.change(
        "INSERT INTO shop_orders(id,customer,request_id,contact,lines,manual_workflow) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,true) RETURNING id,0 AS revision,NULL::integer AS price,''::text AS tracking,'Received'::text AS event",
        [
          orderId,
          customerId,
          dto.requestId,
          JSON.stringify(contact),
          JSON.stringify(lines),
        ],
      );
      return { id: inserted?.id || orderId, created: true, guestAccount: true };
    });
    await this.auth.issueGuestSession(req, res, customerId, 30);
    return out;
  }

  async getInvoice(
    user: ShopUserRow,
    id: string,
    query: Record<string, any>,
  ): Promise<Record<string, any>> {
    check(isId(id), "Order unavailable.", 404);
    const o = await this.db.one<Record<string, any>>(
      "SELECT id,created,contact,lines,price,status,payments,quote_window,quotes FROM shop_orders WHERE id=$1 AND (customer=$2 OR $3::boolean)",
      [id, user.id, this.auth.isSeller(user)],
    );
    check(o, "Order unavailable.", 404);
    if (query.version) {
      const n = Number(query.version);
      check(
        Number.isInteger(n) && n > 0 && o.quotes?.[n - 1] && !query.receipt,
        "Version unavailable.",
        404,
      );
      const v = o.quotes[n - 1];
      o.quote_window = v.terms;
      o.price = v.total;
      o.version = n;
      o.issued = v.at;
    }
    check(
      o.version || query.receipt || (o.price && o.status !== "Cancelled"),
      "Invoice unavailable.",
      409,
    );
    if (query.receipt) {
      o.receipt = (o.payments || []).find(
        (p: any) =>
          p.receipt === query.receipt &&
          !["Refund pending", "Refund approved", "Settled"].includes(p.kind),
      );
      check(o.receipt, "Receipt unavailable.", 404);
    }
    o.confirmation =
      !o.version &&
      query.confirm === "1" &&
      ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(o.status);
    return o;
  }

  async getHandoverCode(user: ShopUserRow, id: string) {
    check(isId(id));
    const x = await this.db.one<{ challenge: string; valid_until: string }>(
      "SELECT challenge,valid_until FROM shop_orders WHERE customer=$1 AND id=$2 AND challenge IS NOT NULL AND valid_until>now() AND tries<5 AND manual_shipment->>'status'='Out for delivery'",
      [user.id, id],
    );
    check(x, "Code unavailable. Ask dispatch for a new code.", 409);
    return {
      code: this.mail.deliveryCode(id, x.challenge),
      until: x.valid_until,
    };
  }

  cancelOrder(user: ShopUserRow, dto: OrderVersionDto) {
    return this.db.runTx(
      user.id,
      "/orders/cancel",
      String(dto.id || ""),
      async () => {
        checkOrderVersion(dto.id, dto.revision);
        const result = await this.db.change(
          `UPDATE shop_orders SET cancellation='Requested',updated=now(),revision=revision+1,
          activity=activity||jsonb_build_array(jsonb_build_object('at',now(),'status','Cancellation requested'))
          WHERE id=$1 AND customer=$2 AND revision=$3 AND cancellation='' AND status IN ('Received','Reviewing','Priced','Confirmed')
          RETURNING id,revision,price,tracking,'Cancellation requested'::text AS event`,
          [dto.id, user.id, dto.revision],
        );
        check(result, "Cancellation unavailable. Refresh your orders.", 409);
        return result;
      },
    );
  }

  acceptQuote(user: ShopUserRow, dto: OrderVersionDto) {
    return this.db.runTx(
      user.id,
      "/orders/accept",
      String(dto.id || ""),
      async () => {
        checkOrderVersion(dto.id, dto.revision);
        const result = await this.db.change(
          `UPDATE shop_orders SET status='Confirmed',revision=revision+1,updated=now(),
          activity=activity||jsonb_build_array(jsonb_build_object('status','Quote accepted','at',now()))
          WHERE id=$1 AND customer=$2 AND revision=$3 AND status='Priced' AND manual_workflow
            AND price IS NOT NULL AND cancellation<>'Requested' AND COALESCE(quote_window->>'expiry',quote_window->>'to')>=$4
          RETURNING id,revision,price,tracking,'Quote accepted'::text AS event,jsonb_build_object('window',quote_window) AS delivery_details`,
          [dto.id, user.id, dto.revision, todayInIndia()],
        );
        check(
          result,
          "This quote changed or expired. Refresh and review the latest quote.",
          409,
        );
        return result;
      },
    );
  }

  respondQuote(user: ShopUserRow, dto: RespondQuoteDto) {
    return this.db.runTx(
      user.id,
      "/orders/respond",
      String(dto.id || ""),
      async () => {
        check(
          isId(dto.id) &&
            Number.isInteger(dto.revision) &&
            ["Decline", "Revise"].includes(String(dto.decision)),
        );
        const event =
          dto.decision === "Decline" ? "Quote declined" : "Revision requested";
        const saved = await this.db.change(
          `UPDATE shop_orders SET status=$4,price=NULL,quote_window=NULL,discussion=discussion||jsonb_build_array(jsonb_build_object('by','Customer','message',concat($5::text,' ', $6::text),'at',now())),revision=revision+1,updated=now(),activity=activity||jsonb_build_array(jsonb_build_object('at',now(),'status',$5::text,'feedback',$6::text,'previous',quote_window)) WHERE id=$1 AND customer=$2 AND revision=$3 AND status='Priced' AND manual_workflow AND cancellation<>'Requested' RETURNING id,revision,price,tracking,$5::text AS event`,
          [
            dto.id,
            user.id,
            dto.revision,
            dto.decision === "Decline" ? "Cancelled" : "Reviewing",
            event,
            cleanText(dto.note || "", 500),
          ],
        );
        check(saved, "Refresh this quote.", 409);
        return saved;
      },
    );
  }

  async changes(user: ShopUserRow, scope?: string) {
    let clause = "customer=$1";
    if (scope === "admin") {
      check(this.auth.isSeller(user), "Seller access required.", 403);
      clause = "true";
    } else if (scope === "partner") {
      check(
        await this.auth.isPartner(user),
        "Delivery partner access required.",
        403,
      );
      clause = "delivery_partner=$1";
    }
    return this.db.one(
      "SELECT max(updated) AS latest,count(*) AS total FROM shop_orders WHERE " +
        clause,
      scope === "admin" ? [] : [user.id],
    );
  }

  async listSellerOrders(res: Response, query: Record<string, any>) {
    const search = likePattern(query.q, true);
    const status = String(query.status || "");
    const scope =
      "FROM shop_orders o JOIN shop_customers c ON c.id=o.customer WHERE lower(o.id::text||o.status||o.contact::text||o.lines::text||c.email) LIKE $1 ESCAPE '\\' AND ($3='' OR o.status=$3 OR ($3='requests' AND o.cancellation='Requested') OR ($3='active' AND o.status NOT IN ('Delivered','Closed','Cancelled')))";
    const items = await this.db.paged(
      res,
      "SELECT count(*) OVER() AS result_count,o.id,o.quotes,o.discussion,o.reschedule,o.payments,o.created,o.contact,o.lines,o.status,o.price,o.tracking,o.internal_note,o.revision,o.activity,o.cancellation,o.mock_shipment,o.manual_workflow,o.quote_window,o.manual_shipment,COALESCE((SELECT jsonb_agg(jsonb_build_object('event',m.event,'delivery',m.delivery,'revision',m.revision) ORDER BY m.revision DESC) FROM shop_updates m WHERE m.order_id=o.id),'[]'::jsonb) AS notices,c.email " +
        scope +
        " ORDER BY o.created " +
        (query.sort === "oldest" ? "ASC" : "DESC") +
        ",o.id LIMIT 50 OFFSET $2",
      [search, parseOffset(query.offset), status],
    );
    if (query.summary !== "1") return items;
    const days = [7, 30].includes(Number(query.days)) ? Number(query.days) : 0;
    const summary = await this.db.one(
      `WITH matched AS (
SELECT o.status,o.cancellation,o.price,o.lines,
(o.status='Delivered' OR (o.status='Closed' AND o.activity @> '[{"status":"Delivered"}]'::jsonb)) AS delivered,
($2::int=0 OR o.created>=now()-$2::int*interval '1 day') AS in_period
${scope}
), products AS (
SELECT line->>'name' AS name,sum((line->>'qty')::int) AS packs
FROM matched CROSS JOIN LATERAL jsonb_array_elements(lines) AS line
WHERE delivered AND in_period GROUP BY 1 ORDER BY packs DESC,name LIMIT 3
)
SELECT count(*) FILTER(WHERE in_period) AS period_total,
count(*) FILTER(WHERE in_period AND delivered) AS delivered,
coalesce(sum(price) FILTER(WHERE in_period AND delivered),0) AS revenue,
coalesce(sum(price) FILTER(WHERE in_period AND status IN ('Priced','Confirmed','Dispatched')),0) AS outstanding,
count(*) FILTER(WHERE in_period AND status='Cancelled') AS cancelled,
count(*) FILTER(WHERE status='Received') AS received,
count(*) FILTER(WHERE status NOT IN ('Delivered','Closed','Cancelled')) AS active,
count(*) FILTER(WHERE status='Delivered') AS completed,
count(*) FILTER(WHERE cancellation='Requested') AS requests,
(SELECT json_agg(json_build_array(name,packs) ORDER BY packs DESC,name) FROM products) AS top FROM matched`,
      [search, days, status],
    );
    return { items, summary };
  }

  updateSellerOrder(actor: ShopUserRow, dto: SellerOrderUpdateDto) {
    return this.db.runTx(
      actor.id,
      "/seller/orders",
      String(dto.id || ""),
      async () => {
        const { id, status, price, tracking, internal_note, revision } = dto;
        check(
          Number.isSafeInteger(revision) &&
            (revision as number) >= 0 &&
            (revision as number) < 2147483647 &&
            typeof tracking === "string" &&
            tracking.length <= 150 &&
            typeof internal_note === "string" &&
            internal_note.length <= 1500,
          "Check the tracking details and note.",
        );
        check(
          isId(id) &&
            SELLER_STATUSES.includes(String(status)) &&
            (price === null ||
              (Number.isInteger(price) &&
                (price as number) > 0 &&
                (price as number) < 1000000000)) &&
            (status !== "Priced" || price !== null),
          "Check price and status.",
        );
        const before = await this.db.one<Record<string, any>>(
          "SELECT lines,status,price,tracking,cancellation,mock_shipment,manual_workflow,quote_window FROM shop_orders WHERE id=$1 AND revision=$2",
          [id, revision],
        );
        check(
          before && before.status !== "Cancelled",
          "Order changed. Reopen the latest version.",
          409,
        );
        check(
          !before.mock_shipment ||
            ((status === before.status ||
              (before.status === "Delivered" && status === "Closed")) &&
              tracking.trim() === before.tracking),
          "Use the shipment controls to update simulated delivery.",
        );
        const decision = String(dto.decision || "");
        const pending = before.cancellation === "Requested";
        check(
          pending
            ? ["Approve", "Decline"].includes(decision) &&
                status === before.status
            : !decision,
          "Review the cancellation request first.",
        );
        const finalStatus = decision === "Approve" ? "Cancelled" : status;
        const cancellation =
          decision === "Approve"
            ? "Approved"
            : decision === "Decline"
              ? "Declined"
              : before.cancellation;
        let window = before.quote_window;
        if (before.manual_workflow) {
          const allowed: Record<string, string[]> = {
            Received: ["Received", "Reviewing", "Priced"],
            Reviewing: ["Reviewing", "Priced"],
            Priced: ["Priced"],
            Confirmed: ["Confirmed"],
            Dispatched: ["Dispatched"],
            Delivered: ["Delivered", "Closed"],
            Closed: ["Closed"],
          };
          check(
            allowed[before.status]?.includes(String(status)) &&
              tracking.trim() === before.tracking,
            "Use customer acceptance and the delivery controls to advance this order.",
          );
          if (status === "Priced" && !pending) {
            const q = dto.quote as Record<string, any> | undefined;
            const sameQuote =
              before.status === "Priced" &&
              before.quote_window &&
              price === before.price &&
              dto.from === before.quote_window.from &&
              dto.to === before.quote_window.to &&
              q?.expiry === before.quote_window.expiry &&
              q?.freight === before.quote_window.freight &&
              q?.tax === before.quote_window.tax &&
              q?.discount === before.quote_window.discount &&
              isDeepStrictEqual(q?.units, before.quote_window.units);
            if (!sameQuote) {
              window = this.buildQuoteTerms(
                dto,
                before.lines,
                deliveryWindow({ from: dto.from, to: dto.to }),
              );
              check(
                dto.stockChecked === true,
                "Confirm availability before sending the quote.",
              );
            }
          }
          if (
            ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(
              before.status,
            )
          ) {
            check(
              price === before.price,
              "An accepted quote cannot be repriced.",
            );
          }
        }
        if (
          before.manual_workflow &&
          (pending || ["Received", "Reviewing"].includes(String(status)))
        ) {
          check(
            price === before.price,
            "Use a priced quote to change the total.",
          );
        }
        const windowChanged =
          !isDeepStrictEqual(window, before.quote_window) ||
          window?.from !== before.quote_window?.from ||
          window?.to !== before.quote_window?.to;
        const event =
          decision === "Decline"
            ? "Cancellation declined"
            : finalStatus !== before.status
              ? finalStatus
              : windowChanged ||
                  before.price !== price ||
                  before.tracking !== tracking.trim()
                ? status === "Priced"
                  ? "Quote revised"
                  : "Order updated"
                : null;
        const result = await this.db.change(
          `UPDATE shop_orders SET price=$1,status=$2,updated=now(),tracking=$4,internal_note=$5,
 cancellation=$7, quotes=CASE WHEN $2='Priced' AND quote_window IS DISTINCT FROM $9::jsonb THEN quotes||jsonb_build_array(jsonb_build_object('terms',$9::jsonb,'total',$1::integer,'at',now())) ELSE quotes END,reminded=CASE WHEN quote_window IS DISTINCT FROM $9::jsonb THEN false ELSE reminded END,quote_window=$9::jsonb, revision=revision+1, activity=activity || jsonb_build_array(jsonb_build_object(
 'at',now(),'status',COALESCE($8::text,$2::text),'price',$1::integer,'tracking',$4::text,'note_changed',internal_note<>$5))
 WHERE id=$3 AND revision=$6 RETURNING id,revision,price,tracking,$8::text AS event,CASE WHEN quote_window IS NOT NULL THEN jsonb_build_object('window',quote_window) END AS delivery_details`,
          [
            price,
            finalStatus,
            id,
            tracking.trim(),
            internal_note.trim(),
            revision,
            cancellation,
            event,
            window ? JSON.stringify(window) : null,
          ],
        );
        check(
          result,
          "Order changed. Refresh the list and review the latest version.",
          409,
        );
        return result;
      },
    );
  }

  async sellerCallAction(user: ShopUserRow, dto: SellerCallActionDto) {
    checkOrderVersion(dto.id, dto.revision);
    const action = String(dto.action || "");
    check(
      [
        "declineUnserviceable",
        "confirmByCall",
        "dispatchByCall",
        "deliverByCall",
      ].includes(action),
      "Invalid phone action.",
    );
    return this.db.runTx(
      user.id,
      `/seller/call-action ${action}`,
      "",
      async () => {
        const before = await this.db.one<Record<string, any>>(
          "SELECT id,revision,status,price,quote_window,tracking,discussion,payments,activity,cancellation,manual_shipment FROM shop_orders WHERE id=$1 AND revision=$2",
          [dto.id, dto.revision],
        );
        check(
          before &&
            before.status !== "Cancelled" &&
            before.cancellation !== "Requested",
          "Order changed or has a pending cancellation. Refresh first.",
          409,
        );
        const nowIso = new Date().toISOString();
        let nextStatus = before.status as string;
        let nextPrice = before.price as number | null;
        let nextWindow = before.quote_window;
        let nextTracking = before.tracking as string;
        let nextDiscussion = Array.isArray(before.discussion)
          ? before.discussion
          : [];
        let nextPayments = Array.isArray(before.payments)
          ? before.payments
          : [];
        let nextAct = Array.isArray(before.activity) ? before.activity : [];
        let event = "";

        if (action === "declineUnserviceable") {
          check(
            ["Received", "Reviewing", "Priced"].includes(before.status),
            "Only pending requests can be marked not serviceable.",
            409,
          );
          const note = cleanReason(dto.note, 5);
          nextStatus = "Cancelled";
          nextPrice = null;
          nextWindow = null;
          nextDiscussion = [
            ...nextDiscussion,
            { by: "Seller", message: `Order closed after call: ${note}`, at: nowIso },
          ];
          nextAct = [
            ...nextAct,
            { at: nowIso, status: "Declined (Not serviceable)", note },
          ];
          event = "Order declined";
        } else if (action === "confirmByCall") {
          check(
            ["Received", "Reviewing", "Priced"].includes(before.status),
            "This order cannot be confirmed by call from its current status.",
            409,
          );
          const price = Number(dto.price);
          check(
            Number.isSafeInteger(price) && price > 0 && price < 1_000_000_000,
            "Enter the agreed total in whole rupees.",
          );
          const note = cleanReason(dto.note, 3);
          nextStatus = "Confirmed";
          nextPrice = price;
          nextDiscussion = [
            ...nextDiscussion,
            {
              by: "Seller",
              message: `Confirmed by phone call (₹${price.toLocaleString("en-IN")}): ${note}`,
              at: nowIso,
            },
          ];
          nextAct = [
            ...nextAct,
            { at: nowIso, status: "Confirmed by call", price, note },
          ];
          event = "Confirmed by call";
        } else if (action === "dispatchByCall") {
          check(
            before.status === "Confirmed" && !before.manual_shipment,
            "Use the delivery partner panel for assigned shipments.",
            409,
          );
          const tracking = cleanText(dto.tracking ?? "", 150);
          const note = cleanReason(dto.note, 3);
          nextStatus = "Dispatched";
          nextTracking = tracking;
          nextAct = [
            ...nextAct,
            { at: nowIso, status: "Dispatched (phone-managed)", tracking, note },
          ];
          event = "Dispatched";
        } else if (action === "deliverByCall") {
          check(
            before.status === "Dispatched" &&
              !before.manual_shipment &&
              before.price !== null &&
              before.price > 0 &&
              nextPayments.length === 0,
            "Only phone-managed dispatched orders without cash entries can be completed here.",
            409,
          );
          const note = cleanReason(dto.note, 3);
          nextPayments = [
            ...nextPayments,
            {
              amount: before.price,
              kind: "Collected",
              method: "COD",
              at: nowIso,
              receipt: randomUUID(),
              reference: `Phone-managed handover: ${note}`,
            },
          ];
          nextStatus = "Delivered";
          nextAct = [
            ...nextAct,
            {
              at: nowIso,
              status: "Delivered (phone-managed)",
              price: before.price,
              note,
            },
          ];
          event = "Delivered";
        }

        const result = await this.db.change(
          `UPDATE shop_orders SET status=$3,price=$4,quote_window=$5::jsonb,tracking=$6,
           discussion=$7::jsonb,payments=$8::jsonb,activity=$9::jsonb,revision=revision+1,updated=now()
           WHERE id=$1 AND revision=$2
           RETURNING id,revision,status,price,tracking,$10::text AS event,CASE WHEN quote_window IS NOT NULL THEN jsonb_build_object('window',quote_window) END AS delivery_details`,
          [
            dto.id,
            dto.revision,
            nextStatus,
            nextPrice,
            nextWindow ? JSON.stringify(nextWindow) : null,
            nextTracking,
            JSON.stringify(nextDiscussion),
            JSON.stringify(nextPayments),
            JSON.stringify(nextAct),
            event,
          ],
        );
        check(result, "Order changed. Refresh and retry.", 409);
        return {
          id: result.id,
          revision: result.revision,
          status: nextStatus,
          price: nextPrice,
          event: result.event,
        };
      },
    );
  }

  async retryNotification(dto: OrderVersionDto) {
    checkOrderVersion(dto.id, dto.revision);
    const deliveryStatus = await this.mail.dispatch(
      dto.id as string,
      dto.revision as number,
    );
    check(deliveryStatus, "Notification already sent or unavailable.", 409);
    return { delivery: deliveryStatus };
  }

  sellerNotifications() {
    return this.db.rows(
      "SELECT order_id,event,created FROM shop_updates UNION ALL SELECT id AS order_id,source||' enquiry' AS event,created FROM shop_enquiries ORDER BY created DESC LIMIT 50",
    );
  }

  runCron() {
    return this.mail.runWorkerTick();
  }
}
