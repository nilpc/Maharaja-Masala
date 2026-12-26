import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

test("scheduled reminders and overlapping retries use local D1 and simulated email", async (t) => {
  const sent = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: ".wrangler/check/index.js",
    compatibilityDate: "2026-12-01",
    d1Databases: ["DB"],
    bindings: { RESEND_API_KEY: "test", EMAIL_FROM: "test@example.com" },
    outboundService(request) {
      sent.push(request.headers.get("Idempotency-Key"));
      return new Response("{}");
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const schema = readFileSync("migrations/0001_init.sql", "utf8");
  await db.batch(schema.split(";").filter(sql => sql.trim()).map(sql => db.prepare(sql)));
  const past = new Date(Date.now() - 600000).toISOString();
  const expiry = new Date(Date.now() + 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  await db.prepare("INSERT INTO shop_customers(id,email) VALUES ('c','buyer@example.com')").run();
  await db.prepare(
    "INSERT INTO shop_orders(id,customer,request_id,contact,lines,status,price,created,updated,quote_window,revision) VALUES ('a','c','req','{}','[]','Priced',3500,?1,?1,?2,2)"
  ).bind(past, JSON.stringify({expiry})).run();
  await db.prepare(
    "INSERT INTO shop_updates(order_id,revision,event,delivery,attempts,due,created) VALUES ('a',1,'Received','Failed',1,?1,?1),('a',2,'Received','Failed',6,?1,?1)"
  ).bind(past).run();
  const worker = await mf.getWorker();
  const tick = () => worker.scheduled({ cron: "*/5 * * * *" });
  await Promise.all([tick(), tick()]);
  await tick();
  assert.deepEqual(sent.sort(), ["order-a-1", "order-a-3"]);
  const rows = await db.prepare("SELECT delivery, attempts FROM shop_updates ORDER BY revision").raw();
  assert.deepEqual(rows, [["Sent", 2], ["Failed", 6], ["Sent", 1]]);
});

test("test sender restricts codes, Google sessions and scheduled mail to their proper recipients", async (t) => {
  const inbox = "tester@example.com";
  const other = "customer@example.com";
  const sent = [];
  const origin = "http://127.0.0.1:8788";
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: ".wrangler/check/index.js",
    compatibilityDate: "2026-12-01",
    d1Databases: ["DB"],
    bindings: {
      RESEND_API_KEY: "test", RESEND_TEST_RECIPIENT: inbox, APP_ORIGIN: origin,
      GOOGLE_CLIENT_ID: "local", ALLOW_DEV_GOOGLE: "true", SELLER_GOOGLE_SUB: "seller",
      AUTH_SECRET: "test".repeat(10),
    },
    async outboundService(request) {
      assert.equal(request.url, "https://api.resend.com/emails");
      sent.push(await request.json());
      return new Response("{}");
    },
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  const schema = readFileSync("migrations/0001_init.sql", "utf8");
  await db.batch(schema.split(";").filter(sql => sql.trim()).map(sql => db.prepare(sql)));
  const worker = await mf.getWorker();
  const post = (path, data, cookie = "") => mf.dispatchFetch(origin + "/api/" + path, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(data),
  });
  const session = await (await mf.dispatchFetch(origin + "/api/session")).json();
  assert.equal(session.emailTestMode, true);
  assert.equal(session.clientId, "local");
  assert.ok(!JSON.stringify(session).includes(inbox));
  for (const path of ["email/start", "email/verify"]) {
    assert.equal((await post(path, { email: other, code: "123456" })).status, 403);
  }
  assert.equal((await db.prepare("SELECT count(*) AS n FROM shop_codes").first()).n, 0);
  const google = await post("google", {credential: "dev:seller:" + other});
  assert.equal(google.status, 200);
  const cookie = google.headers.getSetCookie().map(s => s.split(";")[0]).join("; ");
  const approval = await post("seller/approval", {}, cookie);
  assert.equal(approval.status, 403);
  assert.match(await approval.text(), /restricted/);
  assert.equal(sent.length, 0);
  const start = await post("email/start", { email: inbox.toUpperCase() });
  assert.equal(start.status, 200);
  assert.equal((await start.json()).devCode, undefined);
  const code = sent[0].text.match(/\b\d{6}\b/)[0];
  const verify = () => post("email/verify", { email: inbox, code });
  assert.equal((await verify()).status, 200);
  assert.notEqual((await verify()).status, 200);
  const past = new Date(Date.now() - 600000).toISOString();
  for (const email of [inbox, other]) {
    const { id } = await db.prepare("SELECT id FROM shop_customers WHERE email=?1").bind(email).first();
    await db.prepare("INSERT INTO shop_orders(id,customer,request_id,contact,lines,created,updated) VALUES (?1,?1,'req','{}','[]',?2,?2)").bind(id,past).run();
    await db.prepare("INSERT INTO shop_updates(order_id,revision,event,delivery,due,created) VALUES (?1,1,'Received','Failed',?2,?2)").bind(id,past).run();
  }
  await worker.scheduled({ cron: "*/5 * * * *" });
  assert.equal(sent.length, 2);
  for (const message of sent) {
    assert.deepEqual(message.to, [inbox]);
    assert.equal(message.from, "Maharaja Masala <onboarding@resend.dev>");
  }
  const results = await db.prepare("SELECT delivery FROM shop_updates ORDER BY delivery").raw();
  assert.deepEqual(results, [["Sent"], ["Skipped"]]);
});
