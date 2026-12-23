const { AsyncLocalStorage } = require("node:async_hooks");
const { randomUUID, randomInt } = require("node:crypto");
const { safeEqual } = require("./validation.cjs");
function transactions(db) {
  const context = new AsyncLocalStorage();
  const run = async (fn) => {
    if (db.transaction) return db.transaction(fn);
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const r = await fn(client);
      await client.query("COMMIT");
      return r;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  };
  function register(api, required) {
    return (path, ...handlers) => {
      const handle = handlers.pop();
      api.post(path, ...handlers, async (req, res) => {
        const actor = await required(req),
          after = [];
        const data = await run((client) =>
          context.run({ client, after }, async () => {
            let payload;
            const result =
              (await handle(req, {
                status(n) {
                  res.status(n);
                  return this;
                },
                json(x) {
                  payload = x;
                  return x;
                },
              })) ?? payload;
            if (result?.rejection) return result;
            if (!result) throw Error("Missing response");
            const label = [
              path,
              req.body.action ||
                req.body.decision ||
                req.body.kind ||
                req.body.status,
            ]
              .filter(Boolean)
              .join(" ")
              .slice(0, 150);
            await client.query(
              "INSERT INTO shop_audit(actor,action,target) VALUES($1,$2,$3)",
              [
                actor.id,
                label,
                String(result.id || req.body.id || "").slice(0, 80),
              ],
            );
            return result;
          }),
        );
        if (data.rejection) throw data.rejection;
        for (const send of after) await send();
        res.json(data);
      });
    };
  }
  return { context, register };
}
function workflow({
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
  limit = () => (req, res, next) => next(),
}) {
  const clean = (value, min = 3) => {
    check(
      typeof value === "string" &&
        value.trim().length >= min &&
        value.length <= 500,
      "Please enter a clear reason or message.",
    );
    return value.trim();
  };
  const idOf = (req) => hash(req.cookies.shop || "");
  api.get("/devices", async (req, res) =>
    res.json(
      await rows(
        "SELECT device_id,device,started,seen,digest=$2 AS current FROM shop_sessions WHERE customer=$1 AND expires>now() ORDER BY started DESC",
        [(await required(req)).id, idOf(req)],
      ),
    ),
  );
  post("/devices/remove", limit(30), async (req, res) => {
    check(isId(req.body.id));
    const x = await one(
      "DELETE FROM shop_sessions WHERE customer=$1 AND device_id=$2 AND digest<>$3 RETURNING device_id AS id",
      [(await required(req)).id, req.body.id, idOf(req)],
    );
    check(x, "Session unavailable.", 409);
    return x;
  });
  api.get("/partner/availability", async (req, res) =>
    res.json(
      await one(
        "SELECT available FROM shop_delivery_partners WHERE customer_id=$1",
        [(await requirePartner(req)).id],
      ),
    ),
  );
  post("/partner/availability", async (req) => {
    const p = await requirePartner(req);
    check(typeof req.body.available === "boolean");
    return one(
      "UPDATE shop_delivery_partners SET available=$2 WHERE customer_id=$1 AND active RETURNING customer_id AS id,available",
      [p.id, req.body.available],
    );
  });
  const note = (seller) => async (req) => {
    const u = await required(req),
      { id, message, revision } = req.body;
    check(isId(id) && Number.isInteger(revision));
    const entry = {
      by: seller ? "Seller" : "Customer",
      message: clean(message),
      at: new Date().toISOString(),
    };
    const r = await change(
      `UPDATE shop_orders SET discussion=discussion||$4::jsonb,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 AND ($3::uuid IS NULL OR customer=$3) AND status IN ('Received','Reviewing','Priced') AND cancellation<>'Requested' AND jsonb_array_length(discussion) < 100 RETURNING id,revision,price,tracking,'Quote message'::text AS event`,
      [id, revision, seller ? null : u.id, JSON.stringify([entry])],
    );
    check(r, "Refresh the quote.", 409);
    return r;
  };
  post("/orders/message", limit(20), note(false));
  post("/orders/reschedule", limit(20), async (req) => {
    const u = await required(req),
      { id, revision } = req.body;
    check(isId(id) && Number.isInteger(revision));
    const dates = deliveryWindow(req.body);
    check(dates.from >= todayInIndia(), "Choose a future date.");
    const r = await change(
      `UPDATE shop_orders SET reschedule=$4,updated=now(),revision=revision+1 WHERE id=$1 AND revision=$2 AND customer=$3 AND manual_workflow AND status IN ('Confirmed','Dispatched') AND cancellation<>'Requested' AND reschedule IS NULL AND COALESCE(manual_shipment->>'status','') NOT IN ('Out for delivery','Exception requested','Returning') RETURNING id,revision,price,tracking,'Schedule requested'::text AS event`,
      [id, revision, u.id, JSON.stringify(dates)],
    );
    check(r, "Rescheduling unavailable. Refresh your order.", 409);
    return r;
  });
  function sellerRoutes() {
    post("/seller/message", note(true));
    post("/seller/schedule", async (req) => {
      const { id, revision, decision } = req.body;
      check(
        isId(id) &&
          Number.isInteger(revision) &&
          ["Approve", "Decline"].includes(decision),
      );
      const yes = decision === "Approve";
      const r = await change(
        `UPDATE shop_orders SET quote_window=CASE WHEN $3 THEN quote_window||reschedule ELSE quote_window END,manual_shipment=CASE WHEN $3 AND manual_shipment IS NOT NULL THEN jsonb_set(manual_shipment,'{window}',reschedule) ELSE manual_shipment END,reschedule=NULL,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 AND status IN ('Confirmed','Dispatched') AND reschedule IS NOT NULL AND (NOT $3 OR reschedule->>'from'>=$4) RETURNING id,revision,price,tracking,$5::text AS event,jsonb_build_object('window',quote_window) AS delivery_details`,
        [
          id,
          revision,
          yes,
          todayInIndia(),
          yes ? "Schedule approved" : "Schedule declined",
        ],
      );
      check(r, "Refresh the order or decline an expired request.", 409);
      return r;
    });
    api.post("/seller/approval", async (req, res) => {
      const u = await required(req),
        { id, revision, action } = req.body;
      check(
        isId(id) &&
          Number.isInteger(revision) &&
          ["approveException", "Refunded", "Settled"].includes(action),
      );
      const code = String(randomInt(100000, 1000000));
      const digest = codeHash([id, revision, action].join("/"), code);
      const x = await one(
        "UPDATE shop_sessions SET approval=$2,approval_until=now()+interval '5 minutes',approval_tries=0 WHERE digest=$1 AND (approval_until IS NULL OR approval_until<now()+interval '4 minutes') RETURNING device_id",
        [idOf(req), digest],
      );
      check(x, "Wait a minute before sending another approval code.", 429);
      try {
        await deliver(
          env,
          u.email,
          code,
          "Admin approval for " +
            action +
            " on MM-" +
            id.slice(0, 8).toUpperCase(),
        );
      } catch {
        await rows(
          "UPDATE shop_sessions SET approval=NULL,approval_until=NULL WHERE digest=$1 AND approval=$2",
          [idOf(req), digest],
        );
        check(false, "Approval email failed.", 503);
      }
      res.json({ ok: true });
    });
    post("/seller/payment", async (req) => {
      const { id, revision, kind, amount, method } = req.body;
      check(
        isId(id) &&
          Number.isInteger(revision) &&
          method === "COD" &&
          ["Settled", "Refund approved", "Refunded"].includes(kind),
        "Cash settlement or refund only.",
      );
      const order = await one(
        "SELECT price,payments FROM shop_orders WHERE id=$1 AND revision=$2 AND status IN ('Delivered','Closed','Cancelled')",
        [id, revision],
      );
      check(
        order && order.price === amount && amount > 0,
        "Check the total or refresh the order.",
        409,
      );
      const last = order.payments.at(-1);
      check(
        last?.method === "COD" &&
          last.amount === amount &&
          last.kind ===
            {
              Settled: "Collected",
              "Refund approved": "Settled",
              Refunded: "Refund approved",
            }[kind],
        "Cash record already processed or out of sequence.",
        409,
      );
      const reference = clean(req.body.reference);
      if (kind !== "Refund approved") {
        const rejection = await approve(req, kind);
        if (rejection) return { rejection };
      }
      const entry = {
        amount,
        method,
        kind,
        reference,
        at: new Date().toISOString(),
        receipt: randomUUID(),
      };
      const r = await change(
        "UPDATE shop_orders SET payments=payments||$3::jsonb,revision=revision+1,updated=now() WHERE id=$1 AND revision=$2 RETURNING id,revision,price,tracking,$4::text AS event",
        [
          id,
          revision,
          JSON.stringify([entry]),
          kind === "Settled" ? null : kind,
        ],
      );
      check(r, "Refresh the order.", 409);
      return r;
    });
    api.get("/seller/performance", async (req, res) =>
      res.json(
        await rows(
          `SELECT p.name,p.customer_id,count(o.id) jobs,count(*) FILTER(WHERE o.manual_shipment->>'status'='Delivered') delivered,count(*) FILTER(WHERE o.manual_shipment->>'status'='Returned') returned,count(*) FILTER(WHERE o.manual_shipment->>'status'='Rejected') rejected,COALESCE(sum(o.price) FILTER(WHERE o.payments->-1->>'kind'='Collected'),0) outstanding,COALESCE(sum(o.price) FILTER(WHERE o.payments @> '[{"kind":"Settled"}]'),0) settled FROM shop_delivery_partners p LEFT JOIN shop_orders o ON o.delivery_partner=p.customer_id GROUP BY p.name,p.customer_id ORDER BY p.name`,
        ),
      ),
    );
  }
  async function approve(req, action) {
    const { id, revision, approval } = req.body;
    const s = await one(
      "UPDATE shop_sessions SET approval_tries=approval_tries+1 WHERE digest=$1 AND approval_until>now() AND approval_tries<5 RETURNING approval",
      [idOf(req)],
    );
    if (
      !s?.approval ||
      !safeEqual(
        s.approval,
        codeHash([id, revision, action].join("/"), String(approval)),
      )
    )
      return Object.assign(
        Error("Request a fresh admin code or check the code."),
        { clientStatus: 403 },
      );
    await rows(
      "UPDATE shop_sessions SET approval=NULL,approval_until=NULL WHERE digest=$1",
      [idOf(req)],
    );
  }
  async function remind() {
    return rows(
      `WITH due AS (UPDATE shop_orders SET reminded=true,revision=revision+1,updated=now() WHERE status='Priced' AND cancellation<>'Requested' AND NOT reminded AND quote_window->>'expiry' BETWEEN $1 AND $2 RETURNING *) INSERT INTO shop_updates(order_id,revision,event,price,tracking,delivery_details) SELECT id,revision,'Quote expires soon',price,tracking,jsonb_build_object('window',quote_window) FROM due RETURNING order_id,revision`,
      [
        todayInIndia(),
        new Date(Date.parse(todayInIndia()) + 86400000)
          .toISOString()
          .slice(0, 10),
      ],
    );
  }
  return { sellerRoutes, approve, remind, clean };
}
module.exports = { transactions, workflow };
