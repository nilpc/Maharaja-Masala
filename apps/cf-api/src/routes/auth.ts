import type { PublicUser, SessionResponse } from "@maharaja/shared";
import {
  authSecretOf,
  codeHash,
  randomOtp6,
  randomTokenHex,
  sha256Hex,
  verifyGoogleIdToken,
} from "../crypto";
import { parseJson } from "../db";
import {
  buildCookie,
  check,
  checkRateLimit,
  clearCookie,
  emailOf,
  isId,
  isLocalRequest,
  json,
  readJsonBody,
} from "../http";
import { isEmailConfigured, permitsEmail, sendCode } from "../mail";
import type { Env, ReqCtx, ShopUserRow } from "../types";

export function isSeller(env: Env, u: ShopUserRow | null | undefined): boolean {
  return Boolean(
    u &&
      env.SELLER_GOOGLE_SUB &&
      u.google_sub === env.SELLER_GOOGLE_SUB &&
      u.via_google,
  );
}

export async function isPartner(
  env: Env,
  u: ShopUserRow | null | undefined,
): Promise<boolean> {
  if (!u?.via_google) return false;
  const row = await env.DB.prepare(
    "SELECT customer_id FROM shop_delivery_partners WHERE customer_id = ?1 AND active = 1",
  )
    .bind(u.id)
    .first();
  return Boolean(row);
}

export async function who(ctx: ReqCtx): Promise<ShopUserRow | null> {
  if (ctx.shopUser !== undefined) return ctx.shopUser;
  const sid = ctx.cookies.shop;
  if (!sid) {
    ctx.shopUser = null;
    return null;
  }
  const digest = await sha256Hex(sid);
  const nowIso = new Date().toISOString();
  const row = await ctx.env.DB.prepare(
    `SELECT c.id, c.email, c.google_sub, c.profile, c.preferences,
            s.google_login AS via_google, s.seen, s.started
     FROM shop_sessions s
     JOIN shop_customers c ON c.id = s.customer
     WHERE s.digest = ?1 AND s.expires > ?2`,
  )
    .bind(digest, nowIso)
    .first<Record<string, any>>();

  if (!row) {
    ctx.shopUser = null;
    return null;
  }

  const user: ShopUserRow = {
    id: String(row.id),
    email: String(row.email),
    google_sub: row.google_sub ? String(row.google_sub) : null,
    profile: parseJson(row.profile, {}),
    preferences: parseJson(row.preferences, {}),
    via_google: Boolean(row.via_google),
    seen: String(row.seen || ""),
    started: String(row.started || ""),
    session_digest: digest,
  };

  if (user.via_google && (isSeller(ctx.env, user) || (await isPartner(ctx.env, user)))) {
    const seenMs = Date.parse(user.seen || "");
    const startedMs = Date.parse(user.started || "");
    if (Date.now() - seenMs > 1800_000 || Date.now() - startedMs > 43200_000) {
      await ctx.env.DB.prepare("DELETE FROM shop_sessions WHERE digest = ?1")
        .bind(digest)
        .run();
      ctx.shopUser = null;
      return null;
    }
    if (Date.now() - seenMs >= 60000 && ctx.url.pathname !== "/api/activity" &&
        (ctx.req.method === "POST" || ctx.url.pathname.endsWith("/session"))) {
      await ctx.env.DB.prepare(
        "UPDATE shop_sessions SET seen = ?2 WHERE digest = ?1",
      )
        .bind(digest, nowIso)
        .run();
    }
  }

  ctx.shopUser = user;
  return user;
}

export async function required(ctx: ReqCtx): Promise<ShopUserRow> {
  const u = await who(ctx);
  check(u, "Please verify your email or sign in again.", 401);
  return u;
}

export async function requireSeller(ctx: ReqCtx): Promise<ShopUserRow> {
  const u = await required(ctx);
  check(isSeller(ctx.env, u), "Seller access required.", 403);
  return u;
}

export async function requirePartner(ctx: ReqCtx): Promise<ShopUserRow> {
  const u = await required(ctx);
  check(await isPartner(ctx.env, u), "Delivery partner access required.", 403);
  return u;
}

export async function publicUser(
  env: Env,
  u: ShopUserRow | null | undefined,
): Promise<PublicUser | null> {
  if (!u) return null;
  return {
    email: u.email,
    profile: u.profile || {},
    seller: isSeller(env, u),
    deliveryPartner: await isPartner(env, u),
  };
}

export async function issueCustomerSession(
  ctx: ReqCtx,
  customerId: string,
  maxAgeDays = 30,
  googleLogin = false,
): Promise<{ cookie: string; digest: string }> {
  const sessionToken = randomTokenHex(32);
  const sessionDigest = await sha256Hex(sessionToken);
  const oldDigest = ctx.cookies.shop ? await sha256Hex(ctx.cookies.shop) : "";
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(
    Date.now() + maxAgeDays * 86_400_000,
  ).toISOString();
  const deviceLabel = String(
    ctx.req.headers.get("user-agent") || "Unknown device",
  ).slice(0, 180);

  await ctx.env.DB.batch([
    ctx.env.DB.prepare(
      "DELETE FROM shop_sessions WHERE expires <= ?1 OR digest = ?2",
    ).bind(nowIso, oldDigest),
    ctx.env.DB.prepare(
      `INSERT INTO shop_sessions(digest, customer, expires, seen, started, google_login, device_id, device)
       VALUES(?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7)`,
    ).bind(
      sessionDigest,
      customerId,
      expiresIso,
      nowIso,
      googleLogin ? 1 : 0,
      crypto.randomUUID(),
      deviceLabel,
    ),
  ]);

  return {
    cookie: buildCookie(ctx.req, "shop", sessionToken, maxAgeDays * 86_400),
    digest: sessionDigest,
  };
}

async function createSessionForUser(
  ctx: ReqCtx,
  email: string,
  sub: string | null = null,
  extraClearCookies: string[] = [],
): Promise<Response> {
  const newId = crypto.randomUUID();
  const inserted = await ctx.env.DB.prepare(
    `INSERT INTO shop_customers(id, email, google_sub) VALUES(?1, ?2, ?3)
     ON CONFLICT(email) DO UPDATE SET
       google_sub = COALESCE(shop_customers.google_sub, excluded.google_sub)
     WHERE excluded.google_sub IS NULL
        OR shop_customers.google_sub IS NULL
        OR shop_customers.google_sub = excluded.google_sub
     RETURNING id, email, google_sub, profile, preferences`,
  )
    .bind(newId, email, sub)
    .first<Record<string, any>>();

  check(inserted, "Please sign in by email.", 403);

  const { cookie, digest: sessionDigest } = await issueCustomerSession(
    ctx,
    String(inserted.id),
    14,
    Boolean(sub),
  );

  const userObj: ShopUserRow = {
    id: String(inserted.id),
    email: String(inserted.email),
    google_sub: inserted.google_sub ? String(inserted.google_sub) : null,
    profile: parseJson(inserted.profile, {}),
    preferences: parseJson(inserted.preferences, {}),
    via_google: Boolean(sub),
    session_digest: sessionDigest,
  };

  return json(
    { user: await publicUser(ctx.env, userObj) },
    {
      setCookies: [
        ...extraClearCookies,
        cookie,
      ],
    },
  );
}

export async function handleAuthRoute(ctx: ReqCtx): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if (m === "GET" && p === "/api/session") {
    const nonce = isId(ctx.cookies.googleNonce)
      ? ctx.cookies.googleNonce
      : crypto.randomUUID();
    const setCookies: string[] = [];
    if (env.GOOGLE_CLIENT_ID || (env.ALLOW_DEV_GOOGLE === "true" && isLocalRequest(ctx))) {
      setCookies.push(buildCookie(req, "googleNonce", nonce, 3600));
    }
    const user = await publicUser(env, await who(ctx));
    const body: SessionResponse = {
      enabled: true,
      emailLogin: isEmailConfigured(env),
      turnstileSiteKey: env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : undefined,
      emailTestMode: env.RESEND_TEST_RECIPIENT !== undefined,
      clientId: env.GOOGLE_CLIENT_ID || "",
      nonce,
      user,
      emailUpdatesAvailable: !!user && isEmailConfigured(env) && permitsEmail(env, user.email),
    };
    return json(body, { setCookies });
  }

  if (m === "POST" && p === "/api/activity") {
    const user = await who(ctx);
    if (user?.session_digest && Date.now() - Date.parse(user.seen || "") >= 60000) {
      await env.DB.prepare(
        "UPDATE shop_sessions SET seen = ?2 WHERE digest = ?1",
      )
        .bind(user.session_digest, new Date().toISOString())
        .run();
    }
    return json({ ok: true });
  }

  if (m === "POST" && p === "/api/logout") {
    if (ctx.cookies.shop) {
      await env.DB.prepare("DELETE FROM shop_sessions WHERE digest = ?1")
        .bind(await sha256Hex(ctx.cookies.shop))
        .run();
    }
    return json({ ok: true }, { setCookies: [clearCookie(req, "shop")] });
  }

  if (m === "POST" && p === "/api/logout-all") {
    const user = await required(ctx);
    await env.DB.prepare("DELETE FROM shop_sessions WHERE customer = ?1")
      .bind(user.id)
      .run();
    return json({ ok: true }, { setCookies: [clearCookie(req, "shop")] });
  }

  if (m === "POST" && p === "/api/email/start") {
    await checkRateLimit(env, req, "otp_start", 10, 600);
    check(isEmailConfigured(env), "Email sign-in is not configured.", 503);
    const body = await readJsonBody(req);
    const email = emailOf(body.email);
    check(permitsEmail(env, email), "Email codes are limited to the test account. Continue with Google.", 403);
    const code = randomOtp6();
    const isLocal = isLocalRequest(ctx);
    const digest = await codeHash(
      authSecretOf(env.AUTH_SECRET, env.ALLOW_DEV_OTP === "true" && isLocal),
      email,
      code,
    );
    const nowIso = new Date().toISOString();
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const minuteAgo = new Date(Date.now() - 60_000).toISOString();

    await env.DB.prepare("DELETE FROM shop_codes WHERE issued < ?1")
      .bind(dayAgo)
      .run();
    const created = await env.DB.prepare(
      `INSERT INTO shop_codes(email, digest, issued, attempts, consumed)
       VALUES(?1, ?2, ?3, 0, 0)
       ON CONFLICT(email) DO UPDATE SET
         digest = excluded.digest, issued = excluded.issued, attempts = 0, consumed = 0
       WHERE shop_codes.issued < ?4
       RETURNING email`,
    )
      .bind(email, digest, nowIso, minuteAgo)
      .first();
    check(created, "Wait one minute before requesting a new code.", 429);

    try {
      await sendCode(env, email, code);
    } catch {
      await env.DB.prepare(
        "DELETE FROM shop_codes WHERE email = ?1 AND digest = ?2",
      )
        .bind(email, digest)
        .run();
      check(false, "Email could not be delivered. Try again.", 503);
    }
    return json(
      env.ALLOW_DEV_OTP === "true" && !env.RESEND_API_KEY && isLocal
        ? { ok: true, devCode: code }
        : { ok: true },
    );
  }

  if (m === "POST" && p === "/api/email/verify") {
    await checkRateLimit(env, req, "otp_verify", 20, 600);
    check(isEmailConfigured(env), "Email sign-in is not configured.", 503);
    const body = await readJsonBody(req);
    const email = emailOf(body.email);
    check(permitsEmail(env, email), "Email codes are limited to the test account. Continue with Google.", 403);
    const code = String(body.code ?? "");
    check(/^\d{6}$/.test(code), "Enter all six digits.");
    const tenMinAgo = new Date(Date.now() - 600_000).toISOString();
    const digest = await codeHash(
      authSecretOf(env.AUTH_SECRET, env.ALLOW_DEV_OTP === "true" && isLocalRequest(ctx)),
      email,
      code,
    );

    const verified = await env.DB.prepare(
      `UPDATE shop_codes
       SET attempts = attempts + 1, consumed = CASE WHEN digest = ?2 THEN 1 ELSE 0 END
       WHERE email = ?1 AND consumed = 0 AND attempts < 5 AND issued > ?3
       RETURNING consumed`,
    )
      .bind(email, digest, tenMinAgo)
      .first<{ consumed: number }>();

    check(
      verified && Number(verified.consumed) === 1,
      "Invalid or expired code. Request a new code if needed.",
      401,
    );
    return createSessionForUser(ctx, email);
  }

  if (m === "POST" && p === "/api/google") {
    await checkRateLimit(env, req, "google_login", 20, 600);
    const body = await readJsonBody(req);
    const credential = String(body.credential ?? "");
    const fail = "Google verification failed. Reload or use an email code.";

    let sub: string;
    let email: string;
    let hd: string | undefined;

    if (
      env.ALLOW_DEV_GOOGLE === "true" &&
      isLocalRequest(ctx) &&
      credential.startsWith("dev:")
    ) {
      // Strictly local Miniflare test shortcut (never enabled in production)
      const [, devSub, devEmail] = credential.split(":");
      check(devSub && devEmail, fail, 401);
      sub = devSub;
      email = emailOf(devEmail);
      hd = "maharaja.test";
    } else {
      check(env.GOOGLE_CLIENT_ID, "Google sign-in is not configured.", 503);
      check(credential && ctx.cookies.googleNonce, fail, 401);
      const payload = await verifyGoogleIdToken(
        credential,
        env.GOOGLE_CLIENT_ID,
      ).catch(() => null);
      check(
        payload?.sub &&
          payload.email_verified === true &&
          payload.nonce === ctx.cookies.googleNonce,
        fail,
        401,
      );
      email = emailOf(payload.email);
      sub = payload.sub;
      hd = payload.hd;
    }

    check(
      email.endsWith("@gmail.com") || hd,
      "For this Google address, please sign in with an email code.",
      403,
    );
    const existing = await env.DB.prepare(
      "SELECT email FROM shop_customers WHERE google_sub = ?1",
    )
      .bind(sub)
      .first<{ email: string }>();
    check(
      !existing || existing.email === email,
      "Google email has changed. Use email verification.",
      403,
    );
    return createSessionForUser(ctx, email, sub, [
      clearCookie(req, "googleNonce"),
    ]);
  }

  return null;
}
