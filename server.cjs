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
const products = require("./public/products.json");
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
function orderLines(items) {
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
async function sendCode(env, email, code) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: "Your Maharaja Masala verification code",
      text:
        "Your code is " +
        code +
        ". It expires in 10 minutes. Do not share this code. If you did not request it, ignore this email.",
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
      !origin.startsWith("https://") ||
      new URL(origin).origin !== origin)
  )
    throw new Error(
      "Production requires PostgreSQL, verified mail, AUTH_SECRET, Google client ID and HTTPS APP_ORIGIN",
    );
  if (db)
    for (const stmt of fs
      .readFileSync(join(__dirname, "schema.sql"), "utf8")
      .split(";"))
      if (stmt.trim()) await db.query(stmt);
  const rows = async (q, params = []) => (await db.query(q, params)).rows;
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
  if (env.TRUST_PROXY_HOPS) {
    const hops = Number(env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 0)
      throw new Error("Invalid proxy count");
    app.getHttpAdapter().getInstance().set("trust proxy", hops);
  }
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
    express.json({ limit: "20kb" }),
    require("cookie-parser")(),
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
  api.post("/enquiries", limit(12), async (req, res) => {
    check(db, "Enquiries are temporarily unavailable.", 503);
    const { requestId, source, category } = req.body;
    const clean = (value) => (typeof value === "string" ? value.trim() : "");
    const name = clean(req.body.name),
      city = clean(req.body.city),
      message = clean(req.body.message);
    const email = emailOf(req.body.email);
    const categories = [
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
    const sid = req.cookies.shop;
    if (!sid || !db) return null;
    const u = await one(
      "SELECT c.*,s.google_login AS via_google FROM shop_sessions s JOIN shop_customers c ON c.id=s.customer WHERE s.digest=$1 AND s.expires>now()",
      [hash(sid)],
    );
    return u;
  }
  async function required(req) {
    const u = await who(req);
    check(u, "Please verify your email or sign in again.", 401);
    return u;
  }
  const publicUser = (u) =>
    u
      ? { email: u.email, profile: u.profile, seller: Boolean(seller(u)) }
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
      "INSERT INTO shop_sessions(digest,customer,expires,google_login) VALUES($1,$2,now()+interval '14 days',$3)",
      [hash(id), user.id, !!sub],
    );
    res.cookie("shop", id, { ...options, maxAge: 14 * 86400000 });
    res.json({ user: publicUser({ ...user, via_google: !!sub }) });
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
      user: publicUser(await who(req)),
    });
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
      `SELECT m.order_id AS id,m.event,m.price,m.tracking,c.email FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id JOIN shop_customers c ON c.id=o.customer WHERE m.order_id=$1 AND m.revision=$2 AND m.delivery<>'Sent'`,
      [id, revision],
    );
    if (!pending) return;
    let delivery = "Sent";
    try {
      await notify(
        env,
        pending.email,
        message(pending, origin),
        "order-" + id + "-" + revision,
      );
    } catch {
      delivery = "Failed";
    }
    await rows(
      "UPDATE shop_updates SET delivery=$3 WHERE order_id=$1 AND revision=$2 AND delivery<>'Sent'",
      [id, revision, delivery],
    );
    return delivery;
  }
  // Write each buyer-visible event in the same statement as the order mutation.
  async function change(sql, params) {
    const result = await one(
      `WITH ${sql.startsWith("placed AS") ? sql : "changed AS (" + sql + ")"}, queued AS (
    INSERT INTO shop_updates(order_id,revision,event,price,tracking)
    SELECT id,revision,event,price,tracking FROM changed WHERE event IS NOT NULL RETURNING revision)
    SELECT id,revision,event FROM changed`,
      params,
    );
    if (result?.event) {
      try {
        await dispatch(result.id, result.revision);
      } catch {
        console.error("Order email pending");
      }
    }
    return result;
  }
  api.get("/orders/:id/invoice", async (req, res) => {
    const u = await required(req);
    check(isId(req.params.id), "Order unavailable.", 404);
    const o = await one(
      "SELECT id,created,contact,lines,price,status FROM shop_orders WHERE id=$1 AND (customer=$2 OR $3::boolean)",
      [req.params.id, u.id, Boolean(seller(u))],
    );
    check(o, "Order unavailable.", 404);
    check(o.price && o.status !== "Cancelled", "Invoice unavailable.", 409);
    invoice(res, o);
  });
  api.post("/orders/cancel", limit(20), async (req, res) => {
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
  api.get("/orders", async (req, res) => {
    const u = await required(req);
    res.json(
      await rows(
        "SELECT id,created,updated,lines,status,price,tracking,contact,cancellation,revision FROM shop_orders WHERE customer=$1 ORDER BY created DESC",
        [u.id],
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
  api.post("/orders", limit(60), async (req, res) => {
    const u = await required(req),
      contact = details(req.body),
      lines = orderLines(req.body.items);
    check(
      isId(req.body.requestId) && normalize(req.body.email) === u.email,
      "Verify your email and try again.",
    );
    const result = await change(
      `placed AS (
 INSERT INTO shop_orders (id,customer,request_id,contact,lines) VALUES ($1,$2,$3,$4,$5)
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

  api.get("/seller/enquiries", async (req, res) => {
    const offset = Number(req.query.offset ?? 0);
    check(
      Number.isSafeInteger(offset) && offset >= 0 && offset <= 10000000,
      "Invalid enquiries page.",
    );
    const records = await rows(
      "SELECT id,source,category,name,city,email,message,created FROM shop_enquiries ORDER BY created DESC,id DESC LIMIT 26 OFFSET $1",
      [offset],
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
  api.get("/seller/orders", async (req, res) =>
    res.json(
      await rows(
        "SELECT o.id,o.created,o.contact,o.lines,o.status,o.price,o.tracking,o.internal_note,o.revision,o.activity,o.cancellation,COALESCE((SELECT jsonb_agg(jsonb_build_object('event',m.event,'delivery',m.delivery,'revision',m.revision) ORDER BY m.revision DESC) FROM shop_updates m WHERE m.order_id=o.id),'[]'::jsonb) AS notices,c.email FROM shop_orders o JOIN shop_customers c ON c.id=o.customer ORDER BY o.created DESC",
      ),
    ),
  );
  api.post("/seller/orders", async (req, res) => {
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
      "SELECT status,price,tracking,cancellation FROM shop_orders WHERE id=$1 AND revision=$2",
      [id, revision],
    );
    check(
      before && before.status !== "Cancelled",
      "Order changed. Reopen the latest version.",
      409,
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
    const event =
      decision === "Decline"
        ? "Cancellation declined"
        : finalStatus !== before.status
          ? finalStatus
          : before.price !== price || before.tracking !== tracking.trim()
            ? "Order updated"
            : null;
    const result = await change(
      `UPDATE shop_orders SET price=$1,status=$2,updated=now(),tracking=$4,internal_note=$5,
 cancellation=$7, revision=revision+1, activity=activity || jsonb_build_array(jsonb_build_object(
 'at',now(),'status',COALESCE($8::text,$2::text),'price',$1::integer,'tracking',$4::text,'note_changed',internal_note<>$5))
 WHERE id=$3 AND revision=$6 RETURNING id,revision,price,tracking,$8::text AS event`,
      [
        price,
        finalStatus,
        id,
        tracking.trim(),
        internal_note.trim(),
        revision,
        cancellation,
        event,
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
    const status = err.clientStatus || err.status || 500;
    res.status(status).json({
      message: err.clientStatus
        ? err.message
        : "Unable to complete this request. Please try again.",
    });
  });
  app.use("/api", api);
  app.useStaticAssets(join(__dirname, "public"), { index: "index.html" });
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
