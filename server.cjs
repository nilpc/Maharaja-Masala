require("reflect-metadata");
const { Module } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { Pool } = require("pg");
const { OAuth2Client } = require("google-auth-library");
const {
  randomUUID,
  randomInt,
  createHash,
  createHmac,
} = require("node:crypto");
const { join } = require("node:path");
const fs = require("node:fs");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { invoice, message, sendUpdate } = require("./order-tools.cjs");
const { operations, migrate, offset } = require("./operations.cjs");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const normalize = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");
function check(
  ok,
  message = "Check your contact details and quantities.",
  status = 400,
) {
  if (!ok) throw Object.assign(new Error(message), { clientStatus: status });
}
function emailOf(raw) {
  const email = normalize(raw);
  check(
    email.length <= 254 && /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(email),
    "Enter a valid email address.",
  );
  return email;
}
function details(body) {
  const { name, phone, street, city, pin } = body;
  check(
    [name, street, city].every(
      (v, i) =>
        typeof v === "string" &&
        v.trim().length >= 2 &&
        v.length <= (i === 1 ? 180 : 80),
    ),
  );
  check(
    typeof phone === "string" &&
      /^[6-9]\d{9}$/.test(phone) &&
      typeof pin === "string" &&
      /^[1-9]\d{5}$/.test(pin),
  );
  return {
    name: name.trim(),
    phone,
    street: street.trim(),
    city: city.trim(),
    pin,
  };
}
function orderLines(items, products) {
  check(
    Array.isArray(items) && items.length > 0 && items.length <= products.length,
  );
  const seen = new Set();
  return items.map((item) => {
    const p = products.find((p) => p.id === item?.id);
    check(
      p &&
        !seen.has(p.id) &&
        Number.isInteger(item.qty) &&
        item.qty >= 1 &&
        item.qty <= 999,
    );
    seen.add(p.id);
    return { id: p.id, name: p.name, size: p.size, qty: item.qty };
  });
}
const isId = (v) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    v,
  );
async function sendCode(env, email, code, purpose) {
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
}
async function build({
  db,
  env = process.env,
  deliver = sendCode,
  notify = sendUpdate,
  google = new OAuth2Client(),
} = {}) {
  const prod = env.NODE_ENV === "production",
    origin = env.APP_ORIGIN || "http://localhost:3000";
  const key = env.AUTH_SECRET || "",
    clientId = env.GOOGLE_CLIENT_ID || "";
  const otp = Boolean(
    db && key.length >= 32 && env.RESEND_API_KEY && env.EMAIL_FROM,
  );
  if (
    prod &&
    (!db ||
      !otp ||
      !clientId ||
      !env.SELLER_GOOGLE_SUB ||
      !origin.startsWith("https://") ||
      new URL(origin).origin !== origin)
  )
    throw new Error(
      "Production requires PostgreSQL, verified mail, AUTH_SECRET, Google client ID and HTTPS APP_ORIGIN",
    );
  if (db) await migrate(db);
  const { transactions, workflow } = require("./cod.cjs"),
    { context, register } = transactions(db);
  const rows = async (q, params = []) =>
    (await (context.getStore()?.client || db).query(q, params)).rows;
  async function paged(req, res, sql, params, slot = 1, size = 50) {
    const fetchPage = () => rows(sql, params);
    let records = await fetchPage();
    if (!records.length && params[slot] > 0) {
      params[slot] = 0;
      records = await fetchPage();
      const last =
        Math.max(
          0,
          Math.ceil(Number(records[0]?.result_count || 0) / size) - 1,
        ) * size;
      if (last) {
        params[slot] = last;
        records = await fetchPage();
      }
    }
    res.set("X-Total-Count", String(records[0]?.result_count || 0));
    res.set("X-Page-Offset", String(params[slot]));
    return records.map(({ result_count, ...row }) => row);
  }
  const one = async (...a) => (await rows(...a))[0];
  const codeHash = (email, code) =>
    createHmac("sha256", key)
      .update(email + "|" + code)
      .digest("hex");
  const options = {
    httpOnly: true,
    secure: prod || origin.startsWith("https:"),
    sameSite: "lax",
    path: "/api",
  };
  const seller = (u) =>
    !!u &&
    env.SELLER_GOOGLE_SUB &&
    u.google_sub === env.SELLER_GOOGLE_SUB &&
    u.via_google;
  class Storefront {}
  Module({})(Storefront);
  const app = await NestFactory.create(Storefront, {
    logger: false,
    bodyParser: false,
  });
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  if (env.TRUST_PROXY_HOPS) {
    const hops = Number(env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 0)
      throw new Error("Invalid proxy count");
    app.getHttpAdapter().getInstance().set("trust proxy", hops);
  }
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy":
        "default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: https://*.googleusercontent.com; script-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com",
    });
    if (prod) res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  });
  const api = express.Router();
  api.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        req.method === "POST" &&
        (!req.is("application/json") || req.headers.origin !== origin)
      )
        return res
          .status(403)
          .json({ message: "Open the configured store address to continue." });
      next();
    },
    require("cookie-parser")(),
    async (req, res, next) => {
      if (req.method === "POST" && req.path === "/seller/catalog") {
        check(seller(await required(req)), "Seller access required.", 403);
        return express.json({ limit: "1450kb" })(req, res, next);
      }
      next();
    },
    express.json({ limit: "32kb" }),
  );
  const limit = (n) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: n,
      standardHeaders: true,
      legacyHeaders: false,
      message: { message: "Too many attempts. Please try again later." },
    });
  const authLimit = limit(40);
  api.use(async (req, res, next) => {
    if (req.method === "POST")
      check(
        req.body && typeof req.body === "object" && !Array.isArray(req.body),
        "Expected a JSON object.",
      );
    if (db && req.method === "POST") {
      if (/^\/(email|google|enquiries)/.test(req.path)) {
        const k = hash(req.ip + "|" + req.path);
        const x = await one(
          "INSERT INTO shop_limits VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN shop_limits.until_at<=now() THEN 1 ELSE shop_limits.hits+1 END,until_at=CASE WHEN shop_limits.until_at<=now() THEN EXCLUDED.until_at ELSE shop_limits.until_at END RETURNING hits",
          [k],
        );
        check(
          x.hits <=
            (req.path === "/email/start"
              ? 8
              : req.path === "/enquiries"
                ? 12
                : 40),
          "Too many attempts. Please wait.",
          429,
        );
      }
    }
    next();
  });
  const post = register(api, required),
    cod = workflow({
      api,
      post,
      one,
      rows,
      check,
      required,
      requirePartner,
      isId,
      change,
      hash,
      codeHash,
      deliver,
      env,
      todayInIndia,
      deliveryWindow,
    });
  const ops = operations({
    paged,
    post,
    api,
    rows,
    one,
    check,
    details,
    who,
    required,
    isId,
    change,
    todayInIndia,
    env,
    db,
  });
  api.post("/enquiries", limit(12), async (req, res) => {
    check(db, "Enquiries are temporarily unavailable.", 503);
    const { requestId, category } = req.body;
    const source =
      category === "Distribution" &&
      ["Wholesale", "Contact"].includes(req.body.source)
        ? "Distributor"
        : req.body.source;
    const clean = (value) => (typeof value === "string" ? value.trim() : "");
    const name = clean(req.body.name),
      city = clean(req.body.city),
      message = clean(req.body.message);
    const email = emailOf(req.body.email);
    const categories = [
      "General",
      "Product information",
      "Retail",
      "Wholesale",
      "Distribution",
      "Delivery",
      "Quality documents",
    ];
    check(
      isId(requestId) &&
        ["Contact", "Distributor", "Wholesale"].includes(source) &&
        categories.includes(category) &&
        (source !== "Distributor" || category === "Distribution") &&
        name.length >= 2 &&
        name.length <= 80 &&
        city.length >= 2 &&
        city.length <= 100 &&
        message.length >= 5 &&
        message.length <= 600 &&
        ![name, city, message].some((value) =>
          value.includes(String.fromCharCode(0)),
        ),
      "Check your name, city and message.",
    );
    const values = [requestId, source, category, name, city, email, message];
    const result = await one(
      "INSERT INTO shop_enquiries (request_id,source,category,name,city,email,message,id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(request_id) DO NOTHING RETURNING id",
      [...values, randomUUID()],
    );
    if (result) return res.status(201).json(result);
    const previous = await one(
      "SELECT id FROM shop_enquiries WHERE request_id=$1 AND source=$2 AND category=$3 AND name=$4 AND city=$5 AND email=$6 AND message=$7",
      values,
    );
    check(previous, "This enquiry changed. Please submit it again.", 409);
    res.json(previous);
  });
  async function who(req) {
    if (req.shopUser) return req.shopUser;
    const sid = req.cookies.shop;
    if (!sid || !db) return null;
    const u = await one(
      "SELECT c.*,s.google_login AS via_google, s.seen,s.started FROM shop_sessions s JOIN shop_customers c ON c.id=s.customer WHERE s.digest=$1 AND s.expires>now()",
      [hash(sid)],
    );
    if (u?.via_google && (seller(u) || (await isPartner(u)))) {
      if (
        Date.now() - new Date(u.seen) > 1800000 ||
        Date.now() - new Date(u.started) > 43200000
      ) {
        await rows("DELETE FROM shop_sessions WHERE digest=$1", [hash(sid)]);
        return null;
      }
      if (req.method === "POST" || req.path === "/session")
        await rows("UPDATE shop_sessions SET seen=now() WHERE digest=$1", [
          hash(sid),
        ]);
    }
    req.shopUser = u;
    return u;
  }
  async function required(req) {
    const u = await who(req);
    check(u, "Please verify your email or sign in again.", 401);
    return u;
  }
  async function isPartner(u) {
    return !!(
      u?.via_google &&
      (await one(
        "SELECT customer_id FROM shop_delivery_partners WHERE customer_id=$1 AND active",
        [u.id],
      ))
    );
  }
  async function requirePartner(req) {
    const user = await required(req);
    check(await isPartner(user), "Delivery partner access required.", 403);
    return user;
  }
  const publicUser = async (u) =>
    u
      ? {
          email: u.email,
          profile: u.profile,
          seller: Boolean(seller(u)),
          deliveryPartner: await isPartner(u),
        }
      : null;
  async function login(req, res, email, sub = null) {
    const user = await one(
      `INSERT INTO shop_customers(id,email,google_sub) VALUES($1,$2,$3)
 ON CONFLICT(email) DO UPDATE SET google_sub=COALESCE(shop_customers.google_sub,EXCLUDED.google_sub)
 WHERE EXCLUDED.google_sub IS NULL OR shop_customers.google_sub IS NULL OR shop_customers.google_sub=EXCLUDED.google_sub
 RETURNING *`,
      [randomUUID(), email, sub],
    );
    check(user, "Please sign in by email.", 403);
    const id = randomUUID();
    await rows("DELETE FROM shop_sessions WHERE expires<=now() OR digest=$1", [
      hash(req.cookies.shop || ""),
    ]);
    await rows(
      "INSERT INTO shop_sessions(digest,customer,expires,google_login,device) VALUES($1,$2,now()+interval '14 days',$3,$4)",
      [
        hash(id),
        user.id,
        !!sub,
        String(req.headers["user-agent"] || "Unknown device").slice(0, 180),
      ],
    );
    res.cookie("shop", id, { ...options, maxAge: 14 * 86400000 });
    res.json({ user: await publicUser({ ...user, via_google: !!sub }) });
  }
  api.get("/session", async (req, res) => {
    const nonce = isId(req.cookies.googleNonce)
      ? req.cookies.googleNonce
      : randomUUID();
    if (db && clientId)
      res.cookie("googleNonce", nonce, { ...options, maxAge: 3600000 });
    res.json({
      enabled: !!db,
      emailLogin: otp,
      clientId: db ? clientId : "",
      nonce,
      user: await publicUser(await who(req)),
    });
  });
  api.post("/activity", limit(40), async (req, res) => {
    await required(req);
    res.json({ ok: true });
  });
  api.post("/logout", async (req, res) => {
    if (db && req.cookies.shop)
      await rows("DELETE FROM shop_sessions WHERE digest=$1", [
        hash(req.cookies.shop),
      ]);
    res.clearCookie("shop", options);
    res.json({ ok: true });
  });
  api.post("/email/start", limit(8), async (req, res) => {
    check(otp, "Email sign-in is not configured.", 503);
    const email = emailOf(req.body.email),
      code = String(randomInt(100000, 1000000)),
      digest = codeHash(email, code);
    await rows("DELETE FROM shop_codes WHERE issued < now()-interval '1 day'");
    const created = await one(
      `INSERT INTO shop_codes(email,digest) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET digest=EXCLUDED.digest,issued=now(),attempts=0,consumed=false WHERE shop_codes.issued < now()-interval '60 seconds' RETURNING email`,
      [email, digest],
    );
    check(created, "Wait one minute before requesting a new code.", 429);
    try {
      await deliver(env, email, code);
    } catch {
      await rows("DELETE FROM shop_codes WHERE email=$1 AND digest=$2", [
        email,
        digest,
      ]);
      check(false, "Email could not be delivered. Try again.", 503);
    }
    res.json({ ok: true });
  });
  api.post("/email/verify", authLimit, async (req, res) => {
    check(otp, "Email sign-in is not configured.", 503);
    const email = emailOf(req.body.email),
      code = req.body.code;
    check(
      typeof code === "string" && /^\d{6}$/.test(code),
      "Enter all six digits.",
    );
    const verified = await one(
      `UPDATE shop_codes SET attempts=attempts+1,consumed=(digest=$2) WHERE email=$1 AND NOT consumed AND attempts<5 AND issued>now()-interval '10 minutes' RETURNING consumed`,
      [email, codeHash(email, code)],
    );
    check(
      verified?.consumed,
      "Invalid or expired code. Request a new code if needed.",
      401,
    );
    await login(req, res, email);
  });
  api.post("/google", authLimit, async (req, res) => {
    check(db && clientId, "Google sign-in is not configured.", 503);
    const fail = "Google verification failed. Reload or use an email code.";
    check(
      typeof req.body.credential === "string" && req.cookies.googleNonce,
      fail,
      401,
    );
    const ticket = await google
      .verifyIdToken({ idToken: req.body.credential, audience: clientId })
      .catch(() => null);
    const p = ticket?.getPayload();
    check(
      p?.sub &&
        p.email_verified === true &&
        p.nonce === req.cookies.googleNonce,
      fail,
      401,
    );
    const email = emailOf(p.email);
    check(
      email.endsWith("@gmail.com") || p.hd,
      "For this Google address, please sign in with an email code.",
      403,
    );
    const existing = await one(
      "SELECT email FROM shop_customers WHERE google_sub=$1",
      [p.sub],
    );
    check(
      !existing || existing.email === email,
      "Google email has changed. Use email verification.",
      403,
    );
    res.clearCookie("googleNonce", options);
    await login(req, res, email, p.sub);
  });

  async function dispatch(id, revision) {
    const pending = await one(
      `SELECT m.order_id AS id,m.event,m.price,m.tracking,m.delivery_details,c.email,c.preferences,o.challenge,o.valid_until,o.revision AS current_rev,o.status,o.cancellation,(o.quote_window=m.delivery_details->'window') AS current_quote FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id JOIN shop_customers c ON c.id=o.customer WHERE m.order_id=$1 AND m.revision=$2 AND m.delivery NOT IN ('Sent','Skipped')`,
      [id, revision],
    );
    if (!pending) return;
    let delivery = "Sent";
    try {
      const obsoleteOffer =
        ["Priced", "Quote expires soon", "Quote revised"].includes(
          pending.event,
        ) &&
        (pending.status !== "Priced" ||
          pending.cancellation === "Requested" ||
          pending.current_quote === false ||
          pending.delivery_details?.window?.expiry < todayInIndia());
      const body = message(pending, origin);
      const handover =
        pending.event === "Out for delivery" ||
        pending.event === "New delivery code";
      if (
        handover &&
        pending.challenge &&
        new Date(pending.valid_until) > Date.now() &&
        pending.delivery_details?.challenge === pending.challenge
      )
        body.text +=
          "\n\nDelivery code: " +
          ops.code(id, pending.challenge) +
          " (valid for 30 minutes). Only share at handover. Never share a login code.";
      if (
        !obsoleteOffer &&
        (!handover ||
          (pending.challenge &&
            new Date(pending.valid_until) > Date.now() &&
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
      )
        await notify(env, pending.email, body, "order-" + id + "-" + revision);
      else delivery = "Skipped";
    } catch {
      delivery = "Failed";
    }
    await rows(
      "UPDATE shop_updates SET delivery=$3,attempts=attempts+1,due=now()+interval '2 minutes'*(attempts+1) WHERE order_id=$1 AND revision=$2 AND delivery NOT IN ('Sent','Skipped')",
      [id, revision, delivery],
    );
    return delivery;
  }
  if (db) {
    const worker = setInterval(async () => {
      try {
        for (const x of await cod.remind())
          await dispatch(x.order_id, x.revision);
        const due = await rows(
          "UPDATE shop_updates SET due=now()+interval '5 minutes' WHERE (order_id,revision) IN (SELECT order_id,revision FROM shop_updates WHERE due<now() AND created<now()-interval '1 minute' AND created>now()-interval '23 hours' AND delivery NOT IN ('Sent','Skipped') AND attempts<6 ORDER BY due LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING order_id,revision",
        );
        for (const x of due) await dispatch(x.order_id, x.revision);
        await rows("DELETE FROM shop_limits WHERE until_at<now()");
      } catch {
        console.error("Mail worker unavailable");
      }
    }, 60000);
    worker.unref();
    app.getHttpServer().once("close", () => clearInterval(worker));
  }
  // Write each buyer-visible event in the same statement as the order mutation.
  async function change(sql, params) {
    const result = await one(
      `WITH ${sql.startsWith("placed AS") ? sql : "changed AS (" + sql + ")"}, queued AS (
    INSERT INTO shop_updates(order_id,revision,event,price,tracking,delivery_details)
    SELECT id,revision,event,price,tracking,to_jsonb(changed)->'delivery_details' FROM changed WHERE event IS NOT NULL RETURNING revision)
    SELECT id,revision,event FROM changed`,
      params,
    );
    if (result?.event)
      context.getStore().after.push(async () => {
        try {
          await dispatch(result.id, result.revision);
        } catch {
          console.error("Order email pending");
        }
      });
    return result;
  }
  api.get("/orders/:id/invoice", async (req, res) => {
    const u = await required(req);
    check(isId(req.params.id), "Order unavailable.", 404);
    const o = await one(
      "SELECT id,created,contact,lines,price,status,payments,quote_window,quotes FROM shop_orders WHERE id=$1 AND (customer=$2 OR $3::boolean)",
      [req.params.id, u.id, Boolean(seller(u))],
    );
    check(o, "Order unavailable.", 404);
    if (req.query.version) {
      const n = Number(req.query.version);
      check(
        Number.isInteger(n) && n > 0 && o.quotes[n - 1] && !req.query.receipt,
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
      o.version || req.query.receipt || (o.price && o.status !== "Cancelled"),
      "Invoice unavailable.",
      409,
    );
    if (req.query.receipt) {
      o.receipt = o.payments.find(
        (p) =>
          p.receipt === req.query.receipt &&
          !["Refund pending", "Refund approved", "Settled"].includes(p.kind),
      );
      check(o.receipt, "Receipt unavailable.", 404);
    }
    o.confirmation =
      !o.version &&
      req.query.confirm === "1" &&
      ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(o.status);
    invoice(res, o);
  });
  post("/orders/cancel", limit(20), async (req, res) => {
    const u = await required(req),
      { id, revision } = req.body;
    check(
      isId(id) &&
        Number.isInteger(revision) &&
        revision >= 0 &&
        revision < 2147483647,
    );
    const result = await change(
      `UPDATE shop_orders SET cancellation='Requested',updated=now(),revision=revision+1,
    activity=activity||jsonb_build_array(jsonb_build_object('at',now(),'status','Cancellation requested'))
    WHERE id=$1 AND customer=$2 AND revision=$3 AND cancellation='' AND status IN ('Received','Reviewing','Priced','Confirmed')
    RETURNING id,revision,price,tracking,'Cancellation requested'::text AS event`,
      [id, u.id, revision],
    );
    check(result, "Cancellation unavailable. Refresh your orders.", 409);
    res.json(result);
  });

  function checkOrderVersion(id, revision) {
    check(
      isId(id) &&
        Number.isInteger(revision) &&
        revision >= 0 &&
        revision < 2147483647,
      "Invalid order version.",
    );
  }
  function todayInIndia() {
    return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  }
  function deliveryWindow({ from, to }) {
    const valid = (value) =>
      typeof value === "string" &&
      /^2[0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value;
    check(
      valid(from) && valid(to) && from <= to && to >= todayInIndia(),
      "Enter a valid current or future delivery window.",
    );
    return { from, to };
  }
  post("/orders/accept", limit(20), async (req, res) => {
    const buyer = await required(req);
    const { id, revision } = req.body;
    checkOrderVersion(id, revision);
    const result = await change(
      `UPDATE shop_orders SET status='Confirmed',revision=revision+1,updated=now(),
      activity=activity||jsonb_build_array(jsonb_build_object('status','Quote accepted','at',now()))
      WHERE id=$1 AND customer=$2 AND revision=$3 AND status='Priced' AND manual_workflow
        AND price IS NOT NULL AND cancellation<>'Requested' AND COALESCE(quote_window->>'expiry',quote_window->>'to')>=$4
      RETURNING id,revision,price,tracking,'Quote accepted'::text AS event,jsonb_build_object('window',quote_window) AS delivery_details`,
      [id, buyer.id, revision, todayInIndia()],
    );
    check(
      result,
      "This quote changed or expired. Refresh and review the latest quote.",
      409,
    );
    res.json(result);
  });
  api.get("/orders", async (req, res) => {
    const size = req.query.limit === "8" ? 8 : 50;
    const u = await required(req);
    res.json(
      await paged(
        req,
        res,
        "SELECT count(*) OVER() AS result_count,id,quotes,discussion,reschedule,payments,created,updated,lines,status,price,tracking,contact,cancellation,revision,mock_shipment,manual_workflow,quote_window,manual_shipment,(SELECT jsonb_agg(jsonb_build_object('label',u.event,'at',u.created) ORDER BY u.revision DESC) FROM shop_updates u WHERE u.order_id=shop_orders.id) AS timeline FROM shop_orders WHERE customer=$1 AND lower(id::text||lines::text||status||to_char(created,'YYYY-MM-DD')) LIKE $2 ORDER BY created DESC,id LIMIT " +
          size +
          " OFFSET $3",
        [
          u.id,
          "%" +
            String(req.query.q || "")
              .toLowerCase()
              .replace(/^mm-/, "") +
            "%",
          offset(req),
        ],
        2,
        size,
      ),
    );
  });
  api.post("/profile", async (req, res) => {
    const u = await required(req),
      profile = details(req.body);
    await rows("UPDATE shop_customers SET profile=$1 WHERE id=$2", [
      JSON.stringify(profile),
      u.id,
    ]);
    res.json(profile);
  });
  post("/orders", limit(60), async (req, res) => {
    const u = await required(req),
      contact = details(req.body),
      lines = orderLines(req.body.items, await ops.catalog());
    check(
      isId(req.body.requestId) && normalize(req.body.email) === u.email,
      "Verify your email and try again.",
    );
    const result = await change(
      `placed AS (
 INSERT INTO shop_orders (id,customer,request_id,contact,lines,manual_workflow) VALUES ($1,$2,$3,$4,$5,true)
 ON CONFLICT(customer,request_id) DO NOTHING RETURNING id,customer,contact), changed AS (
 UPDATE shop_customers c SET profile=p.contact FROM placed p WHERE c.id=p.customer RETURNING p.id,0 AS revision, NULL::integer AS price,''::text AS tracking,'Received'::text AS event)`,
      [
        randomUUID(),
        u.id,
        req.body.requestId,
        JSON.stringify(contact),
        JSON.stringify(lines),
      ],
    );
    if (result) return res.status(201).json({ id: result.id });
    const previous = await one(
      "SELECT id FROM shop_orders WHERE customer=$1 AND request_id=$2 AND contact=$3::jsonb AND lines=$4::jsonb",
      [
        u.id,
        req.body.requestId,
        JSON.stringify(contact),
        JSON.stringify(lines),
      ],
    );
    check(
      previous,
      "This request changed. Refresh your history before trying again.",
      409,
    );
    res.json(previous);
  });
  api.use("/seller", async (req, res, next) => {
    check(seller(await required(req)), "Seller access required.", 403);
    next();
  });

  require("./reports.cjs")(api, one, check);
  ops.sellerRoutes();
  cod.sellerRoutes();
  api.get("/seller/enquiries", async (req, res) => {
    const offset = Number(req.query.offset ?? 0);
    check(
      Number.isSafeInteger(offset) && offset >= 0 && offset <= 10000000,
      "Invalid enquiries page.",
    );
    const records = await paged(
      req,
      res,
      "SELECT count(*) OVER() AS result_count,id,source,category,name,city,email,message,created,stage,memo,to_char(followup,'YYYY-MM-DD') AS followup FROM shop_enquiries WHERE lower(name||email||city||message||source||stage||category) LIKE $2 ORDER BY created DESC,id DESC LIMIT 26 OFFSET $1",
      [offset, "%" + String(req.query.q || "").toLowerCase() + "%"],
      0,
      25,
    );
    res.json({ enquiries: records.slice(0, 25), more: records.length > 25 });
  });
  api.post("/seller/retry", limit(20), async (req, res) => {
    const { id, revision } = req.body;
    check(
      isId(id) &&
        Number.isInteger(revision) &&
        revision >= 0 &&
        revision < 2147483647,
    );
    const delivery = await dispatch(id, revision);
    check(delivery, "Notification already sent or unavailable.", 409);
    res.json({ delivery });
  });
  api.get("/seller/orders", async (req, res) => {
    const search =
      "%" +
      String(req.query.q || "")
        .toLowerCase()
        .replace(/^mm-/, "") +
      "%";
    const status = String(req.query.status || "");
    const scope =
      "FROM shop_orders o JOIN shop_customers c ON c.id=o.customer WHERE lower(o.id::text||o.status||o.contact::text||o.lines::text||c.email) LIKE $1 AND ($3='' OR o.status=$3 OR ($3='requests' AND o.cancellation='Requested') OR ($3='active' AND o.status NOT IN ('Delivered','Closed','Cancelled')))";
    const items = await paged(
      req,
      res,
      "SELECT count(*) OVER() AS result_count,o.id,o.quotes,o.discussion,o.reschedule,o.payments,o.created,o.contact,o.lines,o.status,o.price,o.tracking,o.internal_note,o.revision,o.activity,o.cancellation,o.mock_shipment,o.manual_workflow,o.quote_window,o.manual_shipment,COALESCE((SELECT jsonb_agg(jsonb_build_object('event',m.event,'delivery',m.delivery,'revision',m.revision) ORDER BY m.revision DESC) FROM shop_updates m WHERE m.order_id=o.id),'[]'::jsonb) AS notices,c.email " +
        scope +
        " ORDER BY o.created " +
        (req.query.sort === "oldest" ? "ASC" : "DESC") +
        ",o.id LIMIT 50 OFFSET $2",
      [search, offset(req), status],
    );
    if (req.query.summary !== "1") return res.json(items);
    const days = [7, 30].includes(Number(req.query.days))
      ? Number(req.query.days)
      : 0;
    const summary = await one(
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
    res.json({ items, summary });
  });
  api.get("/partner/notifications", async (req, res) => {
    const u = await requirePartner(req);
    res.json(
      await rows(
        "SELECT id AS order_id,updated AS created,manual_shipment->>'status' AS event FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL ORDER BY updated DESC LIMIT 50",
        [u.id],
      ),
    );
  });
  api.get("/seller/notifications", async (req, res) =>
    res.json(
      await rows(
        "SELECT order_id,event,created FROM shop_updates UNION ALL SELECT id AS order_id,source||' enquiry' AS event,created FROM shop_enquiries ORDER BY created DESC LIMIT 50",
      ),
    ),
  );
  api.get("/changes", async (req, res) => {
    const u = await required(req);
    const scope = req.query.scope;
    let clause = "customer=$1";
    if (scope === "admin") {
      check(seller(u), "Seller access required.", 403);
      clause = "true";
    }
    if (scope === "partner") {
      await requirePartner(req);
      clause = "delivery_partner=$1";
    }
    const stamp = await one(
      "SELECT max(updated) AS latest,count(*) AS total FROM shop_orders WHERE " +
        clause,
      scope === "admin" ? [] : [u.id],
    );
    res.json(stamp);
  });
  api.get("/partner/deliveries", async (req, res) => {
    const partner = await requirePartner(req);
    res.json(
      await paged(
        req,
        res,
        `SELECT count(*) OVER() AS result_count,id,revision,status,manual_shipment,reschedule,price AS cod_amount,payments->-1->>'kind' AS cash_status,
        CASE WHEN status IN ('Confirmed','Dispatched') AND manual_shipment->>'status' NOT IN ('Rejected','Assigned','Returning') THEN contact - 'phone' END AS contact
      FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL
        AND status IN ('Confirmed','Dispatched','Delivered','Closed')
      AND ($3='' OR manual_shipment->>'status'=$3)
      AND ($4='' OR coalesce(manual_shipment->>'priority','Standard')=$4)
      AND ($5='' OR ($5>=manual_shipment->'window'->>'from' AND $5<=manual_shipment->'window'->>'to'))
      ORDER BY CASE WHEN status IN ('Confirmed','Dispatched') THEN 0 ELSE 1 END,CASE WHEN manual_shipment->>'priority'='Urgent' THEN 0 ELSE 1 END,manual_shipment->'window'->>'from',updated DESC,id LIMIT ${req.query.limit === "8" ? 8 : 50} OFFSET $2`,
        [
          partner.id,
          offset(req),
          String(req.query.status || ""),
          String(req.query.priority || ""),
          String(req.query.date || ""),
        ],
        1,
        req.query.limit === "8" ? 8 : 50,
      ),
    );
  });
  post("/partner/deliveries", async (req, res) => {
    const partner = await requirePartner(req);
    return updateDelivery(req, res, partner.id);
  });
  api.get("/seller/delivery-partners", async (req, res) => {
    res.json(
      await rows(
        "SELECT p.customer_id AS id,p.name,p.business_phone,c.email,p.active,p.available FROM shop_delivery_partners p JOIN shop_customers c ON c.id=p.customer_id ORDER BY p.name,c.email",
      ),
    );
  });
  post("/seller/delivery-partners", async (req, res) => {
    const email = emailOf(req.body.email);
    const { name, businessPhone } = req.body;
    check(
      typeof name === "string" &&
        name.trim().length >= 2 &&
        name.length <= 80 &&
        typeof businessPhone === "string" &&
        /^\+?[0-9]{7,15}$/.test(businessPhone),
      "Enter a name and an approved business dispatch number.",
    );
    const entry = await one(
      `INSERT INTO shop_delivery_partners(customer_id,name,business_phone)
      SELECT id,$2,$3 FROM shop_customers WHERE email=$1 AND google_sub IS NOT NULL
        AND google_sub IS DISTINCT FROM $4
      ON CONFLICT(customer_id) DO UPDATE SET name=EXCLUDED.name,business_phone=EXCLUDED.business_phone,active=true
      RETURNING customer_id AS id`,
      [email, name.trim(), businessPhone, env.SELLER_GOOGLE_SUB || null],
    );
    check(
      entry,
      "Use a verified Google account that has signed in to the store.",
      409,
    );
    res.json(entry);
  });
  post("/seller/delivery-partners/disable", async (req, res) => {
    const { id } = req.body;
    check(isId(id), "Invalid delivery partner.");
    const entry = await one(
      "UPDATE shop_delivery_partners SET active=false WHERE customer_id=$1 RETURNING customer_id AS id",
      [id],
    );
    check(entry, "Delivery partner unavailable.", 404);
    res.json(entry);
  });
  post("/seller/manual-delivery", (req, res) => updateDelivery(req, res));
  async function updateDelivery(req, res, partnerId = null) {
    const { id, revision, action } = req.body;
    checkOrderVersion(id, revision);
    const order = await one(
      "SELECT customer,price,payments,reschedule,status,cancellation,manual_workflow,manual_shipment,quote_window,delivery_partner FROM shop_orders WHERE id=$1 AND revision=$2 AND ($3::uuid IS NULL OR delivery_partner=$3)",
      [id, revision, partnerId],
    );
    check(
      order?.manual_workflow && order.cancellation !== "Requested",
      "This delivery cannot be updated. Reopen the order.",
      409,
    );
    const previous = order.manual_shipment;
    const steps = {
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
        : !["accept", "reject", "deliver", "requestException"].includes(action),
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

    if (action === "accept" && previous?.acceptBy)
      check(
        Date.parse(previous.acceptBy) >= Date.now(),
        "This assignment expired.",
        409,
      );
    if (action === "renew") {
      const allowed = await one(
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
    if (action === "reassign")
      check(
        previous &&
          !["Exception requested", "Returning"].includes(previous.status) &&
          ["Confirmed", "Dispatched"].includes(order.status) &&
          String(req.body.partnerAccount).toLowerCase() !== assigned,
        "Choose another active partner.",
      );
    if (action === "assign" || action === "reassign") {
      const { partnerAccount, reference = "", url = "" } = req.body;
      check(
        isId(partnerAccount) && partnerAccount.toLowerCase() !== order.customer,
        "Select a delivery partner other than the buyer.",
      );
      const team = await one(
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
        let parsed;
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
        priority: req.body.priority === "Urgent" ? "Urgent" : "Standard",
        businessPhone: team.business_phone,
        reference: reference.trim(),
        url: trackingUrl,
        window: { from: order.quote_window.from, to: order.quote_window.to },
        events: previous?.events || [],
      };
    }
    let reason = null;
    const actor = await required(req);
    let proof = null,
      entry = [];
    if (
      ["reject", "requestException", "denyException", "return"].includes(action)
    )
      reason = cod.clean(req.body.note, 5);
    if (["deliver", "requestException"].includes(action)) {
      check(
        order.price > 0 &&
          !order.payments.length &&
          Number(req.body.cash) === order.price &&
          (!req.body.method || req.body.method === "COD"),
        "Confirm full cash collection.",
        409,
      );
      const recipient = cod.clean(req.body.recipient, 2);
      if (shipment.window.from > todayInIndia()) cod.clean(req.body.early, 5);
      if (action === "deliver") {
        try {
          proof = await ops.proof(req, order, partnerId);
        } catch (rejection) {
          if (rejection.clientStatus === 409) return { rejection };
          throw rejection;
        }
      } else
        shipment.exception = {
          recipient,
          reason,
          at: new Date().toISOString(),
        };
      shipment.recipient = recipient;
    }
    if (action === "approveException") {
      check(
        shipment.exception && !order.payments.length,
        "Review the partner request.",
        409,
      );
      cod.clean(req.body.note, 10);
      const rejection = await cod.approve(req, action);
      if (rejection) return { rejection };
      proof = "Seller approved exception";
    }
    if (next === "Delivered")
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
      reason = req.body.reason;
      check(
        [
          "Recipient unavailable",
          "Address needs clarification",
          "Access restricted",
          "Partner delayed",
        ].includes(reason),
        "Choose a reason for the failed attempt.",
      );
    }
    if (["out", "retry", "retryOut"].includes(action))
      shipment = { ...shipment, window: deliveryWindow(req.body) };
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
    const result = await change(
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
        !!partnerId || action === "assign" || action === "reassign",
        challenge,
        actor.email,
        [req.body.early, !partnerId && req.body.exception, req.body.note]
          .filter(Boolean)
          .join(" ")
          .slice(0, 500),
        JSON.stringify(entry),
        entry[0]?.receipt || null,
      ],
    );
    check(result, "Delivery changed. Reopen the order.", 409);
    res.json(partnerId ? { id: result.id, revision: result.revision } : result);
  }

  post("/seller/orders", async (req, res) => {
    const { id, status, price, tracking, internal_note, revision } = req.body;
    check(
      Number.isSafeInteger(revision) &&
        revision >= 0 &&
        revision < 2147483647 &&
        typeof tracking === "string" &&
        tracking.length <= 150 &&
        typeof internal_note === "string" &&
        internal_note.length <= 1500,
      "Check the tracking details and note.",
    );
    check(
      isId(id) &&
        [
          "Received",
          "Reviewing",
          "Priced",
          "Confirmed",
          "Dispatched",
          "Delivered",
          "Closed",
        ].includes(status) &&
        (price === null ||
          (Number.isInteger(price) && price > 0 && price < 1000000000)) &&
        (status !== "Priced" || price !== null),
      "Check price and status.",
    );
    const before = await one(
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
    const decision = req.body.decision || "";
    const pending = before.cancellation === "Requested";
    check(
      pending
        ? ["Approve", "Decline"].includes(decision) && status === before.status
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
      const allowed = {
        Received: ["Received", "Reviewing", "Priced"],
        Reviewing: ["Reviewing", "Priced"],
        Priced: ["Priced"],
        Confirmed: ["Confirmed"],
        Dispatched: ["Dispatched"],
        Delivered: ["Delivered", "Closed"],
        Closed: ["Closed"],
      };
      check(
        allowed[before.status]?.includes(status) &&
          tracking.trim() === before.tracking,
        "Use customer acceptance and the delivery controls to advance this order.",
      );
      if (status === "Priced" && !pending) {
        window = ops.quote(req.body, before.lines, deliveryWindow(req.body));
        check(
          req.body.stockChecked === true,
          "Confirm availability before sending the quote.",
        );
      }
      if (
        ["Confirmed", "Dispatched", "Delivered", "Closed"].includes(
          before.status,
        )
      ) {
        check(price === before.price, "An accepted quote cannot be repriced.");
      }
    }
    if (
      before.manual_workflow &&
      (pending || ["Received", "Reviewing"].includes(status))
    )
      check(price === before.price, "Use a priced quote to change the total.");
    const windowChanged =
      !require("node:util").isDeepStrictEqual(window, before.quote_window) ||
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
    const result = await change(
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
    res.json(result);
  });
  api.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed" || err.type === "entity.too.large")
      return res.status(err.status).json({
        message:
          err.status === 413
            ? "Request too large. Reduce the upload size."
            : "Invalid JSON request.",
      });
    if (!err.clientStatus && !err.status)
      console.error(
        JSON.stringify({
          event: "api_error",
          path: req.path,
          code: err.code || "unknown",
        }),
      );
    if (["40001", "40P01", "55P03", "23505"].includes(err.code))
      return res.status(409).json({
        message:
          "Another update is in progress. Refresh the latest record before retrying.",
      });
    if (
      ["08006", "08003", "ECONNRESET", "ETIMEDOUT", "57P01"].includes(err.code)
    )
      return res.status(503).json({
        message:
          "Connection interrupted. Check the latest order and cash records before retrying.",
      });
    const status = err.clientStatus || err.status || 500;
    res.status(status).json({
      message: err.clientStatus
        ? err.message
        : "Unable to complete this request. Please try again.",
    });
  });
  app.use("/api", api);
  require("./pages.cjs")(app, ops, origin, prod, one);
  app.useStaticAssets(join(__dirname, "public"), {
    index: "index.html",
    setHeaders: (res, file) => {
      if (/\.(webp|woff2|mp4|svg)$/.test(file))
        res.set(
          "Cache-Control",
          "public, max-age=86400, stale-while-revalidate=604800",
        );
    },
  });
  return app;
}
module.exports = { build };
if (require.main === module) {
  if (fs.existsSync(".env")) process.loadEnvFile();
  const db = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        connectionTimeoutMillis: 7000,
      })
    : null;
  db?.on("error", () => console.error("Database connection interrupted"));
  build({ db })
    .then((app) =>
      app.listen(
        Number(process.env.PORT || 3000),
        process.env.HOST || "127.0.0.1",
      ),
    )
    .catch((e) => {
      console.error(
        "Cannot start store. Check database and account configuration.",
        e.code || "",
      );
      process.exitCode = 1;
    });
}
