// Local client demonstration only. This file is excluded from the deployment image.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID, randomBytes, createHash } = require("node:crypto");
const http = require("node:http");
const { build } = require("./server.cjs");
if (process.env.NODE_ENV === "production")
  throw Error("Demo disabled in production");
const db = new PGlite();
const secret = randomBytes(40).toString("hex");
const roles = [
  {
    port: 4451,
    email: "orders@maharaja.example.test",
    sub: "demo-admin",
    page: "admin",
  },
  {
    port: 4452,
    email: "dispatch@barakroutes.example.test",
    sub: "demo-dispatch",
    page: "deliveries",
  },
  {
    port: 4453,
    email: "orders@riverbend.example.test",
    sub: null,
    page: "account",
  },
].map((r) => ({
  ...r,
  id: randomUUID(),
  cookie: "mm_client_" + r.port,
  origin: "http://127.0.0.1:" + r.port,
}));
const day = (n) =>
  new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
const buyer = {
  name: "Riverbend Kitchen",
  phone: "9000000001",
  street: "Unit 6, Kitchen Court, Club Road",
  city: "Silchar",
  pin: "788001",
};
async function signin(role) {
  role.token = randomUUID();
  await db.query(
    "INSERT INTO shop_sessions(digest,customer,expires,google_login,device) VALUES($1,$2,now()+interval '1 day',$3,'Local client demo')",
    [
      createHash("sha256").update(role.token).digest("hex"),
      role.id,
      !!role.sub,
    ],
  );
}
async function serve(role) {
  const app = await build({
    db,
    env: {
      APP_ORIGIN: role.origin,
      AUTH_SECRET: secret,
      SELLER_GOOGLE_SUB: roles[0].sub,
      EMAIL_FROM: "local",
      RESEND_API_KEY: "local",
    },
    deliver: async (_, email, code) => {
      if (email === role.email) role.code = code;
    },
    notify: async () => {},
  });
  await app.init();
  const handler = app.getHttpAdapter().getInstance();
  await new Promise((resolve, reject) =>
    http
      .createServer(async (req, res) => {
        if (req.headers.host !== "127.0.0.1:" + role.port) {
          res.writeHead(400).end();
          return;
        }
        try {
          if (req.url === "/demo") {
            if (!role.ready) {
              res.writeHead(503).end("Preparing sample data. Refresh shortly.");
              return;
            }
            await signin(role);
            res
              .writeHead(303, {
                "Set-Cookie":
                  role.cookie +
                  "=" +
                  role.token +
                  "; Path=/; HttpOnly; SameSite=Lax",
                Location: "/" + role.page,
                "Cache-Control": "no-store",
              })
              .end();
            return;
          }
          const session = (req.headers.cookie || "")
            .split(";")
            .map((c) => c.trim())
            .find((c) => c.startsWith(role.cookie + "="));
          if (req.url === "/demo-inbox" && role === roles[0]) {
            if (session !== role.cookie + "=" + role.token) {
              res.writeHead(403).end("Open the admin demo first.");
              return;
            }
            res.writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
              "X-Frame-Options": "DENY",
            });
            res.end(
              '<title>Demo inbox</title><main style="font:20px system-ui;margin:10%;color:#741d21"><h1>Local demo inbox</h1><p>Latest simulated admin approval code</p><h2>' +
                (role.code || "Request a code from the order first.") +
                "</h2><p>Refresh after requesting a new code. No email was sent.</p></main>",
            );
            return;
          }
          req.headers.cookie = session
            ? "shop=" + session.slice(role.cookie.length + 1)
            : "";
          handler(req, res);
        } catch {
          res.writeHead(500).end("Restart the demo to reset the sample data.");
        }
      })
      .on("error", reject)
      .listen(role.port, "127.0.0.1", resolve),
  );
}
async function request(role, path, body) {
  const response = await fetch(role.origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: role.origin,
      "Content-Type": "application/json",
      cookie: role.cookie + "=" + role.token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(path + " " + response.status + " " + result.message);
  return result;
}
async function main() {
  for (const role of roles) {
    await serve(role);
    await db.query(
      "INSERT INTO shop_customers(id,email,google_sub) VALUES($1,$2,$3)",
      [role.id, role.email, role.sub],
    );
    await signin(role);
  }
  const [admin, partner, customer] = roles;
  const other = {
    ...customer,
    id: randomUUID(),
    email: "purchasing@hillview.example.test",
  };
  await db.query("INSERT INTO shop_customers(id,email) VALUES($1,$2)", [
    other.id,
    other.email,
  ]);
  await signin(other);
  await request(admin, "seller/delivery-partners", {
    email: partner.email,
    name: "Barak Valley Dispatch",
    businessPhone: "+919000000002",
  });
  await request(admin, "seller/coverage", { pins: "788001,788005" });
  async function order(user, lines, freight, stage, failed = false) {
    const contact =
      user === customer
        ? buyer
        : {
            name: "Hillview Provisions",
            phone: "9000000003",
            street: "Shop 8, Market Arcade, Kathal Road",
            city: "Silchar",
            pin: "788005",
          };
    const { id } = await request(user, "orders", {
      ...contact,
      email: user.email,
      requestId: randomUUID(),
      items: lines.map(([id, qty]) => ({ id, qty })),
    });
    if (stage === "received") return;
    const price = lines.reduce((s, [, qty, unit]) => s + qty * unit, freight);
    const dates = { from: day(0), to: day(1) };
    await request(admin, "seller/orders", {
      id,
      status: "Priced",
      revision: 0,
      price,
      stockChecked: true,
      tracking: "",
      internal_note: "",
      ...dates,
      quote: {
        units: lines.map((l) => l[2]),
        freight,
        tax: 0,
        discount: 0,
        terms: "Cash on delivery",
        expiry: day(0),
      },
    });
    if (stage === "priced") return;
    await request(user, "orders/accept", { id, revision: 1 });
    await request(admin, "seller/manual-delivery", {
      id,
      revision: 2,
      action: "assign",
      partnerAccount: partner.id,
      reference:
        "BVD-" +
        day(0).replaceAll("-", "").slice(2) +
        "-" +
        id.slice(0, 6).toUpperCase(),
      priority: stage === "assigned" ? "Urgent" : "Standard",
      url: "",
    });
    if (stage === "assigned") return;
    let revision = 3;
    for (const action of [
      "accept",
      "dispatch",
      "out",
      ...(failed ? ["fail", "retry", "retryOut"] : []),
      "deliver",
    ]) {
      const extra =
        action === "fail"
          ? { reason: "Recipient unavailable" }
          : action === "deliver"
            ? {
                cash: price,
                recipient: "Ananya Das",
                otp: (await request(user, "orders/" + id + "/handover")).code,
              }
            : {};
      await request(partner, "partner/deliveries", {
        id,
        revision: revision++,
        action,
        ...dates,
        ...extra,
      });
    }
    if (stage === "settled") {
      await request(admin, "seller/approval", {
        id,
        revision,
        action: "Settled",
      });
      await request(admin, "seller/payment", {
        id,
        revision,
        kind: "Settled",
        amount: price,
        method: "COD",
        reference: "Silchar counter RC-418",
        approval: admin.code,
      });
      delete admin.code;
    }
  }
  await order(customer, [["cumin", 24, 78]], 128, "settled", true);
  await order(
    customer,
    [
      ["turmeric", 36, 38],
      ["chilli", 24, 49],
    ],
    156,
    "collected",
  );
  await order(other, [["teja-green", 1, 2460]], 140, "assigned");
  await order(
    other,
    [
      ["seeds", 12],
      ["mix", 18],
    ],
    0,
    "received",
  );
  await order(customer, [["guntur", 2, 1680]], 140, "priced");
  for (const [name, city, category, message, email] of [
    [
      "Orchid Canteen",
      "Silchar",
      "Wholesale",
      "Could you quote for 60 packs of turmeric powder each month for our staff kitchens?",
      "manager@orchid.example.test",
    ],
    [
      "Meadow Foods",
      "Karimganj",
      "Distribution",
      "We supply 42 grocery stores in Karimganj and Badarpur. We would like to start with 500 mixed 100 g spice packs per month.",
      "trade@meadow.example.test",
    ],
  ]) {
    await request(customer, "enquiries", {
      name,
      city,
      category,
      message,
      email,
      source: "Contact",
      requestId: randomUUID(),
    });
  }
  const { stats } = await request(admin, "seller/reports");
  if (
    stats.orders !== 5 ||
    stats.net !== 4700 ||
    stats.due !== 2700 ||
    stats.settled !== 2000
  )
    throw Error("Demo figures did not reconcile");
  for (const role of roles) {
    role.ready = true;
    console.log(role.origin + "/demo");
  }
}
main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
