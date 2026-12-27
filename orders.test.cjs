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
  await t.test("session responses protect cookies and prevent caching", async () => {
    const response = await fetch(url + "session");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const nonce = response.headers.get("set-cookie");
    assert.match(nonce, /HttpOnly/i);
    assert.match(nonce, /SameSite=Lax/i);
    assert.match(nonce, /Path=\/api;/i);
    await response.json();
  });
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
      let data = /application\/(pdf|vnd\.openxmlformats)/.test(
        r.headers.get("content-type"),
      )
        ? Buffer.from(await r.arrayBuffer())
        : await r.json();
      assert.equal(r.status, status, path);
      if (r.headers.has("X-Total-Count"))
        Object.defineProperties(data, {
          total: { value: Number(r.headers.get("X-Total-Count")) },
          offset: { value: Number(r.headers.get("X-Page-Offset")) },
        });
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
      source: "Contact",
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
  await db.query("UPDATE shop_orders SET manual_workflow=false WHERE id=$1", [
    id,
  ]);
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
  const shipmentOrder = await back(
    "orders",
    { ...order, requestId: randomUUID() },
    201,
  );
  const idToShip = shipmentOrder.id;
  const readShipmentOrder = async () =>
    (await back("orders")).find((o) => o.id === idToShip);
  const dates = { from: "2099-01-15", to: "2099-01-16" };
  await seller(
    "seller/orders",
    { ...update, id: idToShip, status: "Confirmed", tracking: "", revision: 0 },
    400,
  );
  await seller("seller/orders", {
    ...update,
    id: idToShip,
    status: "Priced",
    tracking: "",
    revision: 0,
    ...dates,
    stockChecked: true,
    quote: {
      units: [210],
      freight: 80,
      tax: 0,
      discount: 0,
      terms: "On delivery",
      expiry: dates.from,
    },
  });
  await seller(
    "seller/manual-delivery",
    { id: idToShip, revision: 1, action: "assign" },
    409,
  );
  await other("orders/accept", { id: idToShip, revision: 1 }, 409);
  await back("orders/accept", { id: idToShip, revision: 0 }, 409);
  await back("orders/accept", { id: idToShip, revision: 1 });
  assert.equal((await readShipmentOrder()).status, "Confirmed");
  await back("orders/accept", { id: idToShip, revision: 2 }, 409);
  await back(
    "seller/manual-delivery",
    { id: idToShip, revision: 2, action: "dispatch" },
    403,
  );
  async function googleLogin(email, sub) {
    const client = browser();
    claims = {
      email,
      sub,
      email_verified: true,
      nonce: (await client("session")).nonce,
    };
    await client("google", { credential: "valid" });
    return client;
  }
  const driverEmail = "driver@gmail.com";
  const driver = await googleLogin(driverEmail, "driver");
  const rival = await googleLogin("second-driver@gmail.com", "driver-two");
  await driver("partner/deliveries", null, 403);
  await back("partner/deliveries", null, 403);
  await seller(
    "seller/delivery-partners",
    {
      email: "never-signed-in@gmail.com",
      name: "Example Transport",
      businessPhone: "+916000000000",
    },
    409,
  );
  const { id: partnerAccount } = await seller("seller/delivery-partners", {
    email: driverEmail,
    name: "Example Transport",
    businessPhone: "+916000000000",
  });
  await seller("seller/delivery-partners", {
    email: "second-driver@gmail.com",
    name: "Alternate Transport",
    businessPhone: "+916000000001",
  });
  assert.equal((await driver("session")).user.deliveryPartner, true);
  assert.equal((await driver("session")).user.seller, false);
  await driver("seller/orders", null, 403);
  await driver("seller/enquiries", null, 403);
  await driver("seller/delivery-partners", null, 403);
  await driver("orders/" + idToShip + "/invoice", null, 404);
  const emailed = browser();
  await emailed("email/start", { email: driverEmail });
  await emailed("email/verify", {
    email: driverEmail,
    code: mail.get(driverEmail),
  });
  await emailed("partner/deliveries", null, 403);
  let revision = 2;
  const info = {
    partnerAccount,
    reference: "TX580731",
    url: "https://example.com/track/TX580731",
  };
  await seller(
    "seller/manual-delivery",
    {
      id: idToShip,
      revision,
      action: "assign",
      ...info,
      url: "javascript:alert(1)",
    },
    400,
  );
  const sequence = [
    ["assign", "Assigned", "Confirmed"],
    ["accept", "Accepted", "Confirmed"],
    ["dispatch", "Dispatched", "Dispatched"],
    ["out", "Out for delivery", "Dispatched"],
    ["fail", "Delivery attempt failed", "Dispatched"],
    ["retry", "Retry scheduled", "Dispatched"],
    ["retryOut", "Out for delivery", "Dispatched"],
    ["deliver", "Delivered", "Delivered"],
  ];
  for (const [action, stage, status] of sequence) {
    let otp;
    if (action === "deliver") {
      await driver("orders/" + idToShip + "/handover", null, 409);
      await driver(
        "partner/deliveries",
        {
          id: idToShip,
          revision,
          action,
          early: "Customer requested",
          otp: "000000",
          cash: 500,
          recipient: "Demo Buyer",
        },
        409,
      );
      otp = (await back("orders/" + idToShip + "/handover")).code;
      assert.match(sent.at(-1).text, new RegExp(otp));
    }
    const next = await (action === "assign" ? seller : driver)(
      action === "assign" ? "seller/manual-delivery" : "partner/deliveries",
      {
        id: idToShip,
        revision,
        action,
        ...info,
        cash: 500,
        recipient: "Demo Buyer",
        otp,
        early: "Customer requested early handover",
        ...dates,
        reason: action === "fail" ? "Recipient unavailable" : undefined,
      },
    );
    if (action === "assign") {
      const [assigned] = await driver("partner/deliveries");
      assert.equal(assigned.id, idToShip);
      assert.equal(assigned.contact, null);
      assert.equal(assigned.cod_amount, 500);
      assert.equal(assigned.price, undefined);
      assert.deepEqual(await rival("partner/deliveries"), []);
      await rival(
        "partner/deliveries",
        { id: idToShip, revision: next.revision, action: "dispatch" },
        409,
      );
      await driver(
        "partner/deliveries",
        { id: idToShip, revision: next.revision, action: "assign" },
        403,
      );
    }
    if (action === "accept") {
      const [job] = await driver("partner/deliveries");
      assert.equal(job.contact.street, order.street);
      assert.equal(job.contact.phone, undefined);
    }
    const visible = await readShipmentOrder();
    assert.equal(visible.manual_shipment.status, stage);
    assert.equal(visible.manual_shipment.reference, info.reference);
    assert.equal(visible.status, status);
    assert.equal(visible.manual_shipment.events.length, revision - 1);
    if (stage === "Out for delivery") {
      assert.match(sent.at(-1).text, /Call dispatch: \+916000000000/);
      assert.match(sent.at(-1).text, /Delivery partner: Example Transport/);
    }
    revision = next.revision;
  }

  assert.equal((await driver("partner/deliveries"))[0].contact, null);
  const newRequest = () =>
    back(
      "orders",
      {
        ...order,
        items: [
          { id: "cumin", qty: 2 },
          { id: "chilli", qty: 3 },
        ],
        requestId: randomUUID(),
      },
      201,
    );
  const draft = await newRequest();
  const pricing = {
    ...update,
    id: draft.id,
    tracking: "",
    status: "Priced",
    revision: 0,
    stockChecked: true,
    ...dates,
    price: 535,
    quote: {
      units: [200, 40],
      tax: 5,
      freight: 20,
      discount: 10,
      terms: "Bank transfer",
      expiry: dates.from,
    },
  };
  await seller("seller/orders", { ...pricing, price: 1 }, 400);
  await seller("seller/orders", {
    ...pricing,
    price: 555,
    quote: { ...pricing.quote, freight: 40 },
  });
  await back("orders/respond", {
    ...draft,
    revision: 1,
    decision: "Revise",
    note: "Please check freight",
  });
  await seller("seller/orders", { ...pricing, revision: 2 });
  await back("orders/accept", { ...draft, revision: 3 });
  await seller("seller/manual-delivery", {
    ...draft,
    revision: 4,
    action: "assign",
    partnerAccount,
  });
  const alternate = (await seller("seller/delivery-partners")).find(
    (x) => x.id !== partnerAccount,
  );
  await seller("seller/manual-delivery", {
    ...draft,
    revision: 5,
    action: "reassign",
    partnerAccount: alternate.id,
    priority: "Urgent",
  });
  assert.ok(
    !(await driver("partner/deliveries")).some((x) => x.id === draft.id),
  );
  assert.equal(
    (
      await rival(
        "partner/deliveries?limit=8&date=1999-01-01&priority=Urgent&status=Assigned",
      )
    ).length,
    0,
  );
  const job = (await rival("partner/deliveries")).find(
    (x) => x.id === draft.id,
  );
  assert.equal(job.manual_shipment.priority, "Urgent");
  assert.equal(job.manual_shipment.window.units, undefined);
  await driver(
    "partner/deliveries",
    { ...draft, revision: job.revision, action: "dispatch" },
    409,
  );
  await seller("seller/enquiries", {
    id: contactEnquiry.id,
    stage: "Follow-up",
    memo: "Call next week",
    followup: "2099-01-01",
  });
  assert.equal(
    (await seller("seller/enquiries?q=follow-up")).enquiries[0].memo,
    "Call next week",
  );
  assert.ok((await seller("seller/customers")).length);
  await back("seller/catalog", null, 403);
  await other("orders/" + draft.id + "/invoice?confirm=1", null, 404);
  assert.ok(
    (await back("orders/" + draft.id + "/invoice?confirm=1")).length > 400,
  );
  const revised = (await back("orders?q=" + draft.id))[0];
  assert.equal(revised.quotes.length, 2);
  assert.deepEqual(
    revised.quotes.map((v) => v.total),
    [555, 535],
  );
  assert.equal(revised.price, 535);
  assert.match(revised.discussion[0].message, /check freight/);
  assert.match(revised.quote_window.terms, /Cash on delivery/);
  assert.ok(
    (await back("orders/" + draft.id + "/invoice?version=1")).length > 500,
  );
  await other("orders/" + draft.id + "/invoice?version=1", null, 404);
  await rival("partner/availability", { available: false });
  assert.equal((await rival("partner/availability")).available, false);
  const fresh = await newRequest();
  await back("orders/message", {
    ...fresh,
    revision: 0,
    message: "Could you reduce the freight?",
  });
  await seller("seller/message", {
    ...fresh,
    revision: 1,
    message: "Yes, please review this offer.",
  });
  await seller("seller/orders", { ...pricing, ...fresh, revision: 2 });
  assert.equal((await back("orders?q=" + fresh.id))[0].discussion.length, 2);
  await back("orders/accept", { ...fresh, revision: 3 });
  await seller(
    "seller/manual-delivery",
    { ...fresh, action: "assign", revision: 4, partnerAccount: alternate.id },
    409,
  );
  await rival("partner/availability", { available: true });
  const task = (client, o, revision, action, extra = {}, status = 200) =>
    client(
      client === seller ? "seller/manual-delivery" : "partner/deliveries",
      { ...o, revision, action, ...extra },
      status,
    );
  await task(seller, fresh, 4, "assign", { partnerAccount });
  await task(driver, fresh, 5, "reject", { note: "Not on route" });
  await task(seller, fresh, 6, "reassign", { partnerAccount: alternate.id });
  await task(rival, fresh, 7, "accept");
  await task(rival, fresh, 8, "dispatch");
  await task(seller, fresh, 9, "reassign", { partnerAccount });
  assert.equal((await back("orders?q=" + fresh.id))[0].status, "Dispatched");
  await back("orders/cancel", { ...fresh, revision: 10 }, 409);
  await task(driver, fresh, 10, "accept");
  await task(driver, fresh, 11, "dispatch");
  await task(driver, fresh, 12, "out", dates);
  const handover = {
    cash: 535,
    early: "Buyer available",
    recipient: "Buyer Test",
    note: "Customer unable to access email",
  };
  await task(
    driver,
    fresh,
    13,
    "requestException",
    { ...handover, cash: 5 },
    409,
  );
  await task(driver, fresh, 13, "requestException", handover);
  await task(driver, fresh, 14, "approveException", handover, 403);
  await task(seller, fresh, 14, "approveException", handover, 403);
  await db.query("UPDATE shop_sessions SET approval_until=NULL");
  const approveCode = await authorize({
    id: fresh.id,
    revision: 14,
    kind: "approveException",
  });
  await task(seller, fresh, 14, "approveException", {
    ...handover,
    approval: approveCode,
  });
  assert.equal((await back("orders?q=" + fresh.id))[0].payments[0].amount, 535);
  assert.ok(
    (await seller("seller/performance")).some(
      (x) => Number(x.outstanding) === 1035,
    ),
  );
  await back("orders/reschedule", { ...draft, revision: 6, ...dates });
  await seller("seller/schedule", {
    ...draft,
    revision: 7,
    decision: "Approve",
  });
  await task(rival, draft, 8, "accept");
  await task(rival, draft, 9, "dispatch");
  await task(rival, draft, 10, "out", dates);
  await task(rival, draft, 11, "fail", { reason: "Recipient unavailable" });
  await task(rival, draft, 12, "return", { note: "Address inaccessible" });
  await task(seller, draft, 13, "receiveReturn");
  const returned = (await back("orders?q=" + draft.id))[0];
  assert.equal(returned.manual_shipment.status, "Returned");
  assert.equal(returned.payments.length, 0);
  const devices = await back("devices");
  assert.ok(devices.some((d) => d.current));
  await back("devices/remove", {
    id: devices.find((d) => !d.current).device_id,
  });
  const near = await newRequest();
  await seller("seller/orders", { ...pricing, id: near.id });
  const { workflow } = require("./cod.cjs");
  const reminders = workflow({
    api: { get() {} },
    post() {},
    rows: async (q, p) => (await db.query(q, p)).rows,
    todayInIndia: () => dates.from,
  });
  assert.ok((await reminders.remind()).some((x) => x.order_id === near.id));
  assert.equal((await reminders.remind()).length, 0);
  const decline = await newRequest();
  await seller("seller/orders", { ...pricing, id: decline.id });
  await db.query(
    "UPDATE shop_orders SET quote_window=quote_window||$2::jsonb WHERE id=$1",
    [decline.id, JSON.stringify({ expiry: "2010-01-01" })],
  );
  await back("orders/accept", { ...decline, revision: 1 }, 409);
  await back("orders/respond", {
    ...decline,
    revision: 1,
    decision: "Decline",
  });
  assert.equal((await back("orders?q=" + decline.id))[0].status, "Cancelled");
  await seller("seller/delivery-partners/disable", { id: partnerAccount });
  await driver("partner/deliveries", null, 403);
  await driver(
    "partner/deliveries",
    { id: idToShip, revision, action: "deliver" },
    403,
  );
  const shipped = await readShipmentOrder();
  assert.equal(
    shipped.manual_shipment.events[4].reason,
    "Recipient unavailable",
  );
  assert.deepEqual(shipped.manual_shipment.window, dates);
  assert.equal(
    (await other("orders")).some((o) => o.id === idToShip),
    false,
  );
  await seller(
    "seller/manual-delivery",
    { id: idToShip, revision, action: "deliver" },
    403,
  );
  const cash = {
    id: idToShip,
    revision,
    amount: 500,
    kind: "Settled",
    method: "COD",
    reference: "Daily cash book",
  };
  assert.equal((await readShipmentOrder()).payments[0].kind, "Collected");
  await seller("seller/payment", { ...cash, method: "UPI" }, 400);
  await seller("seller/payment", { ...cash, amount: 200 }, 409);
  await seller("seller/payment", cash, 403);
  async function authorize(c) {
    await seller("seller/approval", {
      id: c.id,
      revision: c.revision,
      action: c.kind,
    });
    return mail.get("seller@gmail.com");
  }
  cash.approval = await authorize(cash);
  await db.query(
    "ALTER TABLE shop_audit ADD CONSTRAINT audit_test CHECK (action NOT LIKE '%Settled%')",
  );
  await seller("seller/payment", cash, 500);
  assert.equal((await readShipmentOrder()).payments.length, 1);
  await db.query("ALTER TABLE shop_audit DROP CONSTRAINT audit_test");
  const settled = await Promise.allSettled([
    seller("seller/payment", cash),
    seller("seller/payment", cash),
  ]);
  assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(settled.find((r) => r.status === "rejected").reason.actual, 409);
  await seller("seller/payment", cash, 409);
  assert.equal((await readShipmentOrder()).payments.length, 2);
  assert.ok((await seller("seller/audit")).length);
  await t.test(
    "Phase 7 reports reconcile collections, restrict access and export",
    async () => {
      await back("seller/reports", null, 403);
      await rival("seller/reports?format=xlsx", null, 403);
      await browser()("seller/reports?format=pdf", null, 401);
      await seller("seller/reports?from=2026-02-30", null, 400);
      await seller("seller/reports?from=2026-04-01&to=2026-03-01", null, 400);
      const empty = await seller("seller/reports?to=2000-01-01");
      assert.equal(empty.stats.orders, 0);
      const result = await seller("seller/reports");
      const section = (k) => result.sections.find((x) => x.key === k).rows;
      assert.equal(result.stats.collected, 1035);
      assert.equal(result.stats.settled, 500);
      assert.equal(result.stats.due, 535);
      assert.equal(section("outstanding").length, 1);
      assert.equal(section("outstanding")[0][4], 535);
      assert.equal(
        section("partners").reduce((n, r) => n + r[6], 0),
        535,
      );
      assert.equal(
        section("monthly").reduce((n, r) => n + r[1], 0),
        result.stats.orders,
      );
      const file = await seller("seller/reports?format=xlsx");
      const book = new (require("exceljs").Workbook)();
      await book.xlsx.load(file);
      assert.equal(book.worksheets.length, 8);
      assert.equal(
        book.getWorksheet("Outstanding COD").getCell("E5").value,
        535,
      );
      const pdf = await seller("seller/reports?format=pdf");
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.ok(pdf.toString("latin1").includes("%%EOF"));
    },
  );
  const cat = await seller("seller/catalog");
  await seller("seller/catalog", { ...cat[0], hidden: true });
  assert.equal((await back("catalog")).length, 13);
  assert.equal("pins" in (await seller("seller/overview")).summary, false);
  await back("preferences", { saved: ["cumin"], addresses: [order] });
  assert.equal((await back("preferences")).addresses.length, 1);
  assert.ok((await back("notifications")).length);
  assert.ok((await seller("seller/notifications")).length);
  assert.ok((await rival("partner/notifications")).length);
  await back("changes?scope=admin", null, 403);
  assert.ok((await seller("changes?scope=admin")).latest);
  assert.ok((await rival("changes?scope=partner")).latest);
  const receipt = (await readShipmentOrder()).payments[0].receipt;
  assert.ok(
    (await back("orders/" + idToShip + "/invoice?receipt=" + receipt)).length >
      500,
  );
  await seller("seller/payment", {
    ...cash,
    revision: revision + 1,
    kind: "Refund approved",
  });
  await seller(
    "seller/payment",
    { ...cash, revision: revision + 2, kind: "Refund approved" },
    409,
  );
  await db.query("UPDATE shop_sessions SET approval_until=NULL");
  const refund = { ...cash, revision: revision + 2, kind: "Refunded" };
  refund.approval = await authorize(refund);
  await seller("seller/payment", refund);
  const reportAfterRefund = await seller("seller/reports");
  assert.equal(reportAfterRefund.stats.refunds, 500);
  assert.equal(reportAfterRefund.stats.due, 535);
  assert.equal(
    reportAfterRefund.stats.net,
    reportAfterRefund.stats.gross - 500,
  );
  assert.equal((await readShipmentOrder()).payments.at(-1).kind, "Refunded");
  await db.query("UPDATE shop_orders SET status='Cancelled' WHERE id=$1", [
    idToShip,
  ]);
  assert.ok(
    (await back("orders/" + idToShip + "/invoice?receipt=" + receipt)).length >
      400,
  );
  await other("orders/" + idToShip + "/invoice?receipt=" + receipt, null, 404);
  const photo =
    "data:image/webp;base64," +
    require("node:fs")
      .readFileSync("public/images/cumin480.webp")
      .toString("base64");
  const created = await seller("seller/catalog", {
    name: "Test cumin",
    size: "500 g",
    category: "Ground Spices",
    description: "Test only",
    image: photo,
  });
  const newItem = (await back("catalog")).find((x) => x.id === created.id);
  assert.ok(newItem.image);
  await seller("seller/catalog", { ...newItem, image: null, archived: true });
  assert.equal((await back("catalog")).length, 13);
  const publicUrl = url.replace("/api/", "/");
  assert.equal(
    (await fetch(publicUrl + "become-a-distributor")).url,
    publicUrl + "contact?topic=distributor",
  );
  assert.ok(
    !(await (await fetch(publicUrl + "sitemap.xml")).text()).includes(
      "become-a-distributor",
    ),
  );
  assert.match(
    await (await fetch(publicUrl + "sitemap.xml")).text(),
    /products\/cumin/,
  );
  assert.equal((await fetch(publicUrl + "no-such-page")).status, 404);
  assert.equal((await fetch(publicUrl + "health")).status, 200);
  await t.test(
    "pagination boundaries, filtered totals and global ordering",
    async () => {
      await db.query(
        `INSERT INTO shop_orders(id,customer,request_id,contact,lines,created,manual_workflow)
SELECT gen_random_uuid(),customer,gen_random_uuid(),contact,'[{"name":"PaginationFixture","qty":1}]',now()-i*interval '1 minute',true FROM shop_orders CROSS JOIN generate_series(1,100) i WHERE id=$1`,
        [idToShip],
      );
      const list = "orders?q=PaginationFixture";
      const compact = await back(list + "&limit=8&offset=96");
      assert.deepEqual(
        [compact.total, compact.offset, compact.length],
        [100, 96, 4],
      );
      for (const offset of [0, 50]) {
        const report = await seller(
          "seller/" + list + "&summary=1&offset=" + offset,
        );
        assert.equal(report.items.length, 50);
        assert.equal(Number(report.summary.period_total), 100);
        assert.equal(Number(report.summary.received), 100);
      }
      await db.query(
        "UPDATE shop_orders SET status='Delivered',price=250 WHERE lines::text LIKE '%PaginationFixture%'",
      );
      for (const start of [0, 50]) {
        const { summary } = await seller(
          "seller/" +
            list +
            "&summary=1&days=7&status=Delivered&offset=" +
            start,
        );
        assert.equal(Number(summary.revenue), 25000);
        assert.deepEqual(summary.top, [["PaginationFixture", 100]]);
      }
      const snapshot = await seller("seller/reports");
      const demand = snapshot.sections
        .find((x) => x.key === "products")
        .rows.find((r) => r[0] === "PaginationFixture");
      assert.deepEqual(demand.slice(2), [100, 100, 100]);
      const first = await back(list);
      const last = await back(list + "&offset=50");
      assert.deepEqual(
        [
          first.total,
          first.offset,
          first.length,
          last.total,
          last.offset,
          last.length,
        ],
        [100, 0, 50, 100, 50, 50],
      );
      assert.equal(new Set([...first, ...last].map((o) => o.id)).size, 100);
      assert.equal((await back(list + "&offset=100")).offset, 50);
      const oldest = await seller("seller/" + list + "&sort=oldest");
      assert.equal(oldest[0].id, last.at(-1).id);
      assert.equal(oldest.total, 100);
      const empty = await seller(
        "seller/" + list + "&status=Cancelled&offset=50",
      );
      assert.deepEqual([empty.total, empty.offset, empty.length], [0, 0, 0]);
    },
  );
  await t.test(
    "public and private routes round trip and nested links load directly",
    async () => {
      const routes = require("./public/routes.js");
      for (const [key, id] of Object.entries({
        ...routes.routes,
        ...routes.privateRoutes,
      })) {
        assert.equal(routes.path(id), "/" + key);
        assert.equal(routes.id(key), id);
        const response = await fetch(publicUrl + key);
        assert.equal(response.status, 200, key);
        assert.equal(response.headers.has("x-powered-by"), false);
        assert.match(
          response.headers.get("content-security-policy"),
          /form-action 'self';/,
        );
        if (Object.hasOwn(routes.privateRoutes, key))
          assert.equal(response.headers.get("cache-control"), "no-store", key);
        assert.ok(
          (await response.text()).includes('data-start="' + id + '"'),
          key,
        );
      }
      assert.equal((await fetch(publicUrl + "recipes/13")).status, 404);
      assert.equal(
        (await fetch(publicUrl + "products/cumin/?page=2")).url,
        publicUrl + "products/cumin?page=2",
      );
    },
  );
  await t.test(
    "encrypted backup round trip into an empty database",
    async () => {
      const { snapshot, restore } = require("./backup.cjs");
      const key = require("node:crypto").randomBytes(32);
      const archive = await snapshot(db, key);
      const target = new PGlite();
      try {
        const damaged = Buffer.from(archive);
        damaged[damaged.length - 1] ^= 1;
        await assert.rejects(restore(target, key, damaged));
        await restore(target, key, archive);
        for (const table of [
          "shop_orders",
          "shop_catalog",
          "shop_audit",
          "shop_delivery_partners",
          "shop_customers",
          "shop_updates",
          "shop_enquiries",
        ]) {
          const sql = "SELECT count(*) AS n FROM " + table;
          assert.deepEqual(
            (await target.query(sql)).rows,
            (await db.query(sql)).rows,
          );
        }
        assert.equal(
          (
            await target.query(
              "SELECT 1 FROM shop_sessions UNION ALL SELECT 1 FROM shop_codes",
            )
          ).rows.length,
          0,
        );
        await assert.rejects(restore(target, key, archive), /empty database/);
      } finally {
        await target.close();
      }
    },
  );
  await seller("activity", {});
  await db.query(
    "UPDATE shop_sessions SET seen=now()-interval '31 minutes' WHERE customer IN (SELECT id FROM shop_customers WHERE google_sub='seller')",
  );
  await seller("seller/orders", null, 401);
  await seller("activity", {}, 401);
  await back("logout-all", {});
  await googleUser("orders", null, 401);
  const film = await fetch(url.replace("api/", "images/spices-film.mp4"), {
    headers: { Range: "bytes=0-63" },
  });
  assert.equal(film.status, 206);
  assert.equal((await film.arrayBuffer()).byteLength, 64);
});

test("versioned migrations preserve catalog edits and existing data", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const { migrate } = require("./operations.cjs");
  await migrate(db);
  await db.query("UPDATE shop_catalog SET version=8 WHERE id='cumin'");
  await migrate(db);
  assert.equal(
    (await db.query("SELECT version FROM shop_catalog WHERE id='cumin'"))
      .rows[0].version,
    8,
  );
  assert.equal((await db.query("SELECT * FROM shop_catalog")).rows.length, 14);
});
test("production rejects incomplete settings", async () => {
  await assert.rejects(
    () => build({ env: { NODE_ENV: "production" } }),
    /Production requires/,
  );
});

test("COD screens distinguish partner handover, exception review and customer receipt", () => {
  const fs = require("node:fs"),
    vm = require("node:vm");
  const sandbox = vm.createContext({});
  for (const file of ["ui", "operations", "cod", "seller"])
    vm.runInContext(fs.readFileSync("public/" + file + ".js", "utf8"), sandbox);
  const w = { from: "2099-01-01", to: "2099-01-02" };
  const o = {
    id: randomUUID(),
    manual_workflow: true,
    revision: 1,
    status: "Dispatched",
    price: 500,
    manual_shipment: { status: "Out for delivery", window: w, events: [] },
  };
  const html = sandbox.shipmentCard(o, true);
  assert.match(html, /Cash collected in full/);
  assert.match(html, /Customer delivery code/);
  assert.doesNotMatch(
    sandbox.shipmentCard({ ...o, email: "test@example.test" }, true, [
      { active: true, available: true },
    ]),
    /data-shipment-action="deliver"/,
  );
  o.manual_shipment.status = "Exception requested";
  assert.match(
    sandbox.shipmentCard({ ...o, email: "test@example.test" }, true),
    /Email approval code/,
  );
  assert.doesNotMatch(sandbox.shipmentCard(o, true), /Approve handover/);
  o.payments = [
    { kind: "Collected", method: "COD", amount: 500, receipt: randomUUID() },
  ];
  assert.match(sandbox.payments(o), /Receipt PDF/);
  assert.doesNotMatch(sandbox.payments(o), /Reconcile/);
  assert.match(sandbox.payments(o, true), /Reconcile/);
  assert.doesNotMatch(sandbox.payments(o, true), /UPI|Bank transfer/);
  o.status = "Priced";
  o.lines = [{ name: "Cumin", qty: 2 }];
  Object.assign(w, {
    units: [250],
    discount: 0,
    freight: 0,
    tax: 0,
    expiry: w.from,
  });
  o.quotes = [
    { total: 600, terms: { ...w, freight: 100 } },
    { total: 500, terms: w },
  ];
  assert.match(sandbox.quoteDesk(o), /Download v2/);
  assert.match(sandbox.quoteDesk(o), /₹100 less/);
  assert.match(sandbox.quoteDesk(o), /Quote discussion/);
});

test("a checkout retry survives reload and successful repeat orders get a new key", async () => {
  const vm = require("node:vm"),
    src = require("node:fs").readFileSync("public/dashboard.js", "utf8");
  const storage = new Map();
  const reload = () =>
    vm.runInNewContext(src + "\npendingCheckout", {
      crypto: require("node:crypto").webcrypto,
      TextEncoder,
      sessionStorage: {
        getItem: (k) => storage.get(k),
        setItem: (k, v) => storage.set(k, v),
        removeItem: (k) => storage.delete(k),
      },
    });
  const order = {
    email: "buyer@example.test",
    items: [{ id: "cumin", qty: 2 }],
  };
  const pending = await reload()(order);
  assert.equal((await reload()(order)).id, pending.id);
  assert.notEqual(
    (await reload()({ ...order, items: [{ id: "cumin", qty: 3 }] })).id,
    pending.id,
  );
  assert.ok(!JSON.stringify([...storage]).includes(order.email));
  pending.complete();
  assert.notEqual((await reload()(order)).id, pending.id);
});

test("DB-less mode serves clean catalog, health status, and safe 404/503 guards", async (t) => {
  const origin = "http://localhost:3000";
  const app = await build({ db: null, env: { APP_ORIGIN: origin } });
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = (await app.getUrl()) + "/";

  const healthRes = await fetch(base + "health");
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { ready: true, database: false });

  const catalogRes = await fetch(base + "api/catalog");
  assert.equal(catalogRes.status, 200);
  const catalog = await catalogRes.json();
  assert.equal(catalog.length, 14);
  assert.ok(catalog.every((p) => p.image === null));

  const seedsRes = await fetch(base + "products/seeds");
  assert.equal(seedsRes.status, 200);
  const seedsHtml = await seedsRes.text();
  assert.match(seedsHtml, /\/images\/seeds1080\.webp/);
  assert.doesNotMatch(seedsHtml, /hd\.webp/);

  for (const route of ["products/besan-flours", "products/methi", "products/teja-100g"]) {
    assert.equal((await fetch(base + route)).status, 200, route);
  }

  assert.equal((await fetch(base + "api/image/cumin")).status, 404);
});

test("partial preferences, approval mail failure rollback, expired quote note edits, LIKE escaping, and empty PDF reports", async (t) => {
  const db = new PGlite();
  const mail = new Map();
  const sent = [];
  let failDeliver = false;
  const origin = "http://localhost:3000";
  const env = {
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: "test",
    SELLER_GOOGLE_SUB: "seller",
    AUTH_SECRET: randomUUID(),
    EMAIL_FROM: "test",
    RESEND_API_KEY: "stub",
  };
  let claims;
  const google = {
    verifyIdToken: async () => ({ getPayload: () => claims }),
  };
  const app = await build({
    db,
    env,
    google,
    notify: async (_, to, body, key) => sent.push({ to, ...body, key }),
    deliver: async (_, email, code) => {
      if (failDeliver) {
        failDeliver = false;
        throw Error("mail down");
      }
      mail.set(email, code);
    },
  });
  await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const url = (await app.getUrl()) + "/api/";
  function browser() {
    const jar = {};
    return async (path, body, status = 200) => {
      const r = await fetch(url + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          cookie: Object.entries(jar)
            .map((k) => k.join("="))
            .join("; "),
        },
        body: body && JSON.stringify(body),
      });
      for (const c of r.headers.getSetCookie()) {
        const [name, val] = c.split(";")[0].split("=");
        jar[name] = val;
      }
      const data = /application\/(pdf|vnd\.openxmlformats)/.test(
        r.headers.get("content-type"),
      )
        ? Buffer.from(await r.arrayBuffer())
        : await r.json();
      assert.equal(r.status, status, path);
      return data;
    };
  }

  const buyer = browser();
  const email = "fresh@gmail.com";
  await buyer("email/start", { email });
  await buyer("email/verify", { email, code: mail.get(email) });

  // Fresh user partial preferences updates succeed; invalid types return 400.
  assert.equal(
    (await buyer("preferences", { emailUpdates: false })).emailUpdates,
    false,
  );
  const savedAddr = {
    name: "Fresh Buyer",
    phone: "9000000000",
    street: "Test Street",
    city: "Silchar",
    pin: "788005",
  };
  const updatedPrefs = await buyer("preferences", { addresses: [savedAddr] });
  assert.equal(updatedPrefs.addresses.length, 1);
  assert.deepEqual(updatedPrefs.saved, []);
  assert.equal(updatedPrefs.emailUpdates, false);
  await buyer("preferences", { saved: "bad" }, 400);

  // Create order & enquiry for LIKE wildcard and expired quote note tests.
  const { id } = await buyer(
    "orders",
    {
      ...savedAddr,
      email,
      requestId: randomUUID(),
      items: [{ id: "cumin", qty: 2 }],
    },
    201,
  );
  await buyer(
    "enquiries",
    {
      requestId: randomUUID(),
      source: "Contact",
      category: "Delivery",
      name: "Plain Contact",
      city: "Silchar",
      email: "plain@example.com",
      message: "Simple enquiry without wildcards.",
    },
    201,
  );

  // LIKE wildcard characters must not match unrelated records.
  assert.deepEqual(await buyer("orders?q=%25"), []);
  assert.deepEqual(await buyer("orders?q=_"), []);

  const seller = browser();
  claims = {
    email: "seller@gmail.com",
    email_verified: true,
    sub: "seller",
    nonce: (await seller("session")).nonce,
  };
  await seller("google", { credential: "valid" });
  assert.deepEqual((await seller("seller/enquiries?q=_")).enquiries, []);
  assert.deepEqual((await seller("seller/enquiries?q=%25")).enquiries, []);

  // Failed approval mail delivery returns 503 and clears cooldown immediately.
  failDeliver = true;
  await seller(
    "seller/approval",
    { id, revision: 0, action: "Settled" },
    503,
  );
  await seller("seller/approval", { id, revision: 0, action: "Settled" }, 200);
  assert.ok(/^\d{6}$/.test(mail.get("seller@gmail.com")));

  // Price the order, expire quote in DB, then verify note-only edit succeeds.
  const futureQuote = {
    units: [210],
    freight: 80,
    tax: 0,
    discount: 0,
    expiry: "2099-01-15",
  };
  await seller("seller/orders", {
    id,
    revision: 0,
    status: "Priced",
    price: 500,
    tracking: "",
    internal_note: "",
    from: "2099-01-15",
    to: "2099-01-16",
    stockChecked: true,
    quote: futureQuote,
  });
  const expiredTerms = { ...futureQuote, from: "2020-01-15", to: "2020-01-16", expiry: "2020-01-15" };
  await db.query(
    "UPDATE shop_orders SET quote_window=quote_window||$2::jsonb WHERE id=$1",
    [id, JSON.stringify({ from: "2020-01-15", to: "2020-01-16", expiry: "2020-01-15" })],
  );
  const sentBefore = sent.length;
  await seller("seller/orders", {
    id,
    revision: 1,
    status: "Priced",
    price: 500,
    tracking: "",
    internal_note: "Private follow-up note",
    from: expiredTerms.from,
    to: expiredTerms.to,
    stockChecked: false,
    quote: { ...futureQuote, expiry: expiredTerms.expiry },
  });
  const [afterNote] = await seller("seller/orders?q=" + id);
  assert.equal(afterNote.internal_note, "Private follow-up note");
  assert.equal(afterNote.quotes.length, 1);
  assert.equal(sent.length, sentBefore);

  // Changing quote values with expired dates must still be rejected.
  await seller(
    "seller/orders",
    {
      id,
      revision: 2,
      status: "Priced",
      price: 510,
      tracking: "",
      internal_note: "Private follow-up note",
      from: expiredTerms.from,
      to: expiredTerms.to,
      stockChecked: true,
      quote: { ...futureQuote, freight: 90, expiry: expiredTerms.expiry },
    },
    400,
  );

  // Empty report PDF produces valid PDF output.
  const emptyPdf = await seller("seller/reports?to=2000-01-01&format=pdf");
  assert.equal(emptyPdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(emptyPdf.toString("latin1").includes("%%EOF"));
});

test("hidden photo authorization, WebP header validation, Excel formula neutralization, JSON API 404, and backslash redirect guard", async (t) => {
  const db = new PGlite();
  const mail = new Map();
  const origin = "http://localhost:3000";
  const env = {
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: "test",
    SELLER_GOOGLE_SUB: "seller",
    AUTH_SECRET: randomUUID(),
    EMAIL_FROM: "test",
    RESEND_API_KEY: "stub",
  };
  let claims;
  const app = await build({
    db,
    env,
    google: {
      verifyIdToken: async () => ({ getPayload: () => claims }),
    },
    notify: async () => {},
    deliver: async (_, email, code) => mail.set(email, code),
  });
  await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const baseUrl = await app.getUrl();
  const apiUrl = baseUrl + "/api/";

  function client() {
    const jar = {};
    const cookie = () =>
      Object.entries(jar)
        .map((k) => k.join("="))
        .join("; ");
    const save = (r) => {
      for (const c of r.headers.getSetCookie()) {
        const [name, val] = c.split(";")[0].split("=");
        jar[name] = val;
      }
    };
    const json = async (p, body, status = 200) => {
      const r = await fetch(apiUrl + p, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          cookie: cookie(),
        },
        body: body && JSON.stringify(body),
      });
      save(r);
      const data = /application\/(pdf|vnd\.openxmlformats)/.test(
        r.headers.get("content-type"),
      )
        ? Buffer.from(await r.arrayBuffer())
        : await r.json();
      assert.equal(r.status, status, p);
      return data;
    };
    const raw = (p) => fetch(baseUrl + p, { headers: { cookie: cookie() } });
    return { json, raw };
  }

  const seller = client();
  const buyer = client();
  claims = {
    email: "seller@gmail.com",
    email_verified: true,
    sub: "seller",
    nonce: (await seller.json("session")).nonce,
  };
  await seller.json("google", { credential: "valid" });

  await buyer.json("email/start", { email: "buyer2@gmail.com" });
  await buyer.json("email/verify", {
    email: "buyer2@gmail.com",
    code: mail.get("buyer2@gmail.com"),
  });

  // 1. Fake WebP upload missing "RIFF" header bytes 0-3 is rejected with 400.
  const fakeWebp =
    "data:image/webp;base64," +
    Buffer.from("FAKE0000WEBPextra").toString("base64");
  await seller.json(
    "seller/catalog",
    {
      name: "Fake photo item",
      size: "100 g",
      category: "Ground Spices",
      description: "Should fail validation",
      image: fakeWebp,
    },
    400,
  );

  // 2. Hidden uploaded catalog photo returns 404 publicly and for buyers, 200 for seller.
  const validWebp =
    "data:image/webp;base64," +
    require("node:fs")
      .readFileSync("public/images/cumin480.webp")
      .toString("base64");
  const created = await seller.json("seller/catalog", {
    name: "Secret reserve",
    size: "250 g",
    category: "Ground Spices",
    description: "Private draft product",
    hidden: true,
    image: validWebp,
  });
  assert.equal((await fetch(baseUrl + "/api/image/" + created.id)).status, 404);
  assert.equal((await buyer.raw("/api/image/" + created.id)).status, 404);
  assert.equal((await seller.raw("/api/image/" + created.id)).status, 200);

  // 3. Excel report neutralizes leading formula characters in buyer name.
  await buyer.json(
    "orders",
    {
      name: "=SUM(1,2)",
      phone: "9000000001",
      street: "Unit 1",
      city: "Silchar",
      pin: "788001",
      email: "buyer2@gmail.com",
      requestId: randomUUID(),
      items: [{ id: "cumin", qty: 1 }],
    },
    201,
  );
  const xlsx = await seller.json("seller/reports?format=xlsx");
  const book = new (require("exceljs").Workbook)();
  await book.xlsx.load(xlsx);
  const values = [];
  for (const sheet of book.worksheets) {
    sheet.eachRow((row) => row.eachCell((cell) => values.push(cell.value)));
  }
  assert.ok(values.includes("'=SUM(1,2)"));
  assert.ok(!values.includes("=SUM(1,2)"));

  // 4. Unknown /api/* route returns JSON 404.
  const missingApi = await fetch(baseUrl + "/api/nonexistent");
  assert.equal(missingApi.status, 404);
  assert.match(missingApi.headers.get("content-type") || "", /application\/json/);
  assert.deepEqual(await missingApi.json(), { message: "Not found." });

  // 5. Backslash path does not trigger a 308 redirect to an external host.
  const u = new URL(baseUrl);
  const backslashStatus = await new Promise((resolve, reject) => {
    const req = require("node:http").get(
      { hostname: u.hostname, port: u.port, path: "/\\evil.com/" },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode, location: res.headers.location });
      },
    );
    req.on("error", reject);
  });
  assert.notEqual(backslashStatus.status, 308);
  assert.ok(!String(backslashStatus.location || "").includes("evil.com"));
});

test("compression, range pass-through, immutable versioned caching, preloads, and demo adapter compatibility", async (t) => {
  const http = require("node:http");
  const zlib = require("node:zlib");
  const fs = require("node:fs");
  const app = await build({ db: null, env: { APP_ORIGIN: "http://localhost:3000" } });
  await app.init();
  assert.equal(typeof app.getHttpAdapter().getInstance(), "function");
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const baseUrl = await app.getUrl();
  const u = new URL(baseUrl);

  const rawGet = (reqPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.get(
        { hostname: u.hostname, port: u.port, path: reqPath, headers },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      );
      req.on("error", reject);
    });

  // 1. Brotli & Gzip compression on HTML, JS, and JSON API
  const htmlBr = await rawGet("/", { "Accept-Encoding": "br, gzip" });
  assert.equal(htmlBr.status, 200);
  assert.equal(htmlBr.headers["content-encoding"], "br");
  assert.match(String(htmlBr.headers.vary || ""), /accept-encoding/i);
  const html = zlib.brotliDecompressSync(htmlBr.body).toString("utf8");
  const vMatch = html.match(/<meta name="mm-v" content="([a-f0-9]{8})">/);
  assert.ok(vMatch, "Expected mm-v meta tag in HTML");
  const v = vMatch[1];
  assert.match(html, new RegExp(`app\\.js\\?v=${v}`));
  assert.match(html, new RegExp(`motion-poster\\.webp\\?v=${v}`));
  assert.match(html, /rel="preload" href="\/api\/catalog" as="fetch"/);
  assert.doesNotMatch(
    html,
    /<script(?![^>]*application\/ld\+json)(?![^>]*\bsrc=)[^>]*>/,
    "HTML should contain no inline executable scripts",
  );

  const jsGz = await rawGet(`/app.js?v=${v}`, { "Accept-Encoding": "gzip" });
  assert.equal(jsGz.status, 200);
  assert.equal(jsGz.headers["content-encoding"], "gzip");
  assert.match(String(jsGz.headers.vary || ""), /accept-encoding/i);
  assert.equal(
    jsGz.headers["cache-control"],
    "public, max-age=31536000, immutable",
  );
  assert.equal(
    zlib.gunzipSync(jsGz.body).toString("utf8"),
    fs.readFileSync("public/app.js", "utf8"),
  );

  const jsUnversioned = await rawGet("/app.js", { "Accept-Encoding": "identity" });
  assert.equal(jsUnversioned.status, 200);
  assert.equal(
    jsUnversioned.headers["cache-control"],
    "public, max-age=0, must-revalidate",
  );

  const apiBr = await rawGet("/api/catalog", { "Accept-Encoding": "br" });
  assert.equal(apiBr.status, 200);
  assert.equal(apiBr.headers["content-encoding"], "br");
  assert.match(String(apiBr.headers.vary || ""), /accept-encoding/i);
  const catalog = JSON.parse(zlib.brotliDecompressSync(apiBr.body).toString("utf8"));
  assert.equal(catalog.length, 14);

  // 2. Multi-chunk static SVG (>64 KB) streams cleanly without drain deadlock
  const svgRes = await rawGet("/images/brand.svg", {
    "Accept-Encoding": "br, gzip",
  });
  assert.equal(svgRes.status, 200);
  assert.equal(svgRes.headers["content-encoding"], "br");
  assert.ok(
    zlib
      .brotliDecompressSync(svgRes.body)
      .equals(fs.readFileSync("public/images/brand.svg")),
  );

  // 3. Binary Range requests bypass compression
  const rangeRes = await rawGet("/images/spices-film.mp4", {
    "Accept-Encoding": "br, gzip",
    Range: "bytes=0-63",
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers["content-encoding"], undefined);
  assert.equal(rangeRes.body.length, 64);
});

test("NestJS Swagger OpenAPI, DTO ValidationPipe, SellerGuard, and CronGuard enforce contracts", async (t) => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  const cronSecret = "test-cron-secret-value-12345";
  const origin = "http://localhost:3000";
  const app = await build({
    db,
    env: {
      APP_ORIGIN: origin,
      AUTH_SECRET: "x".repeat(32),
      GOOGLE_CLIENT_ID: "client",
      SELLER_GOOGLE_SUB: "seller",
      RESEND_API_KEY: "test",
      EMAIL_FROM: "shop@example.com",
      CRON_SECRET: cronSecret,
      SERVE_LEGACY_PUBLIC: "false",
    },
    deliver: async () => {},
    notify: async () => {},
  });
  await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const baseUrl = await app.getUrl();

  // 1. Swagger OpenAPI document is live and exposes key NestJS endpoints
  const docsRes = await fetch(baseUrl + "/api/docs-json");
  assert.equal(docsRes.status, 200);
  const spec = await docsRes.json();
  assert.equal(spec.info.title, "Maharaja Masala API");
  for (const route of [
    "/api/catalog",
    "/api/orders",
    "/api/seller/reports",
    "/api/internal/cron",
    "/health",
  ]) {
    assert.ok(spec.paths[route], "Missing OpenAPI path: " + route);
  }

  // 2. DTO ValidationPipe rejects malformed payloads with 400
  const badEmail = await fetch(baseUrl + "/api/email/start", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "not-an-email" }),
  });
  assert.equal(badEmail.status, 400);

  // 3. @UseGuards(SellerGuard) rejects unauthenticated seller requests with 401
  const noSeller = await fetch(baseUrl + "/api/seller/overview");
  assert.equal(noSeller.status, 401);

  // 4. POST /api/internal/cron skips Origin CSRF but enforces X-Cron-Secret
  const cronDenied = await fetch(baseUrl + "/api/internal/cron", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(cronDenied.status, 401);

  const cronAllowed = await fetch(baseUrl + "/api/internal/cron", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Cron-Secret": cronSecret,
    },
    body: "{}",
  });
  assert.equal(cronAllowed.status, 200);
  const cronBody = await cronAllowed.json();
  assert.equal(typeof cronBody.reminded, "number");
  assert.equal(typeof cronBody.retried, "number");

  // 5. Pure API mode serves /health, /robots.txt, and /sitemap.xml directly from HealthController
  const h = await fetch(baseUrl + "/health");
  assert.equal(h.status, 200);
  assert.equal((await h.json()).database, "ok");
  const robots = await fetch(baseUrl + "/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Sitemap:/);
  const sitemap = await fetch(baseUrl + "/sitemap.xml");
  assert.equal(sitemap.status, 200);
  assert.match(await sitemap.text(), /\/products\/besan/);
});

test("guest phone order auto-creates saved account and supports hybrid seller call actions", async (t) => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  const origin = "http://localhost:3000";
  let claims = null;
  let mailSent = 0;
  const app = await build({
    db,
    env: {
      APP_ORIGIN: origin,
      AUTH_SECRET: "y".repeat(32),
      GOOGLE_CLIENT_ID: "client",
      SELLER_GOOGLE_SUB: "seller-call",
      RESEND_API_KEY: "test",
      EMAIL_FROM: "shop@example.com",
      SERVE_LEGACY_PUBLIC: "false",
    },
    google: {
      verifyIdToken: async () => ({ getPayload: () => claims }),
    },
    deliver: async () => {
      mailSent += 1;
    },
    notify: async () => {
      mailSent += 1;
    },
  });
  await app.listen(0, "127.0.0.1");
  t.after(async () => {
    await app.close();
    await db.close();
  });
  const baseUrl = (await app.getUrl()) + "/api/";
  const makeClient = () => {
    const jar = {};
    return async (path, body, expected = 200) => {
      const r = await fetch(baseUrl + path, {
        method: body ? "POST" : "GET",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          cookie: Object.entries(jar)
            .map(([k, v]) => `${k}=${v}`)
            .join("; "),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const c of r.headers.getSetCookie()) {
        const [k, v] = c.split(";")[0].split("=");
        jar[k] = v;
      }
      const data = await r.json();
      assert.equal(r.status, expected, `${path}: ${JSON.stringify(data)}`);
      return data;
    };
  };

  const guest = makeClient();
  const payload = {
    requestId: randomUUID(),
    name: "Neha Das",
    phone: "9876543211",
    street: "10 Tarapur",
    city: "Silchar",
    pin: "788003",
    items: [{ id: "seeds", qty: 1 }],
  };
  await guest("orders/guest", { ...payload, phone: "1234" }, 400);
  const created = await guest("orders/guest", payload, 201);
  assert.equal(created.created, true);
  assert.equal(created.guestAccount, true);

  // Returning guest has saved profile and order history via cookie
  const sess = await guest("session");
  assert.equal(sess.user.profile.phone, "9876543211");
  assert.match(sess.user.email, /@guest\.maharajamasala\.local$/);
  const hist = await guest("orders");
  assert.equal(hist.length, 1);
  assert.equal(hist[0].id, created.id);
  // No email should be attempted to synthetic .local domain
  assert.equal(mailSent, 0);

  // Seller signs in and declines unserviceable small order
  const seller = makeClient();
  claims = {
    email: "owner@gmail.com",
    email_verified: true,
    sub: "seller-call",
    nonce: (await seller("session")).nonce,
  };
  await seller("google", { credential: "valid" });
  const dec = await seller("seller/call-action", {
    id: created.id,
    revision: 0,
    action: "declineUnserviceable",
    note: "Small order not serviceable in this area",
  });
  assert.equal(dec.status, "Cancelled");

  // Second guest order: confirmByCall -> dispatchByCall -> deliverByCall
  const guest2 = makeClient();
  const ord2 = await guest2(
    "orders/guest",
    {
      requestId: randomUUID(),
      name: "Bikash Roy",
      phone: "9876543222",
      street: "22 Ambicapatty",
      city: "Silchar",
      pin: "788004",
      items: [{ id: "turmeric", qty: 10 }],
    },
    201,
  );
  const confirmed = await seller("seller/call-action", {
    id: ord2.id,
    revision: 0,
    action: "confirmByCall",
    price: 850,
    note: "Confirmed total over phone",
  });
  assert.equal(confirmed.status, "Confirmed");
  assert.equal(confirmed.price, 850);

  const dispatched = await seller("seller/call-action", {
    id: ord2.id,
    revision: confirmed.revision,
    action: "dispatchByCall",
    tracking: "Van #1",
    note: "Sent via local van",
  });
  assert.equal(dispatched.status, "Dispatched");

  const delivered = await seller("seller/call-action", {
    id: ord2.id,
    revision: dispatched.revision,
    action: "deliverByCall",
    note: "Cash received",
  });
  assert.equal(delivered.status, "Delivered");
  assert.equal(mailSent, 0);
});




test("film playback, seeking and range validation on static assets", async () => {
  const { filmResponse, filmSizes } = await import("./apps/web/film-range.mjs");
  for (const [path, size] of filmSizes) {
    const bytes = require("node:fs").readFileSync(__dirname + "/apps/web/public" + path);
    assert.equal(bytes.length, size, "Update filmSizes for " + path);
    const request = new Request("https://example.org" + path, { headers: { Range: "bytes=1-127" } });
    const partial = await filmResponse(request, new Response(bytes));
    assert.equal(partial.status, 206);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(1, 128));
  }
  const asset = () => new Response("0123456789", { headers: { "Content-Length": "10" } });
  const get = (range, extra = {}) => filmResponse(new Request("https://example.org/", {
    headers: { Range: range, ...extra },
  }), asset());
  for (const [range, expected, bounds] of [
    ["0-", "0123456789", "0-9"], ["2-4", "234", "2-4"],
    ["-2", "89", "8-9"], ["8-20", "89", "8-9"],
  ]) {
    const response = await get("bytes=" + range);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Range"), "bytes " + bounds + "/10");
    assert.equal(response.headers.get("Content-Length"), String(expected.length));
    assert.equal(await response.text(), expected);
  }
  assert.equal((await get("bytes=10-")).status, 416);
  assert.equal((await get("bytes=0-2,4-5")).status, 200);
  assert.equal((await get("bytes=0-2", { "If-Range": "stale" })).status, 200);
});
