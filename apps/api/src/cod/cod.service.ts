import { Injectable } from "@nestjs/common";
import { randomInt, randomUUID } from "node:crypto";
import type { Request } from "express";
import { todayInIndia } from "@maharaja/shared";
import { AuthService } from "../auth/auth.service";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import {
  AppException,
  check,
  cleanReason,
  deliveryWindow,
  hash,
  isId,
  safeEqual,
} from "../common/errors";
import { MailService } from "../common/mail.service";
import type {
  OrderMessageDto,
  RecordPaymentDto,
  RequestApprovalCodeDto,
  RescheduleDto,
  ScheduleDecisionDto,
} from "./dto/cod.dto";

@Injectable()
export class CodService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  private digestOf(req: Request): string {
    return hash(req.cookies?.shop || "");
  }

  listDevices(user: ShopUserRow, req: Request) {
    return this.db.rows(
      "SELECT device_id,device,started,seen,digest=$2 AS current FROM shop_sessions WHERE customer=$1 AND expires>now() ORDER BY started DESC",
      [user.id, this.digestOf(req)],
    );
  }

  removeDevice(user: ShopUserRow, req: Request, deviceId: string) {
    return this.db.runTx(user.id, "/devices/remove", deviceId, async () => {
      check(isId(deviceId));
      const row = await this.db.one<{ id: string }>(
        "DELETE FROM shop_sessions WHERE customer=$1 AND device_id=$2 AND digest<>$3 RETURNING device_id AS id",
        [user.id, deviceId, this.digestOf(req)],
      );
      check(row, "Session unavailable.", 409);
      return row;
    });
  }

  postMessage(
    user: ShopUserRow,
    dto: OrderMessageDto,
    asSeller: boolean,
  ) {
    const path = asSeller ? "/seller/message" : "/orders/message";
    return this.db.runTx(user.id, path, dto.id, async () => {
      check(isId(dto.id) && Number.isInteger(dto.revision));
      const entry = {
        by: asSeller ? "Seller" : "Customer",
        message: cleanReason(dto.message),
        at: new Date().toISOString(),
      };
      const r = await this.db.change(
        `UPDATE shop_orders SET discussion=discussion||$4::jsonb,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 AND ($3::uuid IS NULL OR customer=$3) AND status IN ('Received','Reviewing','Priced') AND cancellation<>'Requested' AND jsonb_array_length(discussion) < 100 RETURNING id,revision,price,tracking,'Quote message'::text AS event`,
        [dto.id, dto.revision, asSeller ? null : user.id, JSON.stringify([entry])],
      );
      check(r, "Refresh the quote.", 409);
      return r;
    });
  }

  reschedule(user: ShopUserRow, dto: RescheduleDto) {
    return this.db.runTx(user.id, "/orders/reschedule", dto.id, async () => {
      check(isId(dto.id) && Number.isInteger(dto.revision));
      const dates = deliveryWindow(dto);
      check(dates.from >= todayInIndia(), "Choose a future date.");
      const r = await this.db.change(
        `UPDATE shop_orders SET reschedule=$4,updated=now(),revision=revision+1 WHERE id=$1 AND revision=$2 AND customer=$3 AND manual_workflow AND status IN ('Confirmed','Dispatched') AND cancellation<>'Requested' AND reschedule IS NULL AND COALESCE(manual_shipment->>'status','') NOT IN ('Out for delivery','Exception requested','Returning') RETURNING id,revision,price,tracking,'Schedule requested'::text AS event`,
        [dto.id, dto.revision, user.id, JSON.stringify(dates)],
      );
      check(r, "Rescheduling unavailable. Refresh your order.", 409);
      return r;
    });
  }

  decideSchedule(user: ShopUserRow, dto: ScheduleDecisionDto) {
    return this.db.runTx(
      user.id,
      `/seller/schedule ${dto.decision}`,
      dto.id,
      async () => {
        check(
          isId(dto.id) &&
            Number.isInteger(dto.revision) &&
            ["Approve", "Decline"].includes(dto.decision),
        );
        const yes = dto.decision === "Approve";
        const r = await this.db.change(
          `UPDATE shop_orders SET quote_window=CASE WHEN $3 THEN quote_window||reschedule ELSE quote_window END,manual_shipment=CASE WHEN $3 AND manual_shipment IS NOT NULL THEN jsonb_set(manual_shipment,'{window}',reschedule) ELSE manual_shipment END,reschedule=NULL,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 AND status IN ('Confirmed','Dispatched') AND reschedule IS NOT NULL AND (NOT $3 OR reschedule->>'from'>=$4) RETURNING id,revision,price,tracking,$5::text AS event,jsonb_build_object('window',quote_window) AS delivery_details`,
          [
            dto.id,
            dto.revision,
            yes,
            todayInIndia(),
            yes ? "Schedule approved" : "Schedule declined",
          ],
        );
        check(r, "Refresh the order or decline an expired request.", 409);
        return r;
      },
    );
  }

  async requestApprovalCode(
    user: ShopUserRow,
    req: Request,
    dto: RequestApprovalCodeDto,
  ) {
    check(
      isId(dto.id) &&
        Number.isInteger(dto.revision) &&
        ["approveException", "Refunded", "Settled"].includes(dto.action),
    );
    const code = String(randomInt(100000, 1000000));
    const digest = this.auth.codeHash(
      [dto.id, dto.revision, dto.action].join("/"),
      code,
    );
    const sid = this.digestOf(req);
    const x = await this.db.one(
      "UPDATE shop_sessions SET approval=$2,approval_until=now()+interval '5 minutes',approval_tries=0 WHERE digest=$1 AND (approval_until IS NULL OR approval_until<now()+interval '4 minutes') RETURNING device_id",
      [sid, digest],
    );
    check(x, "Wait a minute before sending another approval code.", 429);
    try {
      await this.mail.sendCode(
        user.email,
        code,
        `Admin approval for ${dto.action} on MM-${dto.id.slice(0, 8).toUpperCase()}`,
      );
    } catch {
      await this.db.rows(
        "UPDATE shop_sessions SET approval=NULL,approval_until=NULL WHERE digest=$1 AND approval=$2",
        [sid, digest],
      );
      check(false, "Approval email failed.", 503);
    }
    return { ok: true };
  }

  async verifyApproval(
    req: Request,
    body: { id: string; revision: number; approval?: string },
    action: string,
  ): Promise<AppException | undefined> {
    const sid = this.digestOf(req);
    const s = await this.db.one<{ approval: string | null }>(
      "UPDATE shop_sessions SET approval_tries=approval_tries+1 WHERE digest=$1 AND approval_until>now() AND approval_tries<5 RETURNING approval",
      [sid],
    );
    if (
      !s?.approval ||
      !safeEqual(
        s.approval,
        this.auth.codeHash(
          [body.id, body.revision, action].join("/"),
          String(body.approval ?? ""),
        ),
      )
    ) {
      return new AppException(
        "Request a fresh admin code or check the code.",
        403,
      );
    }
    await this.db.rows(
      "UPDATE shop_sessions SET approval=NULL,approval_until=NULL WHERE digest=$1",
      [sid],
    );
    return undefined;
  }

  recordPayment(user: ShopUserRow, req: Request, dto: RecordPaymentDto) {
    return this.db.runTx(
      user.id,
      `/seller/payment ${dto.kind}`,
      dto.id,
      async () => {
        check(
          isId(dto.id) &&
            Number.isInteger(dto.revision) &&
            dto.method === "COD" &&
            ["Settled", "Refund approved", "Refunded"].includes(dto.kind),
          "Cash settlement or refund only.",
        );
        const order = await this.db.one<{ price: number; payments: any[] }>(
          "SELECT price,payments FROM shop_orders WHERE id=$1 AND revision=$2 AND status IN ('Delivered','Closed','Cancelled')",
          [dto.id, dto.revision],
        );
        check(
          order && order.price === dto.amount && dto.amount > 0,
          "Check the total or refresh the order.",
          409,
        );
        const last = order.payments.at(-1);
        const expectedPrev: Record<string, string> = {
          Settled: "Collected",
          "Refund approved": "Settled",
          Refunded: "Refund approved",
        };
        check(
          last?.method === "COD" &&
            last.amount === dto.amount &&
            last.kind === expectedPrev[dto.kind],
          "Cash record already processed or out of sequence.",
          409,
        );
        const reference = cleanReason(dto.reference);
        if (dto.kind !== "Refund approved") {
          const rejection = await this.verifyApproval(req, dto, dto.kind);
          if (rejection) return { rejection };
        }
        const entry = {
          amount: dto.amount,
          method: dto.method,
          kind: dto.kind,
          reference,
          at: new Date().toISOString(),
          receipt: randomUUID(),
        };
        const r = await this.db.change(
          "UPDATE shop_orders SET payments=payments||$3::jsonb,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 RETURNING id,revision,price,tracking,$4::text AS event",
          [
            dto.id,
            dto.revision,
            JSON.stringify([entry]),
            dto.kind === "Settled" ? null : dto.kind,
          ],
        );
        check(r, "Refresh the order.", 409);
        return r;
      },
    );
  }
}
