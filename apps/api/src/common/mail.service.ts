import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { createHmac } from "node:crypto";
import { isPhoneAccountEmail, todayInIndia } from "@maharaja/shared";
import { AppConfigService } from "./config.service";
import { DatabaseService } from "./database.service";
import {
  MAIL_DELIVER,
  MAIL_NOTIFY,
  type DeliverCodeFn,
  type NotifyOrderFn,
} from "./tokens";

const refOf = (id: string) => "MM-" + id.slice(0, 8).toUpperCase();
const formatINR = (n: number) => "INR " + n.toLocaleString("en-IN");

export function buildOrderMessage(o: any, origin: string) {
  const title = refOf(o.id) + " · " + o.event;
  const details = o.delivery_details;
  return {
    subject: "Maharaja Masala | " + title,
    text: [
      title,
      "",
      o.price
        ? (o.event === "Delivered" ? "Cash collected: " : "Order total: ") +
          formatINR(o.price)
        : "",
      details?.window?.expiry
        ? "Quote valid through " + details.window.expiry + " · Cash on delivery"
        : "",
      o.event === "Out for delivery" ? "Pay in full by cash at handover." : "",
      o.tracking ? "Tracking: " + o.tracking : "",
      details?.window
        ? "Delivery window: " + details.window.from + " to " + details.window.to
        : "",
      details?.partner ? "Delivery partner: " + details.partner : "",
      details?.businessPhone ? "Call dispatch: " + details.businessPhone : "",
      details?.reason ? "Attempt details: " + details.reason : "",
      details?.receipt
        ? "Download your COD receipt after signing in: " +
          origin +
          "/api/orders/" +
          o.id +
          "/invoice?receipt=" +
          details.receipt
        : "",
      "View your order: " + origin + "/#account",
      "Maharaja Masala · Star Food Udyog",
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

export const defaultSendCode: DeliverCodeFn = async (
  env,
  email,
  code,
  purpose,
) => {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: purpose || "Your Maharaja Masala verification code",
      text:
        "Your code is " +
        code +
        (purpose ? ". Valid for 5 minutes." : ". It expires in 10 minutes.") +
        " Do not share this code. If you did not request it, ignore this email.",
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error("Mail delivery failed");
};

export const defaultSendUpdate: NotifyOrderFn = async (
  env,
  email,
  body,
  key,
) => {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], ...body }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error("Delivery failed");
};

@Injectable()
export class MailService implements OnModuleInit, OnModuleDestroy {
  private worker: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DatabaseService,
    @Inject(MAIL_DELIVER) private readonly deliverFn: DeliverCodeFn,
    @Inject(MAIL_NOTIFY) private readonly notifyFn: NotifyOrderFn,
  ) {}

  onModuleInit(): void {
    this.db.setDispatchHook((id, revision) => this.dispatch(id, revision));
    if (this.db.enabled) {
      this.worker = setInterval(() => {
        void this.runWorkerTick();
      }, 60000);
      this.worker.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.worker) {
      clearInterval(this.worker);
      this.worker = null;
    }
  }

  sendCode(email: string, code: string, purpose?: string): Promise<void> {
    return this.deliverFn(this.config.env, email, code, purpose);
  }

  deliveryCode(id: string, challenge: string): string {
    return String(
      100000 +
        (createHmac("sha256", this.config.key)
          .update("delivery:" + id + ":" + challenge)
          .digest()
          .readUInt32BE() %
          900000),
    );
  }

  async dispatch(id: string, revision: number): Promise<string | undefined> {
    const pending = await this.db.one<any>(
      `SELECT m.order_id AS id,m.event,m.price,m.tracking,m.delivery_details,c.email,c.preferences,o.challenge,o.valid_until,o.revision AS current_rev,o.status,o.cancellation,(o.quote_window=m.delivery_details->'window') AS current_quote FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id JOIN shop_customers c ON c.id=o.customer WHERE m.order_id=$1 AND m.revision=$2 AND m.delivery NOT IN ('Sent','Skipped')`,
      [id, revision],
    );
    if (!pending) return undefined;
    let deliveryStatus = "Sent";
    try {
      const obsoleteOffer =
        ["Priced", "Quote expires soon", "Quote revised"].includes(
          pending.event,
        ) &&
        (pending.status !== "Priced" ||
          pending.cancellation === "Requested" ||
          pending.current_quote === false ||
          pending.delivery_details?.window?.expiry < todayInIndia());
      const body = buildOrderMessage(pending, this.config.origin);
      const handover =
        pending.event === "Out for delivery" ||
        pending.event === "New delivery code";
      if (
        handover &&
        pending.challenge &&
        new Date(pending.valid_until).getTime() > Date.now() &&
        pending.delivery_details?.challenge === pending.challenge
      ) {
        body.text +=
          "\n\nDelivery code: " +
          this.deliveryCode(id, pending.challenge) +
          " (valid for 30 minutes). Only share at handover. Never share a login code.";
      }
      if (
        !isPhoneAccountEmail(pending.email) &&
        !obsoleteOffer &&
        (!handover ||
          (pending.challenge &&
            new Date(pending.valid_until).getTime() > Date.now() &&
            pending.delivery_details?.challenge === pending.challenge)) &&
        (pending.preferences?.emailUpdates !== false ||
          handover ||
          [
            "Priced",
            "Quote expires soon",
            "Quote revised",
            "Delivered",
            "Refunded",
            "Quote message",
          ].includes(pending.event))
      ) {
        await this.notifyFn(
          this.config.env,
          pending.email,
          body,
          "order-" + id + "-" + revision,
        );
      } else {
        deliveryStatus = "Skipped";
      }
    } catch {
      deliveryStatus = "Failed";
    }
    await this.db.rows(
      "UPDATE shop_updates SET delivery=$3,attempts=attempts+1,due=now()+interval '2 minutes'*(attempts+1) WHERE order_id=$1 AND revision=$2 AND delivery NOT IN ('Sent','Skipped')",
      [id, revision, deliveryStatus],
    );
    return deliveryStatus;
  }

  async remindExpiringQuotes(): Promise<
    Array<{ order_id: string; revision: number }>
  > {
    const today = todayInIndia();
    const tomorrow = new Date(Date.parse(today) + 86400000)
      .toISOString()
      .slice(0, 10);
    return this.db.rows<{ order_id: string; revision: number }>(
      `WITH due AS (UPDATE shop_orders SET reminded=true,revision=revision+1,updated=now() WHERE status='Priced' AND cancellation<>'Requested' AND NOT reminded AND quote_window->>'expiry' BETWEEN $1 AND $2 RETURNING *) INSERT INTO shop_updates(order_id,revision,event,price,tracking,delivery_details) SELECT id,revision,'Quote expires soon',price,tracking,jsonb_build_object('window',quote_window) FROM due RETURNING order_id,revision`,
      [today, tomorrow],
    );
  }

  async runWorkerTick(): Promise<{ reminded: number; retried: number }> {
    if (!this.db.enabled) return { reminded: 0, retried: 0 };
    try {
      const reminded = await this.remindExpiringQuotes();
      for (const x of reminded) {
        await this.dispatch(x.order_id, x.revision);
      }
      const due = await this.db.rows<{ order_id: string; revision: number }>(
        "UPDATE shop_updates SET due=now()+interval '5 minutes' WHERE (order_id,revision) IN (SELECT order_id,revision FROM shop_updates WHERE due<now() AND created<now()-interval '1 minute' AND created>now()-interval '23 hours' AND delivery NOT IN ('Sent','Skipped') AND attempts<6 ORDER BY due LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING order_id,revision",
      );
      for (const x of due) {
        await this.dispatch(x.order_id, x.revision);
      }
      await this.db.rows("DELETE FROM shop_limits WHERE until_at<now()");
      return { reminded: reminded.length, retried: due.length };
    } catch {
      console.error("Mail worker unavailable");
      return { reminded: 0, retried: 0 };
    }
  }
}
