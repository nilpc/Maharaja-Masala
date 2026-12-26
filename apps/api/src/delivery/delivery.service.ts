import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import {
  DISPATCH_PHONE_RE,
  FAIL_REASONS,
  todayInIndia,
} from "@maharaja/shared";
import { CodService } from "../cod/cod.service";
import { AppConfigService } from "../common/config.service";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import {
  AppException,
  check,
  checkOrderVersion,
  cleanReason,
  cleanText,
  deliveryWindow,
  emailOf,
  isId,
  parseOffset,
  safeEqual,
} from "../common/errors";
import { MailService } from "../common/mail.service";
import type { SavePartnerDto, UpdateDeliveryDto } from "./dto/delivery.dto";

@Injectable()
export class DeliveryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly cod: CodService,
    private readonly mail: MailService,
  ) {}

  partnerNotifications(user: ShopUserRow) {
    return this.db.rows(
      "SELECT id AS order_id,updated AS created,manual_shipment->>'status' AS event FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL ORDER BY updated DESC LIMIT 50",
      [user.id],
    );
  }

  partnerDeliveries(
    user: ShopUserRow,
    res: Response,
    query: Record<string, any>,
  ) {
    const size = query.limit === "8" ? 8 : 50;
    return this.db.paged(
      res,
      `SELECT count(*) OVER() AS result_count,id,revision,status,manual_shipment,reschedule,price AS cod_amount,payments->-1->>'kind' AS cash_status,
        CASE WHEN status IN ('Confirmed','Dispatched') AND manual_shipment->>'status' NOT IN ('Rejected','Assigned','Returning') THEN contact - 'phone' END AS contact
      FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL
        AND status IN ('Confirmed','Dispatched','Delivered','Closed')
      AND ($3='' OR manual_shipment->>'status'=$3)
      AND ($4='' OR coalesce(manual_shipment->>'priority','Standard')=$4)
      AND ($5='' OR ($5>=manual_shipment->'window'->>'from' AND $5<=manual_shipment->'window'->>'to'))
      ORDER BY CASE WHEN status IN ('Confirmed','Dispatched') THEN 0 ELSE 1 END,CASE WHEN manual_shipment->>'priority'='Urgent' THEN 0 ELSE 1 END,manual_shipment->'window'->>'from',updated DESC,id LIMIT ${size} OFFSET $2`,
      [
        user.id,
        parseOffset(query.offset),
        String(query.status || ""),
        String(query.priority || ""),
        String(query.date || ""),
      ],
      1,
      size,
    );
  }

  getAvailability(user: ShopUserRow) {
    return this.db.one(
      "SELECT available FROM shop_delivery_partners WHERE customer_id=$1",
      [user.id],
    );
  }

  setAvailability(user: ShopUserRow, available: boolean) {
    return this.db.runTx(user.id, "/partner/availability", user.id, async () => {
      check(typeof available === "boolean");
      return this.db.one(
        "UPDATE shop_delivery_partners SET available=$2 WHERE customer_id=$1 AND active RETURNING customer_id AS id,available",
        [user.id, available],
      );
    });
  }

  listPartners() {
    return this.db.rows(
      "SELECT p.customer_id AS id,p.name,p.business_phone,c.email,p.active,p.available FROM shop_delivery_partners p JOIN shop_customers c ON c.id=p.customer_id ORDER BY p.name,c.email",
    );
  }

  savePartner(actor: ShopUserRow, dto: SavePartnerDto) {
    return this.db.runTx(actor.id, "/seller/delivery-partners", "", async () => {
      const email = emailOf(dto.email);
      check(
        typeof dto.name === "string" &&
          dto.name.trim().length >= 2 &&
          dto.name.length <= 80 &&
          typeof dto.businessPhone === "string" &&
          DISPATCH_PHONE_RE.test(dto.businessPhone),
        "Enter a name and an approved business dispatch number.",
      );
      const entry = await this.db.one<{ id: string }>(
        `INSERT INTO shop_delivery_partners(customer_id,name,business_phone)
        SELECT id,$2,$3 FROM shop_customers WHERE email=$1 AND google_sub IS NOT NULL
          AND google_sub IS DISTINCT FROM $4
        ON CONFLICT(customer_id) DO UPDATE SET name=EXCLUDED.name,business_phone=EXCLUDED.business_phone,active=true
        RETURNING customer_id AS id`,
        [
          email,
          dto.name.trim(),
          dto.businessPhone,
          this.config.sellerGoogleSub || null,
        ],
      );
      check(
        entry,
        "Use a verified Google account that has signed in to the store.",
        409,
      );
      return entry;
    });
  }

  disablePartner(actor: ShopUserRow, id: string) {
    return this.db.runTx(
      actor.id,
      "/seller/delivery-partners/disable",
      id,
      async () => {
        check(isId(id), "Invalid delivery partner.");
        const entry = await this.db.one<{ id: string }>(
          "UPDATE shop_delivery_partners SET active=false WHERE customer_id=$1 RETURNING customer_id AS id",
          [id],
        );
        check(entry, "Delivery partner unavailable.", 404);
        return entry;
      },
    );
  }

  performance() {
    return this.db.rows(
      `SELECT p.name,p.customer_id,count(o.id) jobs,count(*) FILTER(WHERE o.manual_shipment->>'status'='Delivered') delivered,count(*) FILTER(WHERE o.manual_shipment->>'status'='Returned') returned,count(*) FILTER(WHERE o.manual_shipment->>'status'='Rejected') rejected,COALESCE(sum(o.price) FILTER(WHERE o.payments->-1->>'kind'='Collected'),0) outstanding,COALESCE(sum(o.price) FILTER(WHERE o.payments @> '[{"kind":"Settled"}]'),0) settled FROM shop_delivery_partners p LEFT JOIN shop_orders o ON o.delivery_partner=p.customer_id GROUP BY p.name,p.customer_id ORDER BY p.name`,
    );
  }

  private async verifyProof(
    dto: UpdateDeliveryDto,
    order: any,
    partnerId: string | null,
  ): Promise<string> {
    if (order.manual_shipment.window.from > todayInIndia()) {
      check(
        cleanText(dto.early || "", 160).length >= 5,
        "Explain the early handover.",
      );
    }
    check(partnerId, "Partner verification required.", 403);
    const x = await this.db.one<{ challenge: string }>(
      "UPDATE shop_orders SET tries=tries+1 WHERE id=$1 AND revision=$2 AND tries<5 AND valid_until>now() AND challenge IS NOT NULL RETURNING challenge",
      [dto.id, dto.revision],
    );
    check(
      x && safeEqual(dto.otp, this.mail.deliveryCode(dto.id, x.challenge)),
      "Incorrect or expired handover code. Request a new code if necessary.",
      409,
    );
    return "Verified by delivery code";
  }

  updateDelivery(
    actor: ShopUserRow,
    req: Request,
    dto: UpdateDeliveryDto,
    partnerId: string | null = null,
  ) {
    const label = `${partnerId ? "/partner/deliveries" : "/seller/manual-delivery"} ${dto.action}`;
    return this.db.runTx(actor.id, label, dto.id, async () => {
      const { id, revision, action } = dto;
      checkOrderVersion(id, revision);
      const order = await this.db.one<any>(
        "SELECT customer,price,payments,reschedule,status,cancellation,manual_workflow,manual_shipment,quote_window,delivery_partner FROM shop_orders WHERE id=$1 AND revision=$2 AND ($3::uuid IS NULL OR delivery_partner=$3)",
        [id, revision, partnerId],
      );
      check(
        order?.manual_workflow && order.cancellation !== "Requested",
        "This delivery cannot be updated. Reopen the order.",
        409,
      );
      const previous = order.manual_shipment;
      const steps: Record<string, [string | null, string, string, string]> = {
        reassign: [previous?.status, "Assigned", order.status, order.status],
        accept: ["Assigned", "Accepted", order.status, order.status],
        reject: ["Assigned", "Rejected", order.status, order.status],
        requestException: [
          "Out for delivery",
          "Exception requested",
          "Dispatched",
          "Dispatched",
        ],
        approveException: [
          "Exception requested",
          "Delivered",
          "Dispatched",
          "Delivered",
        ],
        denyException: [
          "Exception requested",
          "Out for delivery",
          "Dispatched",
          "Dispatched",
        ],
        return: [
          "Delivery attempt failed",
          "Returning",
          "Dispatched",
          "Dispatched",
        ],
        receiveReturn: ["Returning", "Returned", "Dispatched", "Closed"],
        renew: [
          "Out for delivery",
          "New delivery code",
          "Dispatched",
          "Dispatched",
        ],
        assign: [null, "Assigned", "Confirmed", "Confirmed"],
        dispatch: ["Accepted", "Dispatched", order.status, "Dispatched"],
        out: ["Dispatched", "Out for delivery", "Dispatched", "Dispatched"],
        fail: [
          "Out for delivery",
          "Delivery attempt failed",
          "Dispatched",
          "Dispatched",
        ],
        retry: [
          "Delivery attempt failed",
          "Retry scheduled",
          "Dispatched",
          "Dispatched",
        ],
        retryOut: [
          "Retry scheduled",
          "Out for delivery",
          "Dispatched",
          "Dispatched",
        ],
        deliver: ["Out for delivery", "Delivered", "Dispatched", "Delivered"],
      };
      check(
        typeof action === "string" && Object.hasOwn(steps, action),
        "Invalid delivery action.",
      );
      check(
        !partnerId || !["assign", "reassign"].includes(action),
        "Only the seller can assign deliveries.",
        403,
      );
      check(
        partnerId
          ? !["approveException", "denyException", "receiveReturn"].includes(
              action,
            )
          : !["accept", "reject", "deliver", "requestException"].includes(
              action,
            ),
        "Use the authorized account.",
        403,
      );
      check(!order.reschedule, "Review the schedule request first.", 409);
      check(
        ["Confirmed", "Dispatched"].includes(order.status),
        "This job has ended.",
        409,
      );
      const [expected, next, expectedOrder, nextOrder] = steps[action];
      check(
        (previous?.status ?? null) === expected && order.status === expectedOrder,
        "This delivery stage has changed.",
        409,
      );
      if (action === "accept" && previous?.acceptBy) {
        check(
          Date.parse(previous.acceptBy) >= Date.now(),
          "This assignment expired.",
          409,
        );
      }
      if (action === "renew") {
        const allowed = await this.db.one(
          "SELECT id FROM shop_orders WHERE id=$1 AND (valid_until IS NULL OR valid_until<=now()+interval '29 minutes')",
          [id],
        );
        check(
          allowed,
          "Wait one minute before requesting a new delivery code.",
          429,
        );
      }
      let shipment = previous;
      let assigned = order.delivery_partner;
      if (action === "reassign") {
        check(
          previous &&
            !["Exception requested", "Returning"].includes(previous.status) &&
            ["Confirmed", "Dispatched"].includes(order.status) &&
            String(dto.partnerAccount).toLowerCase() !== assigned,
          "Choose another active partner.",
        );
      }
      if (action === "assign" || action === "reassign") {
        const { partnerAccount, reference = "", url = "" } = dto;
        check(
          isId(partnerAccount) && partnerAccount.toLowerCase() !== order.customer,
          "Select a delivery partner other than the buyer.",
        );
        const team = await this.db.one<{
          name: string;
          business_phone: string;
        }>(
          "SELECT name,business_phone FROM shop_delivery_partners WHERE customer_id=$1 AND active AND available FOR UPDATE",
          [partnerAccount],
        );
        check(team, "Choose an active delivery partner.", 409);
        assigned = partnerAccount;
        check(
          typeof reference === "string" &&
            reference.length <= 100 &&
            typeof url === "string" &&
            url.length <= 500,
          "Check the tracking reference and link.",
        );
        let trackingUrl = "";
        if (url) {
          let parsed: URL | null = null;
          try {
            parsed = new URL(url);
          } catch {}
          check(
            parsed?.protocol === "https:" && !parsed.username && !parsed.password,
            "Enter a valid HTTPS tracking link.",
          );
          trackingUrl = parsed.href;
        }
        shipment = {
          partner: team.name,
          acceptBy: new Date(Date.now() + 86400000).toISOString(),
          priority: dto.priority === "Urgent" ? "Urgent" : "Standard",
          businessPhone: team.business_phone,
          reference: reference.trim(),
          url: trackingUrl,
          window: { from: order.quote_window.from, to: order.quote_window.to },
          events: previous?.events || [],
        };
      }
      let reason: string | null = null;
      let proof: string | null = null;
      let entry: any[] = [];
      if (
        ["reject", "requestException", "denyException", "return"].includes(
          action,
        )
      ) {
        reason = cleanReason(dto.note, 5);
      }
      if (["deliver", "requestException"].includes(action)) {
        check(
          order.price > 0 &&
            !order.payments.length &&
            Number(dto.cash) === order.price &&
            (!dto.method || dto.method === "COD"),
          "Confirm full cash collection.",
          409,
        );
        const recipient = cleanReason(dto.recipient, 2);
        if (shipment.window.from > todayInIndia()) cleanReason(dto.early, 5);
        if (action === "deliver") {
          try {
            proof = await this.verifyProof(dto, order, partnerId);
          } catch (rejection: any) {
            if (
              rejection instanceof AppException &&
              rejection.getStatus() === 409
            ) {
              return { rejection };
            }
            throw rejection;
          }
        } else {
          shipment.exception = {
            recipient,
            reason,
            at: new Date().toISOString(),
          };
        }
        shipment.recipient = recipient;
      }
      if (action === "approveException") {
        check(
          shipment.exception && !order.payments.length,
          "Review the partner request.",
          409,
        );
        cleanReason(dto.note, 10);
        const rejection = await this.cod.verifyApproval(req, dto, action);
        if (rejection) return { rejection };
        proof = "Seller approved exception";
      }
      if (next === "Delivered") {
        entry = [
          {
            amount: order.price,
            kind: "Collected",
            method: "COD",
            at: new Date().toISOString(),
            receipt: randomUUID(),
            reference: shipment.partner,
          },
        ];
      }
      if (action === "denyException") {
        delete shipment.exception;
        delete shipment.recipient;
      }
      const challenge = ["renew", "out", "retryOut", "denyException"].includes(
        action,
      )
        ? randomUUID()
        : null;
      if (action === "fail") {
        reason = dto.reason || null;
        check(
          reason && (FAIL_REASONS as readonly string[]).includes(reason),
          "Choose a reason for the failed attempt.",
        );
      }
      if (["out", "retry", "retryOut"].includes(action)) {
        shipment = { ...shipment, window: deliveryWindow(dto) };
      }
      shipment = {
        ...shipment,
        status: action === "renew" ? "Out for delivery" : next,
        events: [
          ...shipment.events,
          {
            status: next,
            at: new Date().toISOString(),
            reason,
            proof,
            window: shipment.window,
          },
        ],
      };
      const result = await this.db.change(
        `UPDATE shop_orders SET payments=payments||$13::jsonb,challenge=$10,tries=0,valid_until=CASE WHEN $10::uuid IS NULL THEN NULL ELSE now()+interval '30 minutes' END,manual_shipment=$3::jsonb,delivery_partner=$7,status=$4,revision=revision+1,updated=now(),
          activity=activity||jsonb_build_array(jsonb_build_object('status',$5::text,'at',now(),'actor',$11::text,'note',$12::text))
          WHERE id=$1 AND revision=$2 AND ($8::uuid IS NULL OR delivery_partner=$8)
          AND (NOT $9::boolean OR EXISTS(SELECT 1 FROM shop_delivery_partners WHERE customer_id=$7 AND active))
          RETURNING id,revision,price,tracking,$5::text AS event,
            jsonb_build_object('challenge',challenge,'window',manual_shipment->'window','partner',manual_shipment->>'partner',
              'businessPhone',CASE WHEN $5='Out for delivery' THEN manual_shipment->>'businessPhone' END,
              'reason',$6::text,'receipt',$14::text) AS delivery_details`,
        [
          id,
          revision,
          JSON.stringify(shipment),
          nextOrder,
          next,
          reason,
          assigned,
          partnerId,
          Boolean(partnerId) || action === "assign" || action === "reassign",
          challenge,
          actor.email,
          [dto.early, dto.note].filter(Boolean).join(" ").slice(0, 500),
          JSON.stringify(entry),
          entry[0]?.receipt || null,
        ],
      );
      check(result, "Delivery changed. Reopen the order.", 409);
      return partnerId ? { id: result.id, revision: result.revision } : result;
    });
  }
}
