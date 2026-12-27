import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASE = (process.env.CF_API_URL || "http://127.0.0.1:8788").replace(/\/+$/, "");
const CRON_SECRET = process.env.CRON_SECRET || "test-cron-secret";

function istDateOffset(days = 0) {
  const d = new Date(Date.now() + days * 86_400_000 + 5.5 * 3600_000);
  return d.toISOString().slice(0, 10);
}

class Client {
  constructor() {
    this.cookies = new Map();
  }
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  saveCookies(res) {
    const list =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [];
    for (const raw of list) {
      const pair = raw.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const k = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      if (!v || /Max-Age=0\b/i.test(raw)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
  }
  async req(method, urlPath, body, extraHeaders = {}) {
    const headers = {
      Origin: "http://127.0.0.1:8788",
      ...extraHeaders,
    };
    const ch = this.cookieHeader();
    if (ch) headers.Cookie = ch;
    let payload;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE}${urlPath}`, {
      method,
      headers,
      body: payload,
      redirect: "manual",
    });
    this.saveCookies(res);
    return res;
  }
  async json(method, urlPath, body, extraHeaders = {}) {
    const res = await this.req(method, urlPath, body, extraHeaders);
    const data = await res.json();
    return { status: res.status, headers: res.headers, data };
  }
}

test("cf-api full D1-only (+ optional R2) + COD + PDF/XLSX + Cron integration", async () => {
  const anon = new Client();
  const buyer = new Client();
  const seller = new Client();
  const partner = new Client();

  for (const path of ["/api/seller/orders", "/api/partner/deliveries"]) {
    assert.equal((await anon.json("GET", path)).status, 401);
  }

  // 1. Health check (D1 bound, R2 optional/disabled by default)
  let r2Enabled = false;
  {
    const { status, data } = await anon.json("GET", "/health");
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.db, true);
    assert.equal(data.r2, false);
    assert.equal(data.runtime, "cloudflare-d1");
    r2Enabled = Boolean(data.r2);
  }

  // 2. Public catalog (14 seeded SKUs, no Whole Spice Mix)
  let firstSku;
  {
    const { status, data } = await anon.json("GET", "/api/catalog");
    assert.equal(status, 200);
    assert.ok(Array.isArray(data));
    assert.equal(data.length, 14);
    assert.ok(!data.some((p) => /Whole Spice Mix/i.test(p.name)));
    firstSku = data[0];
  }

  // 3. Enquiries: create + idempotent replay + conflict 409
  {
    const requestId = crypto.randomUUID();
    const payload = {
      requestId,
      source: "Contact",
      category: "Distribution",
      name: "Karan Mehta",
      city: "Kolkata",
      email: "karan@example.test",
      message: "Looking for distributor pricing in West Bengal.",
    };
    const r1 = await anon.json("POST", "/api/enquiries", payload);
    assert.equal(r1.status, 200);
    assert.equal(r1.data.created, true);

    const r2 = await anon.json("POST", "/api/enquiries", payload);
    assert.equal(r2.status, 200);
    assert.equal(r2.data.created, false);
    assert.equal(r2.data.id, r1.data.id);

    const r3 = await anon.json("POST", "/api/enquiries", {
      ...payload,
      message: "Changed enquiry message should conflict.",
    });
    assert.equal(r3.status, 409);
  }

  // 4. Buyer OTP login + session + devices + preferences
  const buyerEmail = `buyer-${Date.now()}@example.test`;
  {
    const start = await buyer.json("POST", "/api/email/start", { email: buyerEmail });
    assert.equal(start.status, 200);
    assert.match(String(start.data.devCode || ""), /^\d{6}$/);

    const verify = await buyer.json("POST", "/api/email/verify", {
      email: buyerEmail,
      code: start.data.devCode,
    });
    assert.equal(verify.status, 200);

    const sess = await buyer.json("GET", "/api/session");
    assert.equal(sess.status, 200);
    assert.equal(sess.data.user?.email, buyerEmail);

    const devs = await buyer.json("GET", "/api/devices");
    assert.equal(devs.status, 200);
    assert.ok(Array.isArray(devs.data) && devs.data.length >= 1);

    const prefs = await buyer.json("POST", "/api/preferences", { updates: true });
    assert.equal(prefs.status, 200);
  }

  // 5. Buyer places quote request
  let orderId;
  let orderRev = 0;
  {
    const reqId = crypto.randomUUID();
    const res = await buyer.json("POST", "/api/orders", {
      requestId: reqId,
      email: buyerEmail,
      name: "Ananya Roy",
      phone: "9876543210",
      street: "12 Park Street",
      city: "Kolkata",
      pin: "700016",
      items: [{ id: firstSku.id, qty: 10 }],
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.created, true);
    orderId = res.data.id;
  }

  // 6. Seller dev-Google login + overview + R2 WebP product upload
  let customSkuId;
  {
    const login = await seller.json("POST", "/api/google", {
      credential: "dev:seller-sub-1:seller@maharaja.test",
    });
    assert.equal(login.status, 200);

    assert.equal((await buyer.json("GET", "/api/seller/orders")).status, 403);
    assert.equal((await buyer.json("GET", "/api/partner/deliveries")).status, 403);
    assert.equal((await seller.json("GET", "/api/partner/deliveries")).status, 403);

    const ov = await seller.json("GET", "/api/seller/overview");
    assert.equal(ov.status, 200);

    assert.equal("pins" in ov.data.summary, false);

    const webpPath = path.resolve(process.cwd(), "../../public/images/besan480.webp");
    const webpB64 = fs.readFileSync(webpPath).toString("base64");
    const created = await seller.json("POST", "/api/seller/catalog", {
      name: "Test Royal Saffron",
      category: "Whole Spices",
      size: "100g",
      description: "Temporary Miniflare R2 storage smoke test spice pack.",
      ingredients: "Saffron",
      storage: "Store cool and dry.",
      featured: false,
      hidden: false,
      archived: false,
      image: `data:image/webp;base64,${webpB64}`,
    });
    assert.equal(created.status, 200);
    customSkuId = created.data.id;

    const imgRes = await anon.req("GET", `/api/image/${customSkuId}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get("content-type"), "image/webp");
    const imgBytes = new Uint8Array(await imgRes.arrayBuffer());
    assert.ok(imgBytes.length > 1000);

    const archived = await seller.json("POST", "/api/seller/catalog", {
      id: customSkuId,
      version: 1,
      name: "Test Royal Saffron",
      category: "Whole Spices",
      size: "100g",
      description: "Temporary Miniflare R2 storage smoke test spice pack.",
      ingredients: "Saffron",
      storage: "Store cool and dry.",
      featured: false,
      hidden: true,
      archived: true,
    });
    assert.equal(archived.status, 200, JSON.stringify(archived.data));

    const hiddenImg = await anon.req("GET", `/api/image/${customSkuId}`);
    assert.equal(hiddenImg.status, 404);
  }

  // 7. Seller quotes order -> buyer message -> buyer accepts -> PDF invoice
  const today = istDateOffset(0);
  const twoDays = istDateOffset(2);
  {
    const list = await seller.json("GET", "/api/seller/orders");
    assert.equal(list.status, 200);
    const ord = list.data.find((o) => o.id === orderId);
    assert.ok(ord);
    orderRev = ord.revision;

    const priced = await seller.json("POST", "/api/seller/orders", {
      id: orderId,
      status: "Priced",
      price: 1150,
      tracking: "",
      internal_note: "Packed fresh batch",
      revision: orderRev,
      stockChecked: true,
      from: today,
      to: twoDays,
      quote: {
        units: [100],
        tax: 50,
        freight: 100,
        discount: 0,
        expiry: today,
      },
    });
    assert.equal(priced.status, 200, JSON.stringify(priced.data));
    orderRev = priced.data.revision;

    const msg = await buyer.json("POST", "/api/orders/message", {
      id: orderId,
      revision: orderRev,
      message: "Please deliver in the afternoon window.",
    });
    assert.equal(msg.status, 200, JSON.stringify(msg.data));
    orderRev = msg.data.revision;

    const acc = await buyer.json("POST", "/api/orders/accept", {
      id: orderId,
      revision: orderRev,
    });
    assert.equal(acc.status, 200, JSON.stringify(acc.data));
    orderRev = acc.data.revision;

    const invRes = await buyer.req("GET", `/api/orders/${orderId}/invoice`);
    assert.equal(invRes.status, 200);
    assert.match(invRes.headers.get("content-type") || "", /application\/pdf/);
    const invBytes = new Uint8Array(await invRes.arrayBuffer());
    const invHead = new TextDecoder().decode(invBytes.slice(0, 8));
    assert.ok(invHead.startsWith("%PDF-1.4"), `Unexpected PDF header: ${invHead}`);
  }

  // 8. Partner onboard -> full COD handover flow -> 2FA approval -> settle
  {
    const pLogin = await partner.json("POST", "/api/google", {
      credential: "dev:partner-sub-1:partner@maharaja.test",
    });
    assert.equal(pLogin.status, 200);
    assert.equal((await partner.json("GET", "/api/partner/deliveries")).status, 403);

    const onboard = await seller.json("POST", "/api/seller/delivery-partners", {
      email: "partner@maharaja.test",
      name: "Ravi Dispatch",
      businessPhone: "+919876543211",
    });
    assert.equal(onboard.status, 200, JSON.stringify(onboard.data));
    const partnerAccount = onboard.data.id;
    assert.equal((await partner.json("GET", "/api/partner/deliveries")).status, 200);
    assert.equal((await partner.json("GET", "/api/seller/orders")).status, 403);

    let step = await seller.json("POST", "/api/seller/manual-delivery", {
      id: orderId,
      revision: orderRev,
      action: "assign",
      partnerAccount,
      priority: "Standard",
      reference: "DLV-101",
      url: "https://track.example.com/DLV-101",
    });
    assert.equal(step.status, 200, JSON.stringify(step.data));
    orderRev = step.data.revision;

    step = await partner.json("POST", "/api/partner/deliveries", {
      id: orderId,
      revision: orderRev,
      action: "accept",
    });
    assert.equal(step.status, 200, JSON.stringify(step.data));
    orderRev = step.data.revision;

    step = await seller.json("POST", "/api/seller/manual-delivery", {
      id: orderId,
      revision: orderRev,
      action: "dispatch",
    });
    assert.equal(step.status, 200, JSON.stringify(step.data));
    orderRev = step.data.revision;

    step = await seller.json("POST", "/api/seller/manual-delivery", {
      id: orderId,
      revision: orderRev,
      action: "out",
      from: today,
      to: twoDays,
    });
    assert.equal(step.status, 200, JSON.stringify(step.data));
    orderRev = step.data.revision;

    for (const action of ["fail", "retry", "retryOut"]) {
      const failed = action === "fail";
      step = await (failed ? partner : seller).json("POST",
        failed ? "/api/partner/deliveries" : "/api/seller/manual-delivery",
        { id: orderId, revision: orderRev, action,
          ...(failed ? { reason: "Recipient unavailable" } : { from: today, to: twoDays }) });
      assert.equal(step.status, 200, JSON.stringify(step.data));
      orderRev = step.data.revision;
    }

    const handover = await buyer.json("GET", `/api/orders/${orderId}/handover`);
    assert.equal(handover.status, 200, JSON.stringify(handover.data));
    assert.match(String(handover.data.code), /^\d{6}$/);

    step = await partner.json("POST", "/api/partner/deliveries", {
      id: orderId,
      revision: orderRev,
      action: "deliver",
      cash: 1150,
      method: "COD",
      recipient: "Ananya Roy",
      otp: handover.data.code,
    });
    assert.equal(step.status, 200, JSON.stringify(step.data));
    orderRev = step.data.revision;

    const approvalReq = await seller.json("POST", "/api/seller/approval", {
      id: orderId,
      revision: orderRev,
      action: "Settled",
    });
    assert.equal(approvalReq.status, 200, JSON.stringify(approvalReq.data));
    assert.match(String(approvalReq.data.devCode || ""), /^\d{6}$/);

    const settle = await seller.json("POST", "/api/seller/payment", {
      id: orderId,
      revision: orderRev,
      method: "COD",
      kind: "Settled",
      amount: 1150,
      reference: "CASH-REC-001",
      approval: approvalReq.data.devCode,
    });
    assert.equal(settle.status, 200, JSON.stringify(settle.data));
  }

  // 9. Reports: JSON + PDF + XLSX
  {
    const rJson = await seller.json("GET", "/api/seller/reports?format=json");
    assert.equal(rJson.status, 200);
    assert.ok(rJson.data.stats);
    assert.ok(rJson.data.stats.settled >= 1150);
    assert.equal(rJson.data.sections.length, 6);

    const filtered = await seller.json("GET", "/api/seller/reports?format=json&from=2000-01-01&to=2000-01-02");
    assert.equal(filtered.data.stats.orders, 0);
    const summary = await seller.json("GET", "/api/seller/orders?summary=1&status=Delivered&q=" + orderId);
    assert.equal(summary.data.summary.delivered, 1, JSON.stringify(summary.data.summary));
    assert.equal(summary.data.summary.revenue, 1150);
    assert.ok(summary.data.summary.top.length);
    const rPdf = await seller.req("GET", "/api/seller/reports?format=pdf");
    assert.equal(rPdf.status, 200);
    assert.match(rPdf.headers.get("content-type") || "", /application\/pdf/);
    const pdfHead = new TextDecoder().decode(
      new Uint8Array(await rPdf.arrayBuffer()).slice(0, 8),
    );
    assert.ok(pdfHead.startsWith("%PDF-1.4"));

    const rXlsx = await seller.req("GET", "/api/seller/reports?format=xlsx");
    assert.equal(rXlsx.status, 200);
    assert.match(
      rXlsx.headers.get("content-type") || "",
      /spreadsheetml\.sheet/,
    );
    const xlsxBytes = new Uint8Array(await rXlsx.arrayBuffer());
    assert.equal(xlsxBytes[0], 0x50); // P
    assert.equal(xlsxBytes[1], 0x4b); // K
    assert.equal(xlsxBytes[2], 0x03);
    assert.equal(xlsxBytes[3], 0x04);
  }

  // 10. Optional R2 HTTP 206 byte-range video streaming (404 when D1-only)
  {
    const media = await anon.req("GET", "/api/media/spices-film.mp4", undefined, {
      Range: "bytes=0-1023",
    });
    if (r2Enabled) {
      assert.equal(media.status, 206);
      assert.equal(media.headers.get("accept-ranges"), "bytes");
      assert.match(media.headers.get("content-range") || "", /^bytes 0-1023\/\d+$/);
      assert.equal(media.headers.get("content-type"), "video/mp4");
      const chunk = new Uint8Array(await media.arrayBuffer());
      assert.equal(chunk.length, 1024);
      assert.equal(new TextDecoder().decode(chunk.slice(4, 8)), "ftyp");
    } else {
      assert.equal(media.status, 404);
      const err = await media.json();
      assert.equal(err.error, "R2 media storage is not enabled.");
    }
  }

  // 11. Internal cron endpoint auth + execution
  {
    const unauth = await anon.json("POST", "/api/internal/cron", {});
    assert.equal(unauth.status, 401);

    const ok = await anon.json(
      "POST",
      "/api/internal/cron",
      {},
      { "X-Cron-Secret": CRON_SECRET },
    );
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.equal(typeof ok.data.reminded, "number");
    assert.equal(typeof ok.data.retried, "number");
  }

  // 12. Security hardening checks (CSRF Origin, X-Forwarded-Host, 415, 413, error+message)
  {
    const spoof = await fetch(`${BASE}/api/enquiries`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
        "X-Forwarded-Host": "evil.example",
      },
      body: JSON.stringify({}),
    });
    assert.equal(spoof.status, 403);
    const spoofJson = await spoof.json();
    assert.ok(spoofJson.error && spoofJson.message);
    assert.equal(spoofJson.error, spoofJson.message);

    const noOrigin = await fetch(`${BASE}/api/enquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(noOrigin.status, 403);

    const nonJson = await fetch(`${BASE}/api/enquiries`, {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:8788",
        "Content-Type": "text/plain",
      },
      body: "hello",
    });
    assert.equal(nonJson.status, 415);

    const oversized = await fetch(`${BASE}/api/enquiries`, {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:8788",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ pad: "x".repeat(70_000) }),
    });
    assert.equal(oversized.status, 413);
  }

  // 13. Guest mobile-first order auto-creates account + hybrid seller call actions
  {
    const guestA = new Client();
    const badPhone = await guestA.json("POST", "/api/orders/guest", {
      requestId: crypto.randomUUID(),
      name: "Bad Phone",
      phone: "12345",
      street: "Station Road",
      city: "Silchar",
      pin: "788001",
      items: [{ id: firstSku.id, qty: 1 }],
    });
    assert.equal(badPhone.status, 400);

    const reqA = crypto.randomUUID();
    const payloadA = {
      requestId: reqA,
      name: "Rohan Das",
      phone: "9876501234",
      street: "14 Rangirkhari",
      city: "Silchar",
      pin: "788005",
      items: [{ id: firstSku.id, qty: 1 }],
    };
    const contender = new Client();
    const submissions = await Promise.all([guestA, contender].map(client =>
      client.json("POST", "/api/orders/guest", payloadA)));
    assert.equal(submissions.filter(r => r.status === 201).length, 1);
    const resA = submissions.find(r => r.status === 201);
    if (submissions[1] === resA) guestA.cookies = contender.cookies;
    assert.equal(resA.status, 201, JSON.stringify(resA.data));
    assert.equal(resA.data.created, true);
    assert.equal(resA.data.guestAccount, true);
    assert.ok(guestA.cookies.get("shop"), "Guest checkout must issue shop cookie");

    // Returning guest gets saved profile + order history immediately without sign-in
    const sessA = await guestA.json("GET", "/api/session");
    assert.equal(sessA.status, 200);
    assert.equal(sessA.data.user?.profile?.phone, "9876501234");
    assert.ok(sessA.data.user?.email.endsWith("@guest.maharajamasala.local"));

    const ordersA = await guestA.json("GET", "/api/orders");
    assert.equal(ordersA.status, 200);
    assert.equal(ordersA.data.length, 1);
    assert.equal(ordersA.data[0].id, resA.data.id);

    // Idempotent replay
    const replayA = await guestA.json("POST", "/api/orders/guest", payloadA);
    assert.equal(replayA.status, 200);
    assert.equal(replayA.data.created, false);
    assert.equal(replayA.data.id, resA.data.id);

    // Seller marks small order unserviceable by call
    const decA = await seller.json("POST", "/api/seller/call-action", {
      id: resA.data.id,
      revision: 0,
      action: "declineUnserviceable",
      note: "Small order not serviceable in this area",
    });
    assert.equal(decA.status, 200, JSON.stringify(decA.data));
    assert.equal(decA.data.status, "Cancelled");

    // Guest B: confirmByCall -> dispatchByCall -> deliverByCall
    const guestB = new Client();
    const resB = await guestB.json("POST", "/api/orders/guest", {
      requestId: crypto.randomUUID(),
      name: "Meera Paul",
      phone: "9876505678",
      street: "22 Hospital Road",
      city: "Silchar",
      pin: "788004",
      items: [{ id: firstSku.id, qty: 20 }],
    });
    assert.equal(resB.status, 201);

    const cB = await seller.json("POST", "/api/seller/call-action", {
      id: resB.data.id,
      revision: 0,
      action: "confirmByCall",
      price: 1200,
      note: "Agreed rate over call",
    });
    assert.equal(cB.status, 200, JSON.stringify(cB.data));
    assert.equal(cB.data.status, "Confirmed");
    assert.equal(cB.data.price, 1200);

    const dB = await seller.json("POST", "/api/seller/call-action", {
      id: resB.data.id,
      revision: cB.data.revision,
      action: "dispatchByCall",
      tracking: "Silchar van #2",
      note: "Sent with morning route",
    });
    assert.equal(dB.status, 200, JSON.stringify(dB.data));
    assert.equal(dB.data.status, "Dispatched");

    const delB = await seller.json("POST", "/api/seller/call-action", {
      id: resB.data.id,
      revision: dB.data.revision,
      action: "deliverByCall",
      note: "Cash received from Meera",
    });
    assert.equal(delB.status, 200, JSON.stringify(delB.data));
    assert.equal(delB.data.status, "Delivered");
  }
});
