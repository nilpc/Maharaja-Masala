const http = require("node:http");
const { Pool } = require("pg");
const { OAuth2Client } = require("google-auth-library");
const { randomUUID } = require("node:crypto");
const { join } = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const fs = require("node:fs");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { createCompression } = require("./compression.cjs");
const { mountPages, computeAssetVersion } = require("./pages.cjs");
const { invoice, message, sendUpdate } = require("./order-tools.cjs");
const { operations, migrate, offset } = require("./operations.cjs");
const {
  hash,
  normalize,
  check,
  emailOf,
  details,
  orderLines,
  isId,
  checkOrderVersion,
  todayInIndia,
  deliveryWindow,
  likePattern,
  sendCode,
} = require("./validation.cjs");
const { createAuth } = require("./auth.cjs");
const { createDelivery } = require("./delivery.cjs");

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
  const auth = createAuth({
    db,
    env,
    one,
    rows,
    deliver,
    google,
    prod,
    origin,
    key,
    clientId,
    otp,
  });
  const expressApp = express();
  expressApp.disable("x-powered-by");
  if (env.TRUST_PROXY_HOPS) {
    const hops = Number(env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 0)
      throw new Error("Invalid proxy count");
    expressApp.set("trust proxy", hops);
  }
  const server = http.createServer(expressApp);
  const app = {
    use: (...args) => expressApp.use(...args),
    init: async () => app,
    getHttpAdapter: () => ({ getInstance: () => expressApp }),
    getHttpServer: () => server,
    listen: (port, host = "127.0.0.1") =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          resolve(server);
        });
      }),
    getUrl: async () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") return origin;
      const host =
        addr.address === "::" || addr.address === "0.0.0.0"
          ? "127.0.0.1"
          : addr.address;
      return `http://${host.includes(":") ? `[${host}]` : host}:${addr.port}`;
    },
    close: async () => {
      if (!server.listening) return;
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections?.();
      });
    },
  };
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
  app.use(createCompression());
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
        check(
          auth.seller(await auth.required(req)),
          "Seller access required.",
          403,
        );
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
  auth.routes(api, { limit, authLimit });
  const post = register(api, auth.required),
    cod = workflow({
      api,
      post,
      one,
      rows,
      check,
      required: auth.required,
      requirePartner: auth.requirePartner,
      isId,
      change,
      hash,
      codeHash: auth.codeHash,
      deliver,
      env,
      todayInIndia,
      deliveryWindow,
      limit,
    });
  const ops = operations({
    paged,
    post,
    api,
    rows,
    one,
    check,
    details,
    who: auth.who,
    required: auth.required,
    isId,
    change,
    todayInIndia,
    env,
    db,
    cookieOptions: auth.cookieOptions,
    seller: auth.seller,
    limit,
  });
  const delivery = createDelivery({
    api,
    post,
    one,
    rows,
    required: auth.required,
    requirePartner: auth.requirePartner,
    change,
    ops,
    cod,
    env,
    paged,
    offset,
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

  async function dispatch(id, revision) {
    const pending = await one(
      `SELECT m.order_id AS id,m.event,m.price,m.tracking,m.delivery_details,c.email,c.preferences,o.challenge,o.valid_until,o.revision AS current_rev,o.status,o.cancellation,(o.quote_window=m.delivery_details->'window') AS current_quote FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id JOIN shop_customers c ON c.id=o.customer WHERE m.order_id=$1 AND m.revision=$2 AND m.delivery NOT IN ('Sent','Skipped')`,
      [id, revision],
    );
    if (!pending) return;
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
      else deliveryStatus = "Skipped";
    } catch {
      deliveryStatus = "Failed";
    }
    await rows(
      "UPDATE shop_updates SET delivery=$3,attempts=attempts+1,due=now()+interval '2 minutes'*(attempts+1) WHERE order_id=$1 AND revision=$2 AND delivery NOT IN ('Sent','Skipped')",
      [id, revision, deliveryStatus],
    );
    return deliveryStatus;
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
    const u = await auth.required(req);
    check(isId(req.params.id), "Order unavailable.", 404);
    const o = await one(
      "SELECT id,created,contact,lines,price,status,payments,quote_window,quotes FROM shop_orders WHERE id=$1 AND (customer=$2 OR $3::boolean)",
      [req.params.id, u.id, Boolean(auth.seller(u))],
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
    const u = await auth.required(req),
      { id, revision } = req.body;
    checkOrderVersion(id, revision);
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
  post("/orders/accept", limit(20), async (req, res) => {
    const buyer = await auth.required(req);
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
    const u = await auth.required(req);
    res.json(
      await paged(
        req,
        res,
        "SELECT count(*) OVER() AS result_count,id,quotes,discussion,reschedule,payments,created,updated,lines,status,price,tracking,contact,cancellation,revision,mock_shipment,manual_workflow,quote_window,manual_shipment,(SELECT jsonb_agg(jsonb_build_object('label',u.event,'at',u.created) ORDER BY u.revision DESC) FROM shop_updates u WHERE u.order_id=shop_orders.id) AS timeline FROM shop_orders WHERE customer=$1 AND lower(id::text||lines::text||status||to_char(created,'YYYY-MM-DD')) LIKE $2 ESCAPE '\\' ORDER BY created DESC,id LIMIT " +
          size +
          " OFFSET $3",
        [u.id, likePattern(req.query.q, true), offset(req)],
        2,
        size,
      ),
    );
  });
  api.post("/profile", limit(30), async (req, res) => {
    const u = await auth.required(req),
      profile = details(req.body);
    await rows("UPDATE shop_customers SET profile=$1 WHERE id=$2", [
      JSON.stringify(profile),
      u.id,
    ]);
    res.json(profile);
  });
  post("/orders", limit(60), async (req, res) => {
    const u = await auth.required(req),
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
  delivery.partnerRoutes();
  api.get("/changes", async (req, res) => {
    const u = await auth.required(req);
    const scope = req.query.scope;
    let clause = "customer=$1";
    if (scope === "admin") {
      check(auth.seller(u), "Seller access required.", 403);
      clause = "true";
    }
    if (scope === "partner") {
      await auth.requirePartner(req);
      clause = "delivery_partner=$1";
    }
    const stamp = await one(
      "SELECT max(updated) AS latest,count(*) AS total FROM shop_orders WHERE " +
        clause,
      scope === "admin" ? [] : [u.id],
    );
    res.json(stamp);
  });
  api.use("/seller", async (req, res, next) => {
    check(
      auth.seller(await auth.required(req)),
      "Seller access required.",
      403,
    );
    next();
  });

  require("./reports.cjs")(api, one, check);
  ops.sellerRoutes();
  cod.sellerRoutes();
  delivery.sellerRoutes();
  api.get("/seller/enquiries", async (req, res) => {
    const pageOffset = Number(req.query.offset ?? 0);
    check(
      Number.isSafeInteger(pageOffset) &&
        pageOffset >= 0 &&
        pageOffset <= 10000000,
      "Invalid enquiries page.",
    );
    const records = await paged(
      req,
      res,
      "SELECT count(*) OVER() AS result_count,id,source,category,name,city,email,message,created,stage,memo,to_char(followup,'YYYY-MM-DD') AS followup FROM shop_enquiries WHERE lower(name||email||city||message||source||stage||category) LIKE $2 ESCAPE '\\' ORDER BY created DESC,id DESC LIMIT 26 OFFSET $1",
      [pageOffset, likePattern(req.query.q)],
      0,
      25,
    );
    res.json({ enquiries: records.slice(0, 25), more: records.length > 25 });
  });
  api.post("/seller/retry", limit(20), async (req, res) => {
    const { id, revision } = req.body;
    checkOrderVersion(id, revision);
    const deliveryStatus = await dispatch(id, revision);
    check(deliveryStatus, "Notification already sent or unavailable.", 409);
    res.json({ delivery: deliveryStatus });
  });
  api.get("/seller/orders", async (req, res) => {
    const search = likePattern(req.query.q, true);
    const status = String(req.query.status || "");
    const scope =
      "FROM shop_orders o JOIN shop_customers c ON c.id=o.customer WHERE lower(o.id::text||o.status||o.contact::text||o.lines::text||c.email) LIKE $1 ESCAPE '\\' AND ($3='' OR o.status=$3 OR ($3='requests' AND o.cancellation='Requested') OR ($3='active' AND o.status NOT IN ('Delivered','Closed','Cancelled')))";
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
  api.get("/seller/notifications", async (req, res) =>
    res.json(
      await rows(
        "SELECT order_id,event,created FROM shop_updates UNION ALL SELECT id AS order_id,source||' enquiry' AS event,created FROM shop_enquiries ORDER BY created DESC LIMIT 50",
      ),
    ),
  );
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
        const sameQuote =
          before.status === "Priced" &&
          before.quote_window &&
          price === before.price &&
          req.body.from === before.quote_window.from &&
          req.body.to === before.quote_window.to &&
          req.body.quote?.expiry === before.quote_window.expiry &&
          req.body.quote?.freight === before.quote_window.freight &&
          req.body.quote?.tax === before.quote_window.tax &&
          req.body.quote?.discount === before.quote_window.discount &&
          isDeepStrictEqual(req.body.quote?.units, before.quote_window.units);
        if (!sameQuote) {
          window = ops.quote(req.body, before.lines, deliveryWindow(req.body));
          check(
            req.body.stockChecked === true,
            "Confirm availability before sending the quote.",
          );
        }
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
  api.use((req, res) => {
    res.status(404).json({ message: "Not found." });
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
  const assetVersion = computeAssetVersion(join(__dirname, "public"));
  mountPages(app, ops, origin, prod, one, db, assetVersion);
  app.use((req, res, next) => {
    if (
      req.method === "GET" &&
      req.query.v === assetVersion &&
      /\.(?:js|css|webp|woff2|mp4|svg)$/.test(req.path)
    ) {
      res.set("Cache-Control", "public, max-age=31536000, immutable");
    }
    next();
  });
  app.use(
    express.static(join(__dirname, "public"), {
      index: "index.html",
      setHeaders: (res, file) => {
        if (res.getHeader("Cache-Control")) return;
        if (/\.(webp|woff2|mp4|svg)$/.test(file))
          res.set(
            "Cache-Control",
            "public, max-age=3600, stale-while-revalidate=86400",
          );
        else if (/\.(js|css)$/.test(file))
          res.set("Cache-Control", "public, max-age=0, must-revalidate");
      },
    }),
  );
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
    .then(async (app) => {
      await app.listen(
        Number(process.env.PORT || 3000),
        process.env.HOST || "127.0.0.1",
      );
      let closing = false;
      const shutdown = async () => {
        if (closing) return;
        closing = true;
        try {
          await app.close();
          await db?.end();
        } finally {
          process.exit(0);
        }
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
    })
    .catch((e) => {
      console.error(
        "Cannot start store. Check database and account configuration.",
        e.code || "",
      );
      process.exitCode = 1;
    });
}
