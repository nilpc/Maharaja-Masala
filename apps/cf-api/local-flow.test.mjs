import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
const mf=new Miniflare(convertV4MiniflareOptions({
 modules:true,scriptPath:".wrangler/check/index.js",d1Databases:["DB"],compatibilityDate:"2026-12-01",
 bindings:{APP_ORIGIN:"http://127.0.0.1:8788",ALLOW_DEV_GOOGLE:"true",ALLOW_DEV_OTP:"true",GOOGLE_CLIENT_ID:"local",SELLER_GOOGLE_SUB:"seller-sub-1",CRON_SECRET:"test-cron-secret",AUTH_SECRET:"test".repeat(10)},
 outboundService(){throw Error('Unexpected outbound request')}
}));
const db=await mf.getD1Database("DB");
for (const f of readdirSync("migrations").filter(file => file.endsWith(".sql")).sort()){
 const sql=readFileSync("migrations/"+f,"utf8");
 await db.batch(sql.split(";").filter(s=>s.trim()).map(s=>db.prepare(s)));
}
process.env.CRON_SECRET="test-cron-secret";
process.env.CF_API_URL=(await mf.ready).origin;
const {after}=await import('node:test');
after(()=>mf.dispose());
await import('./test.mjs');
