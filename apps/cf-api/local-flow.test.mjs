import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
const mf=new Miniflare(convertV4MiniflareOptions({
 modules:true,scriptPath:".wrangler/check/index.js",d1Databases:["DB"],compatibilityDate:"2026-12-01",
 bindings:{APP_ORIGIN:"http://127.0.0.1:8788",ALLOW_DEV_GOOGLE:"true",ALLOW_DEV_OTP:"true",GOOGLE_CLIENT_ID:"local",SELLER_GOOGLE_SUB:"seller-sub-1",CRON_SECRET:"test-cron-secret",AUTH_SECRET:"test".repeat(10)},
 outboundService(){throw Error('Unexpected outbound request')}
}));
const db=await mf.getD1Database("DB");
async function migrate(db) {
for (const f of readdirSync("migrations").filter(file => file.endsWith(".sql")).sort()){
 const sql=readFileSync("migrations/"+f,"utf8");
 await db.batch(sql.split(";").filter(s=>s.trim()).map(s=>db.prepare(s)));
}
}
await migrate(db);
process.env.CRON_SECRET="test-cron-secret";
process.env.CF_API_URL=(await mf.ready).origin;
const {after}=await import('node:test');
after(()=>mf.dispose());
await import('./test.mjs');
import assert from "node:assert/strict";
import { test } from "node:test";

test("D1 order pagination, filters, isolation and date boundaries", async () => {
  const origin = "http://127.0.0.1:8788";
  const call = (path, cookie, body) => mf.dispatchFetch(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const login = async (sub, email) => {
    const response = await call("google", "", { credential: "dev:" + sub + ":" + email });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  };
  const buyer = await login("page-buyer", "pagebuyer@maharaja.test");
  const admin = await login("seller-sub-1", "seller@maharaja.test");
  const customer = await db.prepare("SELECT id FROM shop_customers WHERE google_sub='page-buyer'").first("id");
  const ids = Array.from({ length: 53 }, () => crypto.randomUUID()).sort();
  await db.batch(ids.map((id,i) => db.prepare(
    "INSERT INTO shop_orders(id,customer,request_id,contact,lines,created,updated) VALUES (?1,?2,?1,'{}',?3,?4,?4)"
  ).bind(id,customer,JSON.stringify([{name:"SampleFenugreek",qty:1}]),i===52?"2020-01-01T18:30:00.000Z":"2020-01-01T18:29:59.000Z")));
  const customerPage = await call("orders?limit=8&offset=48&q=SampleFenugreek", buyer);
  assert.equal(customerPage.headers.get("X-Total-Count"),"53");
  assert.equal((await customerPage.json()).length,5);
  assert.equal((await call("seller/orders",buyer)).status,403);
  const page = await call("seller/orders?offset=50&q=SampleFenugreek&sort=oldest&summary=1",admin);
  assert.equal(page.headers.get("X-Total-Count"),"53");
  const data = await page.json();
  assert.deepEqual(data.items.map(item=>item.id),ids.slice(50));
  assert.equal(data.summary.received,53);
  const all = await call("seller/orders?summary=1",admin);
  assert.equal(all.status,200);
  const report = await call("seller/reports?format=json&from=2020-01-02&to=2020-01-02",admin);
  assert.equal((await report.json()).stats.orders,1);
});

test("guest and enquiry verification use the expected site and distinct actions", async (t) => {
  const origin = "http://127.0.0.1:8788";
  const sandbox = new Miniflare(convertV4MiniflareOptions({
    modules:true, scriptPath:".wrangler/check/index.js", d1Databases:["DB"], compatibilityDate:"2026-12-01",
    bindings:{APP_ORIGIN:origin, TURNSTILE_SITE_KEY:"local",TURNSTILE_SECRET_KEY:"fake"},
    async outboundService(request) {
      assert.equal(request.url,"https://challenges.cloudflare.com/turnstile/v0/siteverify");
      const form = new URLSearchParams(await request.text());
      return Response.json({success:true,action:form.get("response"),hostname:"127.0.0.1"});
    }
  }));
  t.after(()=>sandbox.dispose());
  const store = await sandbox.getD1Database("DB");
  await migrate(store);
  const send=(path,challenge)=>sandbox.dispatchFetch(origin+"/api/"+path,{
    method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
    body:JSON.stringify({requestId:crypto.randomUUID(),source:"Contact",category:"General",city:"Silchar",
      name:"Test Buyer",email:"sample@example.test",message:"Testing the enquiry form.",challenge}),
  });
  assert.equal((await send("enquiries",null)).status,400);
  assert.equal((await send("orders/guest","enquiry")).status,403);
  assert.equal((await send("enquiries","guest")).status,403);
  assert.equal((await send("enquiries","enquiry")).status,200);
  for (let i=0;i<2;i++) {
    const response=await sandbox.dispatchFetch(origin+"/api/catalog");
    assert.equal((await response.json()).length,14);
    assert.match(response.headers.get("cache-control"), /public/);
  }
});