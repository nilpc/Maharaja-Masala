const { randomUUID, createHmac } = require("node:crypto");
const seeds = require("./public/products.json");
const { likePattern, safeEqual } = require("./validation.cjs");
async function migrate(db) {
  await db.query(
    "CREATE TABLE IF NOT EXISTS shop_migrations(version integer PRIMARY KEY, applied timestamptz DEFAULT now())",
  );
  for (const [v, file] of [
    "schema.sql",
    "operations.sql",
    "cod.sql",
  ].entries()) {
    if (
      (
        await db.query("SELECT version FROM shop_migrations WHERE version=$1", [
          v + 1,
        ])
      ).rows.length
    )
      continue;
    for (const stmt of require("fs")
      .readFileSync(require("path").join(__dirname, file), "utf8")
      .split(";"))
      if (stmt.trim()) await db.query(stmt);
    if (v === 1)
      for (const p of seeds)
        await db.query(
          "INSERT INTO shop_catalog(id,data) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [
            p.id,
            JSON.stringify({
              ...p,
              featured: ["turmeric", "seeds", "teja"].includes(p.id),
            }),
          ],
        );
    await db.query(
      "INSERT INTO shop_migrations(version) VALUES($1) ON CONFLICT DO NOTHING",
      [v + 1],
    );
  }
  const hasV4 = (
    await db.query("SELECT version FROM shop_migrations WHERE version=4")
  ).rows.length;
  if (!hasV4) {
    for (const p of seeds)
      await db.query(
        "INSERT INTO shop_catalog(id,data) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [
          p.id,
          JSON.stringify({
            ...p,
            featured: ["turmeric", "seeds", "teja"].includes(p.id),
          }),
        ],
      );
    for (const p of seeds.filter((x) =>
      ["turmeric", "chilli", "cumin"].includes(x.id),
    ))
      await db.query(
        "UPDATE shop_catalog SET data = data || $2::jsonb WHERE id=$1 AND version=1",
        [
          p.id,
          JSON.stringify({
            size: p.size,
            description: p.description,
            ...(p.group ? { group: p.group } : {}),
          }),
        ],
      );
    await db.query(
      "UPDATE shop_catalog SET data = data || '{\"hidden\":true,\"archived\":true}'::jsonb WHERE id IN ('teja-yellow','teja-green','dry-chilli','mix')",
    );
    await db.query(
      "INSERT INTO shop_migrations(version) VALUES(4) ON CONFLICT DO NOTHING",
    );
  }
}
function operations({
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
  cookieOptions,
  seller,
  limit = () => (req, res, next) => next(),
}) {
  const text = (s, max = 150, min = 0) => {
    check(
      typeof s === "string" &&
        s.trim().length >= min &&
        s.length <= max &&
        !/[<>"&]/.test(s),
      "Check the text length and remove special characters.",
    );
    return s.trim();
  };
  const catalog = async (all = false) =>
    !db
      ? seeds.map((p) => ({
          ...p,
          image: null,
          featured: ["turmeric", "seeds", "teja"].includes(p.id),
        }))
      : (
          await rows(
            "SELECT id,data,version,photo IS NOT NULL AS uploaded FROM shop_catalog WHERE $1 OR COALESCE(data->>'hidden','false')='false' ORDER BY position",
            [all],
          )
        ).map(({ data, id, uploaded, version }) => ({
          ...data,
          id,
          version,
          image: uploaded ? "/api/image/" + id + "?v=" + version : null,
        }));
  api.get("/catalog", async (req, res) => res.json(await catalog()));
  api.get("/image/:id", async (req, res) => {
    check(db, "Photo unavailable", 404);
    const isSeller = Boolean(seller && seller(await who(req)));
    const p = await one(
      "SELECT mime,photo FROM shop_catalog WHERE id=$1 AND ($2::boolean OR COALESCE(data->>'hidden','false')='false')",
      [req.params.id, isSeller],
    );
    check(p?.photo, "Photo unavailable", 404);
    res
      .type(p.mime)
      .set({
        "Cache-Control": "private,max-age=86400",
        "X-Content-Type-Options": "nosniff",
      })
      .send(Buffer.from(p.photo));
  });
  api.get("/coverage", limit(60), async (req, res) => {
    check(/^[1-9]\d{5}$/.test(req.query.pin), "Enter a six-digit PIN.");
    check(db, "Delivery coverage check is temporarily unavailable.", 503);
    const p = await one("SELECT pins FROM shop_settings WHERE id=1");
    res.json({ covered: (p?.pins || "").split(",").includes(req.query.pin) });
  });
  api.get("/preferences", async (req, res) =>
    res.json((await required(req)).preferences),
  );
  api.post("/preferences", limit(30), async (req, res) => {
    const u = await required(req);
    const current = u.preferences || {};
    const addresses =
      req.body.addresses === undefined
        ? current.addresses || []
        : req.body.addresses;
    const saved =
      req.body.saved === undefined ? current.saved || [] : req.body.saved;
    const emailUpdates =
      req.body.emailUpdates === undefined
        ? current.emailUpdates
        : req.body.emailUpdates;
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
      addresses: addresses.map(details),
      saved: [...new Set(saved)],
      emailUpdates: emailUpdates !== false,
    };
    await rows("UPDATE shop_customers SET preferences=$2 WHERE id=$1", [
      u.id,
      JSON.stringify(p),
    ]);
    res.json(p);
  });
  api.post("/logout-all", limit(30), async (req, res) => {
    await rows("DELETE FROM shop_sessions WHERE customer=$1", [
      (await required(req)).id,
    ]);
    res.clearCookie("shop", cookieOptions || { path: "/api" });
    res.json({ ok: true });
  });
  api.get("/notifications", async (req, res) =>
    res.json(
      await rows(
        "SELECT m.order_id,m.event,m.created FROM shop_updates m JOIN shop_orders o ON o.id=m.order_id WHERE o.customer=$1 ORDER BY m.created DESC LIMIT 50",
        [(await required(req)).id],
      ),
    ),
  );
  post("/orders/respond", limit(30), async (req, res) => {
    const { id, revision, decision, note } = req.body,
      u = await required(req);
    check(
      isId(id) &&
        Number.isInteger(revision) &&
        ["Decline", "Revise"].includes(decision),
    );
    const event =
      decision === "Decline" ? "Quote declined" : "Revision requested";
    const saved = await change(
      `UPDATE shop_orders SET status=$4,price=NULL,quote_window=NULL,discussion=discussion||jsonb_build_array(jsonb_build_object('by','Customer','message',concat($5::text,' ', $6::text),'at',now())),revision=revision+1,updated=now(),activity=activity||jsonb_build_array(jsonb_build_object('at',now(),'status',$5::text,'feedback',$6::text,'previous',quote_window)) WHERE id=$1 AND customer=$2 AND revision=$3 AND status='Priced' AND manual_workflow AND cancellation<>'Requested' RETURNING id,revision,price,tracking,$5::text AS event`,
      [
        id,
        u.id,
        revision,
        decision === "Decline" ? "Cancelled" : "Reviewing",
        event,
        text(note || "", 500),
      ],
    );
    check(saved, "Refresh this quote.", 409);
    res.json(saved);
  });
  function code(id, challenge) {
    return String(
      100000 +
        (createHmac("sha256", env.AUTH_SECRET)
          .update("delivery:" + id + ":" + challenge)
          .digest()
          .readUInt32BE() %
          900000),
    );
  }
  api.get("/orders/:id/handover", async (req, res) => {
    const u = await required(req);
    check(isId(req.params.id));
    const x = await one(
      "SELECT challenge,valid_until FROM shop_orders WHERE customer=$1 AND id=$2 AND challenge IS NOT NULL AND valid_until>now() AND tries<5 AND manual_shipment->>'status'='Out for delivery'",
      [u.id, req.params.id],
    );
    check(x, "Code unavailable. Ask dispatch for a new code.", 409);
    res.json({ code: code(req.params.id, x.challenge), until: x.valid_until });
  });
  async function proof(req, order, partnerId) {
    const { id, revision, otp, early } = req.body;
    if (order.manual_shipment.window.from > todayInIndia())
      check(text(early || "", 160).length >= 5, "Explain the early handover.");
    check(partnerId, "Partner verification required.", 403);
    const x = await one(
      "UPDATE shop_orders SET tries=tries+1 WHERE id=$1 AND revision=$2 AND tries<5 AND valid_until>now() AND challenge IS NOT NULL RETURNING challenge",
      [id, revision],
    );
    check(
      x && safeEqual(otp, code(id, x.challenge)),
      "Incorrect or expired handover code. Request a new code if necessary.",
      409,
    );
    return "Verified by delivery code";
  }
  function quote(body, lines, window) {
    const q = body.quote;
    const amount = (x) => Number.isSafeInteger(x) && x >= 0 && x < 1e9;
    check(
      q &&
        Array.isArray(q.units) &&
        q.units.length === lines.length &&
        q.units.every((x) => amount(x) && x > 0) &&
        [q.tax, q.freight, q.discount].every(amount),
      "Enter unit prices, tax, discount and freight in whole rupees.",
    );
    check(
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
  function sellerRoutes() {
    api.get("/seller/catalog", async (req, res) =>
      res.json(await catalog(true)),
    );
    post("/seller/catalog", async (req, res) => {
      const b = req.body,
        id = b.id || randomUUID(),
        data = {
          name: text(b.name, 80, 2),
          category: text(b.category),
          size: text(b.size, 60, 1),
          description: text(b.description, 650, 3),
          ingredients: text(b.ingredients || "", 400),
          storage: text(b.storage || "", 350),
          ...(typeof b.group === "string" && b.group.trim()
            ? { group: text(b.group, 60, 1) }
            : {}),
          featured: b.featured === true,
          hidden: b.hidden === true,
          archived: b.archived === true,
        };
      check(
        ["Ground Spices", "Whole Spices", "Dry Chilli", "Besan & Flours"].includes(
          data.category,
        ),
      );
      if (data.archived) data.hidden = true;
      let photo = null,
        mime = null;
      if (b.image) {
        const match =
          /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(
            b.image,
          );
        check(match, "Use a JPEG, PNG or WebP.");
        photo = Buffer.from(match[2], "base64");
        mime = "image/" + match[1];
        check(
          photo.length <= 1000000 &&
            (match[1] === "png"
              ? photo.toString("hex", 0, 8) === "89504e470d0a1a0a"
              : match[1] === "jpeg"
                ? photo.toString("hex", 0, 3) === "ffd8ff"
                : photo.length >= 12 &&
                  photo.toString("ascii", 0, 4) === "RIFF" &&
                  photo.toString("ascii", 8, 12) === "WEBP"),
          "Use a valid image under 1 MB.",
        );
      }
      check(b.id || photo, "Add a product photo.");
      const p = b.id
        ? await one(
            "UPDATE shop_catalog SET data=$2, photo=COALESCE($3,photo),mime=COALESCE($4,mime),version=version+1 WHERE id=$1 AND version=$5 RETURNING id",
            [id, JSON.stringify(data), photo, mime, b.version],
          )
        : await one(
            "INSERT INTO shop_catalog(id,data,photo,mime) VALUES($1,$2,$3,$4) RETURNING id",
            [id, JSON.stringify(data), photo, mime],
          );
      check(p, "Refresh the catalog before editing.", 409);
      res.json(p);
    });
    api.get("/seller/overview", async (req, res) => {
      const metrics = await rows(
        "SELECT status,count(*) AS count, sum(CASE WHEN status IN ('Confirmed','Dispatched','Delivered','Closed') THEN price ELSE 0 END) AS value FROM shop_orders GROUP BY status",
      );
      const summary = await one(
        `SELECT count(*) FILTER(WHERE manual_shipment->>'status'='Delivery attempt failed') failed,count(*) FILTER(WHERE status='Confirmed' AND delivery_partner IS NULL) unassigned,count(*) FILTER(WHERE cancellation='Requested') cancellations,(SELECT count(*) FROM shop_enquiries WHERE stage='New') enquiries,(SELECT count(*) FROM shop_updates WHERE delivery='Failed') mail,(SELECT pins FROM shop_settings WHERE id=1) pins FROM shop_orders`,
      );
      res.json({ metrics, summary });
    });
    post("/seller/coverage", async (req, res) => {
      const pins = text(req.body.pins, 10000)
        .split(/[\s,]+/)
        .filter(Boolean);
      check(
        pins.every((x) => /^[1-9]\d{5}$/.test(x)),
        "Check each PIN code.",
      );
      await rows("UPDATE shop_settings SET pins=$1 WHERE id=1", [
        pins.join(","),
      ]);
      res.json({ ok: true });
    });
    api.get("/seller/customers", async (req, res) =>
      res.json(
        await paged(
          req,
          res,
          "SELECT count(*) OVER() AS result_count,c.email,c.profile->>'name' AS name,c.profile->>'city' AS city,count(o.id) AS orders,max(o.created) AS latest FROM shop_customers c JOIN shop_orders o ON c.id=o.customer WHERE lower(c.email||c.profile::text) LIKE $1 ESCAPE '\\' GROUP BY c.id ORDER BY max(o.created) DESC,c.id LIMIT 50 OFFSET $2",
          [likePattern(req.query.q), offset(req)],
        ),
      ),
    );
    api.get("/seller/audit", async (req, res) =>
      res.json(
        await paged(
          req,
          res,
          "SELECT count(*) OVER() AS result_count,a.action,a.created,a.target,c.email FROM shop_audit a LEFT JOIN shop_customers c ON a.actor=c.id ORDER BY a.id DESC LIMIT 50 OFFSET $1",
          [offset(req)],
          0,
        ),
      ),
    );
    post("/seller/enquiries", async (req, res) => {
      const { id, stage, memo, followup } = req.body;
      check(
        isId(id) &&
          ["New", "Contacted", "Follow-up", "Converted", "Closed"].includes(
            stage,
          ) &&
          (!followup || /^\d{4}-\d\d-\d\d$/.test(followup)),
      );
      const p = await one(
        "UPDATE shop_enquiries SET stage=$2,memo=$3,followup=$4 WHERE id=$1 RETURNING id",
        [id, stage, text(memo, 1000), followup || null],
      );
      check(p);
      res.json(p);
    });
  }
  return { catalog, sellerRoutes, proof, quote, code };
}
function offset(req) {
  const n = Number(req.query.offset || 0);
  return Number.isSafeInteger(n) && n >= 0 && n < 10000000 ? n : 0;
}
module.exports = { migrate, operations, offset };
