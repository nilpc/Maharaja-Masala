import { isPhoneAccountEmail, todayInIndia } from "@maharaja/shared";
import { authSecretOf, deliveryCode } from "./crypto";
import { parseJson } from "./db";
import type { Env } from "./types";

const formatOrderRef = (orderId: string): string =>
  "MM-" + orderId.slice(0, 8).toUpperCase();

const formatRupees = (val: number): string =>
  "INR " + val.toLocaleString("en-IN");

export const devOtpStore = new Map<string, string>();

function sender(env: Env) {
  if (env.RESEND_TEST_RECIPIENT !== undefined) {
    return env.RESEND_TEST_RECIPIENT.trim() ? "Maharaja Masala <onboarding@resend.dev>" : undefined;
  }
  // A sandbox sender must always have an explicit recipient restriction.
  return /@resend\.dev\b/i.test(env.EMAIL_FROM || "") ? undefined : env.EMAIL_FROM;
}

export function permitsEmail(env: Env, email: string): boolean {
  const allowed = env.RESEND_TEST_RECIPIENT;
  return allowed === undefined || (!!allowed.trim() && allowed.trim().toLowerCase() === email.trim().toLowerCase());
}

export function isEmailConfigured(env: Env): boolean {
  return Boolean(
    (env.RESEND_API_KEY && sender(env)) || env.ALLOW_DEV_OTP === "true",
  );
}

export function buildOrderMessage(
  item: {
    id: string;
    event: string;
    price: number | null;
    tracking: string;
    delivery_details: Record<string, any> | null;
  },
  origin: string,
): { subject: string; text: string } {
  const heading = `${formatOrderRef(item.id)} - ${item.event}`;
  const info = item.delivery_details;
  const lines: string[] = [heading];

  if (item.price) {
    const label = item.event === "Delivered" ? "Cash collected" : "Order total";
    lines.push(`${label}: ${formatRupees(item.price)}`);
  }
  if (info?.window?.expiry) {
    lines.push(`Quote valid through ${info.window.expiry} (Cash on delivery)`);
  }
  if (item.event === "Out for delivery") {
    lines.push("Please pay the full order amount in cash upon handover.");
  }
  if (item.tracking) {
    lines.push(`Tracking: ${item.tracking}`);
  }
  if (info?.window?.from && info?.window?.to) {
    lines.push(`Delivery window: ${info.window.from} to ${info.window.to}`);
  }
  if (info?.partner) {
    lines.push(`Partner: ${info.partner}`);
  }
  if (info?.businessPhone) {
    lines.push(`Dispatch phone: ${info.businessPhone}`);
  }
  if (info?.reason) {
    lines.push(`Attempt note: ${info.reason}`);
  }
  if (info?.receipt) {
    lines.push(
      `Receipt link (sign in first): ${origin}/api/orders/${item.id}/invoice?receipt=${info.receipt}`,
    );
  }
  lines.push(`Track order: ${origin}/account`);
  lines.push("Maharaja Masala - Star Food Udyog");

  return {
    subject: `Maharaja Masala | ${heading}`,
    text: lines.join("\n\n"),
  };
}

export async function sendCode(
  env: Env,
  email: string,
  code: string,
  purpose?: string,
): Promise<void> {
  if (!permitsEmail(env, email)) throw new Error("Email restricted");
  if (env.ALLOW_DEV_OTP === "true" && !env.RESEND_API_KEY) {
    devOtpStore.set(purpose ? `${email}:${purpose}` : email, code);
    return;
  }
  if (!env.RESEND_API_KEY || !sender(env)) {
    throw new Error("Outbound email is not configured");
  }
  const minutes = purpose ? 5 : 10;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: sender(env),
      to: [email],
      subject: purpose || "Maharaja Masala sign-in code",
      text: `Verification code: ${code}. Expires in ${minutes} minutes. Keep this code private.`,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Resend HTTP ${res.status}`);
  }
}

async function sendUpdateEmail(
  env: Env,
  to: string,
  message: { subject: string; text: string },
  idempotencyKey: string,
): Promise<void> {
  if (!permitsEmail(env, to)) throw new Error("Email restricted");
  if (env.ALLOW_DEV_OTP === "true" && !env.RESEND_API_KEY) {
    return;
  }
  if (!env.RESEND_API_KEY || !sender(env)) {
    throw new Error("Outbound email is not configured");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      from: sender(env),
      to: [to],
      subject: message.subject,
      text: message.text,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Resend update HTTP ${res.status}`);
  }
}

const MANDATORY_EVENTS = new Set([
  "Priced",
  "Quote expires soon",
  "Quote revised",
  "Delivered",
  "Refunded",
  "Quote message",
]);

export async function dispatchUpdate(
  env: Env,
  orderId: string,
  revision: number,
): Promise<string | undefined> {
  const row = await env.DB.prepare(
    `SELECT u.order_id, u.event, u.price, u.tracking, u.delivery_details, u.attempts,
            c.email, c.preferences, o.challenge, o.valid_until, o.status, o.cancellation, o.quote_window
     FROM shop_updates u
     JOIN shop_orders o ON o.id = u.order_id
     JOIN shop_customers c ON c.id = o.customer
     WHERE u.order_id = ?1 AND u.revision = ?2 AND u.delivery NOT IN ('Sent', 'Skipped')`,
  )
    .bind(orderId, revision)
    .first<Record<string, any>>();

  if (!row) return undefined;

  const details = parseJson<Record<string, any> | null>(
    row.delivery_details,
    null,
  );
  const prefs = parseJson<Record<string, any>>(row.preferences, {});
  const quoteWindow = parseJson<Record<string, any> | null>(
    row.quote_window,
    null,
  );

  const isCurrentOffer =
    quoteWindow !== null &&
    details?.window !== undefined &&
    JSON.stringify(quoteWindow) === JSON.stringify(details.window);

  let status = "Sent";
  try {
    const offerExpiredOrReplaced =
      ["Priced", "Quote expires soon", "Quote revised"].includes(row.event) &&
      (row.status !== "Priced" ||
        row.cancellation === "Requested" ||
        !isCurrentOffer ||
        Boolean(
          details?.window?.expiry && details.window.expiry < todayInIndia(),
        ));

    const origin = (
      env.APP_ORIGIN || "https://maharaja-masala-web.nilpc06.workers.dev"
    ).replace(/\/+$/, "");
    const message = buildOrderMessage(
      {
        id: String(row.order_id),
        event: String(row.event),
        price: row.price === null ? null : Number(row.price),
        tracking: String(row.tracking || ""),
        delivery_details: details,
      },
      origin,
    );

    const needsHandover =
      row.event === "Out for delivery" || row.event === "New delivery code";
    const activeChallenge =
      Boolean(row.challenge) &&
      Boolean(row.valid_until) &&
      Date.parse(String(row.valid_until)) > Date.now() &&
      details?.challenge === row.challenge;

    if (needsHandover && activeChallenge) {
      const otp = await deliveryCode(
        authSecretOf(env.AUTH_SECRET, env.ALLOW_DEV_OTP === "true"),
        orderId,
        String(row.challenge),
      );
      message.text += `\n\nHandover code: ${otp} (valid 30 minutes). Share only with the delivery partner on arrival.`;
    }

    const isPhoneAcct = isPhoneAccountEmail(String(row.email || ""));
    const optInOk =
      prefs.emailUpdates !== false ||
      needsHandover ||
      MANDATORY_EVENTS.has(String(row.event));

    if (
      !isPhoneAcct &&
      permitsEmail(env, String(row.email)) &&
      !offerExpiredOrReplaced &&
      (!needsHandover || activeChallenge) &&
      optInOk
    ) {
      await sendUpdateEmail(
        env,
        String(row.email),
        message,
        `order-${orderId}-${revision}`,
      );
    } else {
      status = "Skipped";
    }
  } catch (err) {
    status = "Failed";
    console.warn(
      JSON.stringify({
        event: "mail_dispatch_failed",
        orderId,
        revision,
        reason: err instanceof Error ? err.name : "unknown",
      }),
    );
  }

  const attempts = Number(row.attempts || 0) + 1;
  const retryAt = new Date(Date.now() + attempts * 120_000).toISOString();
  await env.DB.prepare(
    `UPDATE shop_updates
     SET delivery = ?3, attempts = ?4, due = ?5
     WHERE order_id = ?1 AND revision = ?2 AND delivery NOT IN ('Sent', 'Skipped')`,
  )
    .bind(orderId, revision, status, attempts, retryAt)
    .run();

  return status;
}

export async function runCronTick(
  env: Env,
): Promise<{ reminded: number; retried: number }> {
  const nowIso = new Date().toISOString();
  const today = todayInIndia();
  const tomorrow = new Date(Date.parse(today) + 86_400_000)
    .toISOString()
    .slice(0, 10);

  const candidates = await env.DB.prepare(
    `SELECT id, revision, price, tracking, quote_window
     FROM shop_orders
     WHERE status = 'Priced' AND cancellation <> 'Requested' AND reminded = 0
       AND json_extract(quote_window, '$.expiry') BETWEEN ?1 AND ?2
     ORDER BY json_extract(quote_window, '$.expiry'), id LIMIT 8`,
  ).bind(today, tomorrow).all<Record<string, any>>();

  const reminded: Array<{ id: string; rev: number }> = [];
  for (const row of candidates.results || []) {
    const win = parseJson<Record<string, any> | null>(row.quote_window, null);
    const exp = win?.expiry;
    if (!exp || exp < today || exp > tomorrow) continue;
    const nextRev = Number(row.revision) + 1;
    const res = await env.DB.prepare(
      `UPDATE shop_orders
       SET reminded = 1, revision = ?3, updated = ?4
       WHERE id = ?1 AND revision = ?2 AND reminded = 0 AND status = 'Priced'`,
    )
      .bind(row.id, row.revision, nextRev, nowIso)
      .run();
    if (res.meta.changes > 0) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO shop_updates(
          order_id, revision, event, price, tracking, delivery, delivery_details, attempts, due, created
        ) VALUES(?1, ?2, 'Quote expires soon', ?3, ?4, 'Pending', ?5, 0, ?6, ?6)`,
      )
        .bind(
          row.id,
          nextRev,
          row.price,
          String(row.tracking || ""),
          JSON.stringify({ window: win }),
          nowIso,
        )
        .run();
      reminded.push({ id: String(row.id), rev: nextRev });
    }
  }

  for (const item of reminded) {
    await dispatchUpdate(env, item.id, item.rev);
  }

  const oldest = new Date(Date.now() - 23 * 3600_000).toISOString();
  const newest = new Date(Date.now() - 60_000).toISOString();
  // Claim a batch in one D1 statement so overlapping ticks cannot retry it twice.
  const snooze = new Date(Date.now() + 300_000).toISOString();
  const dueRows = await env.DB.prepare(
    `UPDATE shop_updates SET due = ?4
     WHERE (order_id, revision) IN (
       SELECT order_id, revision FROM shop_updates
       WHERE due < ?1 AND created < ?2 AND created > ?3
         AND delivery <> 'Sent' AND delivery <> 'Skipped' AND attempts < 6
       ORDER BY due ASC LIMIT 6
     ) RETURNING order_id, revision`,
  )
    .bind(nowIso, newest, oldest, snooze)
    .all<{ order_id: string; revision: number }>();

  const retried = dueRows.results || [];
  for (const item of retried) {
    await dispatchUpdate(env, String(item.order_id), Number(item.revision));
  }

  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shop_limits WHERE until_at < ?1").bind(nowIso),
    env.DB.prepare("DELETE FROM shop_codes WHERE issued < ?1").bind(dayAgo),
    env.DB.prepare("DELETE FROM shop_sessions WHERE expires <= ?1").bind(nowIso),
  ]);

  return { reminded: reminded.length, retried: retried.length };
}
