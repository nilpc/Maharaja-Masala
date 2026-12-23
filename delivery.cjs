const { randomUUID } = require("node:crypto");
const {
  check,
  emailOf,
  isId,
  checkOrderVersion,
  todayInIndia,
  deliveryWindow,
} = require("./validation.cjs");

function createDelivery({
  api,
  post,
  one,
  rows,
  required,
  requirePartner,
  change,
  ops,
  cod,
  env,
  paged,
  offset,
}) {
  async function updateDelivery(req, res, partnerId = null) {
    const { id, revision, action } = req.body;
    checkOrderVersion(id, revision);
    const order = await one(
      "SELECT customer,price,payments,reschedule,status,cancellation,manual_workflow,manual_shipment,quote_window,delivery_partner FROM shop_orders WHERE id=$1 AND revision=$2 AND ($3::uuid IS NULL OR delivery_partner=$3)",
      [id, revision, partnerId],
    );
    check(
      order?.manual_workflow && order.cancellation !== "Requested",
      "This delivery cannot be updated. Reopen the order.",
      409,
    );
    const previous = order.manual_shipment;
    const steps = {
      reassign: [previous?.status, "Assigned", order.status, order.status],
      accept: ["Assigned", "Accepted", order.status, order.status],
      reject: ["Assigned", "Rejected", order.status, order.status],
      requestException: [
        "Out for delivery",
        "Exception requested",
        "Dispatched",
        "Dispatched",
      ],
      approveException: [
        "Exception requested",
        "Delivered",
        "Dispatched",
        "Delivered",
      ],
      denyException: [
        "Exception requested",
        "Out for delivery",
        "Dispatched",
        "Dispatched",
      ],
      return: [
        "Delivery attempt failed",
        "Returning",
        "Dispatched",
        "Dispatched",
      ],
      receiveReturn: ["Returning", "Returned", "Dispatched", "Closed"],
      renew: [
        "Out for delivery",
        "New delivery code",
        "Dispatched",
        "Dispatched",
      ],
      assign: [null, "Assigned", "Confirmed", "Confirmed"],
      dispatch: ["Accepted", "Dispatched", order.status, "Dispatched"],
      out: ["Dispatched", "Out for delivery", "Dispatched", "Dispatched"],
      fail: [
        "Out for delivery",
        "Delivery attempt failed",
        "Dispatched",
        "Dispatched",
      ],
      retry: [
        "Delivery attempt failed",
        "Retry scheduled",
        "Dispatched",
        "Dispatched",
      ],
      retryOut: [
        "Retry scheduled",
        "Out for delivery",
        "Dispatched",
        "Dispatched",
      ],
      deliver: ["Out for delivery", "Delivered", "Dispatched", "Delivered"],
    };
    check(
      typeof action === "string" && Object.hasOwn(steps, action),
      "Invalid delivery action.",
    );
    check(
      !partnerId || !["assign", "reassign"].includes(action),
      "Only the seller can assign deliveries.",
      403,
    );
    check(
      partnerId
        ? !["approveException", "denyException", "receiveReturn"].includes(
            action,
          )
        : !["accept", "reject", "deliver", "requestException"].includes(action),
      "Use the authorized account.",
      403,
    );
    check(!order.reschedule, "Review the schedule request first.", 409);
    check(
      ["Confirmed", "Dispatched"].includes(order.status),
      "This job has ended.",
      409,
    );
    const [expected, next, expectedOrder, nextOrder] = steps[action];
    check(
      (previous?.status ?? null) === expected && order.status === expectedOrder,
      "This delivery stage has changed.",
      409,
    );

    if (action === "accept" && previous?.acceptBy)
      check(
        Date.parse(previous.acceptBy) >= Date.now(),
        "This assignment expired.",
        409,
      );
    if (action === "renew") {
      const allowed = await one(
        "SELECT id FROM shop_orders WHERE id=$1 AND (valid_until IS NULL OR valid_until<=now()+interval '29 minutes')",
        [id],
      );
      check(
        allowed,
        "Wait one minute before requesting a new delivery code.",
        429,
      );
    }
    let shipment = previous;
    let assigned = order.delivery_partner;
    if (action === "reassign")
      check(
        previous &&
          !["Exception requested", "Returning"].includes(previous.status) &&
          ["Confirmed", "Dispatched"].includes(order.status) &&
          String(req.body.partnerAccount).toLowerCase() !== assigned,
        "Choose another active partner.",
      );
    if (action === "assign" || action === "reassign") {
      const { partnerAccount, reference = "", url = "" } = req.body;
      check(
        isId(partnerAccount) && partnerAccount.toLowerCase() !== order.customer,
        "Select a delivery partner other than the buyer.",
      );
      const team = await one(
        "SELECT name,business_phone FROM shop_delivery_partners WHERE customer_id=$1 AND active AND available FOR UPDATE",
        [partnerAccount],
      );
      check(team, "Choose an active delivery partner.", 409);
      assigned = partnerAccount;
      check(
        typeof reference === "string" &&
          reference.length <= 100 &&
          typeof url === "string" &&
          url.length <= 500,
        "Check the tracking reference and link.",
      );
      let trackingUrl = "";
      if (url) {
        let parsed;
        try {
          parsed = new URL(url);
        } catch {}
        check(
          parsed?.protocol === "https:" && !parsed.username && !parsed.password,
          "Enter a valid HTTPS tracking link.",
        );
        trackingUrl = parsed.href;
      }
      shipment = {
        partner: team.name,
        acceptBy: new Date(Date.now() + 86400000).toISOString(),
        priority: req.body.priority === "Urgent" ? "Urgent" : "Standard",
        businessPhone: team.business_phone,
        reference: reference.trim(),
        url: trackingUrl,
        window: { from: order.quote_window.from, to: order.quote_window.to },
        events: previous?.events || [],
      };
    }
    let reason = null;
    const actor = await required(req);
    let proof = null,
      entry = [];
    if (
      ["reject", "requestException", "denyException", "return"].includes(action)
    )
      reason = cod.clean(req.body.note, 5);
    if (["deliver", "requestException"].includes(action)) {
      check(
        order.price > 0 &&
          !order.payments.length &&
          Number(req.body.cash) === order.price &&
          (!req.body.method || req.body.method === "COD"),
        "Confirm full cash collection.",
        409,
      );
      const recipient = cod.clean(req.body.recipient, 2);
      if (shipment.window.from > todayInIndia()) cod.clean(req.body.early, 5);
      if (action === "deliver") {
        try {
          proof = await ops.proof(req, order, partnerId);
        } catch (rejection) {
          if (rejection.clientStatus === 409) return { rejection };
          throw rejection;
        }
      } else
        shipment.exception = {
          recipient,
          reason,
          at: new Date().toISOString(),
        };
      shipment.recipient = recipient;
    }
    if (action === "approveException") {
      check(
        shipment.exception && !order.payments.length,
        "Review the partner request.",
        409,
      );
      cod.clean(req.body.note, 10);
      const rejection = await cod.approve(req, action);
      if (rejection) return { rejection };
      proof = "Seller approved exception";
    }
    if (next === "Delivered")
      entry = [
        {
          amount: order.price,
          kind: "Collected",
          method: "COD",
          at: new Date().toISOString(),
          receipt: randomUUID(),
          reference: shipment.partner,
        },
      ];
    if (action === "denyException") {
      delete shipment.exception;
      delete shipment.recipient;
    }
    const challenge = ["renew", "out", "retryOut", "denyException"].includes(
      action,
    )
      ? randomUUID()
      : null;
    if (action === "fail") {
      reason = req.body.reason;
      check(
        [
          "Recipient unavailable",
          "Address needs clarification",
          "Access restricted",
          "Partner delayed",
        ].includes(reason),
        "Choose a reason for the failed attempt.",
      );
    }
    if (["out", "retry", "retryOut"].includes(action))
      shipment = { ...shipment, window: deliveryWindow(req.body) };
    shipment = {
      ...shipment,
      status: action === "renew" ? "Out for delivery" : next,
      events: [
        ...shipment.events,
        {
          status: next,
          at: new Date().toISOString(),
          reason,
          proof,
          window: shipment.window,
        },
      ],
    };
    const result = await change(
      `UPDATE shop_orders SET payments=payments||$13::jsonb,challenge=$10,tries=0,valid_until=CASE WHEN $10::uuid IS NULL THEN NULL ELSE now()+interval '30 minutes' END,manual_shipment=$3::jsonb,delivery_partner=$7,status=$4,revision=revision+1,updated=now(),
        activity=activity||jsonb_build_array(jsonb_build_object('status',$5::text,'at',now(),'actor',$11::text,'note',$12::text))
        WHERE id=$1 AND revision=$2 AND ($8::uuid IS NULL OR delivery_partner=$8)
        AND (NOT $9::boolean OR EXISTS(SELECT 1 FROM shop_delivery_partners WHERE customer_id=$7 AND active))
        RETURNING id,revision,price,tracking,$5::text AS event,
          jsonb_build_object('challenge',challenge,'window',manual_shipment->'window','partner',manual_shipment->>'partner',
            'businessPhone',CASE WHEN $5='Out for delivery' THEN manual_shipment->>'businessPhone' END,
            'reason',$6::text,'receipt',$14::text) AS delivery_details`,
      [
        id,
        revision,
        JSON.stringify(shipment),
        nextOrder,
        next,
        reason,
        assigned,
        partnerId,
        !!partnerId || action === "assign" || action === "reassign",
        challenge,
        actor.email,
        [req.body.early, !partnerId && req.body.exception, req.body.note]
          .filter(Boolean)
          .join(" ")
          .slice(0, 500),
        JSON.stringify(entry),
        entry[0]?.receipt || null,
      ],
    );
    check(result, "Delivery changed. Reopen the order.", 409);
    res.json(partnerId ? { id: result.id, revision: result.revision } : result);
  }

  function partnerRoutes() {
    api.get("/partner/notifications", async (req, res) => {
      const u = await requirePartner(req);
      res.json(
        await rows(
          "SELECT id AS order_id,updated AS created,manual_shipment->>'status' AS event FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL ORDER BY updated DESC LIMIT 50",
          [u.id],
        ),
      );
    });
    api.get("/partner/deliveries", async (req, res) => {
      const partner = await requirePartner(req);
      res.json(
        await paged(
          req,
          res,
          `SELECT count(*) OVER() AS result_count,id,revision,status,manual_shipment,reschedule,price AS cod_amount,payments->-1->>'kind' AS cash_status,
        CASE WHEN status IN ('Confirmed','Dispatched') AND manual_shipment->>'status' NOT IN ('Rejected','Assigned','Returning') THEN contact - 'phone' END AS contact
      FROM shop_orders WHERE delivery_partner=$1 AND manual_shipment IS NOT NULL
        AND status IN ('Confirmed','Dispatched','Delivered','Closed')
      AND ($3='' OR manual_shipment->>'status'=$3)
      AND ($4='' OR coalesce(manual_shipment->>'priority','Standard')=$4)
      AND ($5='' OR ($5>=manual_shipment->'window'->>'from' AND $5<=manual_shipment->'window'->>'to'))
      ORDER BY CASE WHEN status IN ('Confirmed','Dispatched') THEN 0 ELSE 1 END,CASE WHEN manual_shipment->>'priority'='Urgent' THEN 0 ELSE 1 END,manual_shipment->'window'->>'from',updated DESC,id LIMIT ${req.query.limit === "8" ? 8 : 50} OFFSET $2`,
          [
            partner.id,
            offset(req),
            String(req.query.status || ""),
            String(req.query.priority || ""),
            String(req.query.date || ""),
          ],
          1,
          req.query.limit === "8" ? 8 : 50,
        ),
      );
    });
    post("/partner/deliveries", async (req, res) => {
      const partner = await requirePartner(req);
      return updateDelivery(req, res, partner.id);
    });
  }

  function sellerRoutes() {
    api.get("/seller/delivery-partners", async (req, res) => {
      res.json(
        await rows(
          "SELECT p.customer_id AS id,p.name,p.business_phone,c.email,p.active,p.available FROM shop_delivery_partners p JOIN shop_customers c ON c.id=p.customer_id ORDER BY p.name,c.email",
        ),
      );
    });
    post("/seller/delivery-partners", async (req, res) => {
      const email = emailOf(req.body.email);
      const { name, businessPhone } = req.body;
      check(
        typeof name === "string" &&
          name.trim().length >= 2 &&
          name.length <= 80 &&
          typeof businessPhone === "string" &&
          /^\+?[0-9]{7,15}$/.test(businessPhone),
        "Enter a name and an approved business dispatch number.",
      );
      const entry = await one(
        `INSERT INTO shop_delivery_partners(customer_id,name,business_phone)
      SELECT id,$2,$3 FROM shop_customers WHERE email=$1 AND google_sub IS NOT NULL
        AND google_sub IS DISTINCT FROM $4
      ON CONFLICT(customer_id) DO UPDATE SET name=EXCLUDED.name,business_phone=EXCLUDED.business_phone,active=true
      RETURNING customer_id AS id`,
        [email, name.trim(), businessPhone, env.SELLER_GOOGLE_SUB || null],
      );
      check(
        entry,
        "Use a verified Google account that has signed in to the store.",
        409,
      );
      res.json(entry);
    });
    post("/seller/delivery-partners/disable", async (req, res) => {
      const { id } = req.body;
      check(isId(id), "Invalid delivery partner.");
      const entry = await one(
        "UPDATE shop_delivery_partners SET active=false WHERE customer_id=$1 RETURNING customer_id AS id",
        [id],
      );
      check(entry, "Delivery partner unavailable.", 404);
      res.json(entry);
    });
    post("/seller/manual-delivery", (req, res) => updateDelivery(req, res));
  }

  return { partnerRoutes, sellerRoutes };
}

module.exports = { createDelivery };
