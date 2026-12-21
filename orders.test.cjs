const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { build } = require("./server.cjs");
test("guest history, verified Google linking, ownership, seller updates and retry handling", async (t) => {
  const db = new PGlite(),
    mail = new Map();
  const origin = "http://localhost:3000";
  const env = {
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: "test",
    SELLER_GOOGLE_SUB: "seller",
    AUTH_SECRET: randomUUID(),
    EMAIL_FROM: "test",
    RESEND_API_KEY: "stub",
  };
  const sent = [];
  let failNext = false;
  let claims;
  const google = {
    verifyIdToken: async ({ audience, idToken }) => {
      assert.equal(audience, "test");
      if (idToken !== "valid") throw Error();
      return { getPayload: () => claims };
    },
  };
  const app = await build({
    db,
    env,
    google,
    notify: async (_, to, body, key) => {
      if (failNext) {
        failNext = false;
        throw Error("temporary");
      }
      sent.push({ to, ...body, key });
    },
    deliver: async (_, email, code) => mail.set(email, code),
  });
  await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const url = (await app.getUrl()) + "/api/";
  function browser() {
    let jar = {};
    return async (path, body, status = 200, site = origin) => {
      let r = await fetch(url + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: site,
          "Content-Type": "application/json",
          cookie: Object.entries(jar)
            .map((k) => k.join("="))
            .join("; "),
        },
        body: body && JSON.stringify(body),
      });
      for (const c of r.headers.getSetCookie()) {
        let [name, val] = c.split(";")[0].split("=");
        jar[name] = val;
      }
      let data = r.headers.get("content-type").includes("application/pdf")
        ? Buffer.from(await r.arrayBuffer())
        : await r.json();
      assert.equal(r.status, status, path);
      return data;
    };
  }
  const guest = browser(),
    other = browser(),
    email = "customer@gmail.com";
  const enquiry = {
    requestId: randomUUID(),
    source: "Contact",
    category: "Delivery",
    name: "Test contact",
    city: "Silchar",
    email: "reply@example.com",
    message: "Can you deliver to Silchar?",
  };
  await guest("enquiries", enquiry, 403, "https://example.com");
  await guest("enquiries", { ...enquiry, message: " " }, 400);
  await guest("enquiries", { ...enquiry, source: "Distributor" }, 400);
  const contactEnquiry = await guest("enquiries", enquiry, 201);
  assert.equal((await guest("enquiries", enquiry)).id, contactEnquiry.id);
  await guest("enquiries", { ...enquiry, city: "Changed" }, 409);
  const distributorEnquiry = await guest(
    "enquiries",
    {
      ...enquiry,
      requestId: randomUUID(),
      source: "Distributor",
      category: "Distribution",
    },
    201,
  );
  await guest("seller/enquiries", null, 401);
  await guest("orders", null, 401);
  await guest("email/start", { email }, 403, "https://example.com");
  await guest("email/start", { email });
  await guest("email/start", { email }, 429);
  const code = mail.get(email);
  await guest("email/verify", { email, code: "000000" }, 401);
  await guest("email/verify", { email, code });
  await other("email/verify", { email, code }, 401);
  const order = {
    email,
    requestId: randomUUID(),
    name: "Buyer One",
    phone: "9000000000",
    street: "Example Street",
    city: "Silchar",
    pin: "788005",
    items: [{ id: "cumin", qty: 2 }],
  };
  await guest("orders", { ...order, items: [{ id: "bogus", qty: 1 }] }, 400);
  await guest("orders", { ...order, items: [{ id: "cumin", qty: 0 }] }, 400);
  const { id } = await guest("orders", order, 201);
  assert.equal((await guest("orders", order)).id, id);
  await guest("orders", { ...order, city: "Changed" }, 409);
  assert.equal((await guest("orders")).length, 1);
  await guest("seller/enquiries", null, 403);
  await guest("seller/orders", null, 403);
  await guest("logout", {});
  await guest("orders", null, 401);
  const another = "other@gmail.com";
  await other("email/start", { email: another });
  await other("email/verify", { email: another, code: mail.get(another) });
  assert.deepEqual(await other("orders"), []);
  await other("orders", order, 400);
  await other("seller/orders", { id, status: "Delivered", price: 1 }, 403);
  const googleUser = browser();
  const { nonce } = await googleUser("session");
  claims = { email, email_verified: true, sub: "buyer", nonce };
  await googleUser("google", { credential: "wrong" }, 401);
  claims = { ...claims, nonce: "mismatch" };
  await googleUser("google", { credential: "valid" }, 401);
  claims = { ...claims, nonce, email_verified: false };
  await googleUser("google", { credential: "valid" }, 401);
  claims = { ...claims, email_verified: true };
  await googleUser("google", { credential: "valid" });
  assert.equal((await googleUser("session")).user.profile.street, order.street);
  assert.equal((await googleUser("orders"))[0].id, id);
  const seller = browser();
  claims = {
    email: "seller@gmail.com",
    email_verified: true,
    sub: "seller",
    nonce: (await seller("session")).nonce,
  };
  await seller("google", { credential: "valid" });
  const inbox = await seller("seller/enquiries");
  assert.deepEqual(
    new Set(inbox.enquiries.map((e) => e.id)),
    new Set([contactEnquiry.id, distributorEnquiry.id]),
  );
  assert.equal(
    inbox.enquiries.find((e) => e.id === distributorEnquiry.id).source,
    "Distributor",
  );
  assert.equal(
    inbox.enquiries.find((e) => e.id === contactEnquiry.id).message,
    enquiry.message,
  );
  await seller("seller/enquiries?offset=-1", null, 400);
  assert.equal((await seller("seller/orders"))[0].email, email);
  assert.equal(sent.length, 1);
  const pdf = "orders/" + id + "/invoice";
  await other(pdf, null, 404);
  await googleUser(pdf, null, 409);
  await other("orders/cancel", { id, revision: 0 }, 409);
  const update = {
    id,
    status: "Dispatched",
    price: 500,
    revision: 0,
    tracking: "Parcel 123",
    internal_note: "Private",
  };
  await seller(
    "seller/orders",
    { ...update, status: "Priced", price: null },
    400,
  );
  await seller("seller/orders", { ...update, tracking: "x".repeat(151) }, 400);
  await seller("seller/orders", update);
  await seller("seller/orders", { ...update, status: "Closed" }, 409);
  const [saved] = await seller("seller/orders");
  assert.equal(saved.revision, 1);
  assert.equal(saved.internal_note, "Private");
  assert.equal(saved.activity[0].status, "Dispatched");
  const back = browser();
  await db.query("UPDATE shop_codes SET issued=now()-interval '15 minutes'");
  await back("email/start", { email });
  await back("email/verify", { email, code: mail.get(email) });
  assert.equal((await back("orders"))[0].status, "Dispatched");
  const [visible] = await back("orders");
  assert.equal(visible.tracking, "Parcel 123");
  assert.equal(visible.price, 500);
  assert.equal(visible.internal_note, undefined);
  assert.equal(visible.activity, undefined);
  await back("seller/orders", update, 403);
  await back("profile", { ...order, street: "New address" });
  assert.equal((await back("session")).user.profile.street, "New address");
  assert.equal((await back("orders"))[0].contact.street, "Example Street");
  const bad = browser();
  await bad("email/start", { email: "test@example.org" });
  await db.query("UPDATE shop_codes SET issued=now()-interval '12 minutes'");
  await bad(
    "email/verify",
    { email: "test@example.org", code: mail.get("test@example.org") },
    401,
  );

  for (const client of [seller, back]) {
    const doc = await client(pdf);
    assert.equal(doc.subarray(0, 5).toString(), "%PDF-");
    assert.ok(doc.length > 2000);
  }
  await back("orders/cancel", { id, revision: 1 }, 409);
  assert.equal(sent.length, 2);
  assert.ok(sent[1].text.includes("Parcel 123"));
  assert.ok(!sent[1].text.includes("Private"));
  await seller("seller/orders", {
    ...update,
    revision: 1,
    internal_note: "Private edited",
  });
  assert.equal(sent.length, 2);
  for (const decision of ["Approve", "Decline"]) {
    const next = await back(
      "orders",
      { ...order, requestId: randomUUID() },
      201,
    );
    const cancel = { id: next.id, revision: 0 };
    await back("orders/cancel", cancel);
    await back("orders/cancel", cancel, 409);
    const review = {
      ...update,
      id: next.id,
      revision: 1,
      status: "Received",
      tracking: "",
      price: null,
    };
    await seller("seller/orders", review, 400);
    failNext = true;
    await seller("seller/orders", { ...review, decision });
    const row = (await seller("seller/orders")).find((o) => o.id === next.id);
    assert.equal(row.notices[0].delivery, "Failed");
    await back("seller/retry", { id: next.id, revision: 2 }, 403);
    assert.equal(
      (await seller("seller/retry", { id: next.id, revision: 2 })).delivery,
      "Sent",
    );
    await seller("seller/retry", { id: next.id, revision: 2 }, 409);
    const received = (await back("orders")).find((o) => o.id === next.id);
    assert.equal(
      received.status,
      decision === "Approve" ? "Cancelled" : "Received",
    );
    assert.equal(
      received.cancellation,
      decision === "Approve" ? "Approved" : "Declined",
    );
    assert.equal(received.notices, undefined);
  }
  assert.ok(sent.every((m) => m.to === email));
  assert.equal(new Set(sent.map((m) => m.key)).size, sent.length);
  const film = await fetch(url.replace("api/", "images/spices-film.mp4"), {
    headers: { Range: "bytes=0-63" },
  });
  assert.equal(film.status, 206);
  assert.equal((await film.arrayBuffer()).byteLength, 64);
});
