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
