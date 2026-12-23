function quoteComparison(o) {
  const first = o.quotes[0],
    latest = o.quotes.at(-1);
  if (!first.terms?.units || !latest.terms?.units) return "";
  const amounts = [
    ...o.lines.map((l, i) => [
      l.name + " × " + l.qty,
      first.terms.units[i] * l.qty,
      latest.terms.units[i] * l.qty,
    ]),
    ["Delivery", first.terms.freight, latest.terms.freight],
    ["Tax", first.terms.tax, latest.terms.tax],
    ["Discount", -first.terms.discount, -latest.terms.discount],
    ["Total", first.total, latest.total],
  ];
  const diff = latest.total - first.total;
  return `<table class="quote-compare"><caption>Original and latest quotation</caption><thead><tr><th scope="col">Item</th><th scope="col">Original</th><th scope="col">Latest</th></tr></thead><tbody>${amounts.map(([name, old, current]) => `<tr><th scope="row">${esc(name)}</th><td>${moneyIN(old)}</td><td>${moneyIN(current)}</td></tr>`).join("")}</tbody></table>
 <p>${diff ? moneyIN(Math.abs(diff)) + (diff < 0 ? " less" : " more") + " than the original quote" : "Total unchanged"} · Cash on delivery</p>`;
}
function verifyAdmin(action) {
  return `<button type="button" class="line" data-flow="code" data-purpose="${action}">Email approval code</button>${inputBox("Admin code · 5 minutes", "approval", "", "inputmode=numeric maxlength=6 autocomplete=off")}`;
}
function codArea(o, html) {
  return `<section class="ops-box" data-job="${o.id}" data-rev="${o.revision}">${html}<p role="alert"></p></section>`;
}
function payments(o, admin = false) {
  if (!o.price || (!o.manual_workflow && !o.payments?.length)) return "";
  const entries = o.payments || [],
    last = entries.at(-1),
    stage = o.manual_shipment?.status;
  let label =
    last?.kind ||
    (["Returned", "Delivery attempt failed"].includes(stage)
      ? "Failed"
      : o.status === "Cancelled"
        ? "Cancelled"
        : "Pending");
  if (!admin && ["Collected", "Settled"].includes(label)) label = "Paid";
  const kind =
    admin && o.manual_workflow && last?.method === "COD"
      ? {
          Collected: "Settled",
          Settled: "Refund approved",
          "Refund approved": "Refunded",
        }[last.kind]
      : null;
  return codArea(
    o,
    `<h3>Cash on delivery · ${esc(label)}</h3>
 <p>${entries.length ? "Order total" : label === "Failed" || label === "Cancelled" ? "No cash collected · Order total" : "Pay the partner at handover"} · <b>${moneyIN(o.price)}</b></p>
 ${entries
   .filter((x) => admin || x.kind !== "Settled")
   .map(
     (e) =>
       `<div class="ops-row"><span>${esc(e.kind)} · ${moneyIN(e.amount)}<br>${new Date(e.at).toLocaleString("en-IN")}</span>${["Refund approved", "Settled", "Refund pending"].includes(e.kind) ? "" : '<a class="line" href="/api/orders/' + o.id + "/invoice?receipt=" + e.receipt + '">Receipt PDF</a>'}</div>`,
   )
   .join("")}
 ${kind ? `<details><summary>${kind === "Settled" ? "Reconcile partner cash" : kind === "Refund approved" ? "Approve a full cash refund" : "Confirm cash returned"}</summary><div class="ops-fields">${inputBox("Cash book reference or reason", "reference", "", "maxlength=200")}${kind === "Refund approved" ? "" : verifyAdmin(kind)}<button class="cta" data-flow="cash" data-amount="${o.price}" data-kind="${kind}">${kind === "Settled" ? "Confirm received" : kind === "Refund approved" ? "Approve refund" : "Record refund"} · ${moneyIN(o.price)}</button></div></details>` : ""}`,
  );
}
function quoteDesk(o, admin = false) {
  if (!o.manual_workflow) return "";
  let html = "";
  const versions = o.quotes || [];
  if (versions.length) {
    html += `<details ${versions.length > 1 && o.status === "Priced" ? "open" : ""}><summary>Quote history · ${versions.length} version${versions.length === 1 ? "" : "s"}</summary>${versions.length > 1 ? quoteComparison(o) : ""}
 ${versions.map((v, i) => `<div class="ops-row"><span>v${i + 1} · ${new Date(v.at).toLocaleDateString("en-IN")} · ${moneyIN(v.total)}${v.terms?.expiry ? "<br>Valid through " + esc(v.terms.expiry) + " · " + esc(deliveryDates(v.terms)) : ""}${v.terms?.units ? "<br>Delivery " + moneyIN(v.terms.freight) + " · Tax " + moneyIN(v.terms.tax) + " · Discount " + moneyIN(v.terms.discount) + "<br>" + o.lines.map((l, j) => esc(l.name) + " × " + l.qty + " at " + moneyIN(v.terms.units[j])).join(" · ") : ""}</span><a class="line" href="/api/orders/${o.id}/invoice?version=${i + 1}" download>Download v${i + 1}</a></div>`).join("")}</details>`;
  }
  const open =
    ["Received", "Reviewing", "Priced"].includes(o.status) &&
    o.cancellation !== "Requested";
  if (open || o.discussion?.length)
    html += `<details ${o.discussion?.length ? "open" : ""}><summary>Quote discussion</summary>${(o.discussion || []).map((m) => "<p><b>" + esc(m.by) + "</b> · " + new Date(m.at).toLocaleString("en-IN") + "<br>" + esc(m.message) + "</p>").join("")}${open ? '<label>Message<textarea maxlength="500" name="message"></textarea></label><button class="line" data-flow="' + (admin ? "seller" : "orders") + '/message">Send message</button>' : ""}</details>`;
  if (
    ["Confirmed", "Dispatched"].includes(o.status) &&
    o.cancellation !== "Requested"
  ) {
    if (o.reschedule)
      html +=
        "<p>Requested window · " +
        esc(deliveryDates(o.reschedule)) +
        "</p>" +
        (admin
          ? '<button class="line" data-flow="seller/schedule" data-decision="Approve">Approve dates</button> <button class="line" data-flow="seller/schedule" data-decision="Decline">Decline dates</button>'
          : "Awaiting seller review");
    else if (
      !admin &&
      !["Out for delivery", "Exception requested", "Returning"].includes(
        o.manual_shipment?.status,
      )
    )
      html +=
        "<details><summary>Request a different delivery date</summary>" +
        deliveryInputs() +
        '<button class="line" data-flow="orders/reschedule">Request dates</button></details>';
  }
  return html ? codArea(o, html) : "";
}
function deliveryActions(o, s, action, admin) {
  const b = (id, title, cls = "line") =>
    `<button class="${cls}" data-shipment-action="${id}">${title}</button>`;
  let body = "";
  if (o.reschedule) body = "Schedule change awaiting seller review.";
  else if (
    s.status === "Assigned" &&
    s.acceptBy &&
    Date.parse(s.acceptBy) < Date.now()
  )
    body = "Assignment expired. Seller reassignment required.";
  else if (s.status === "Assigned")
    body = admin
      ? "Waiting for partner acceptance."
      : b("accept", "Accept assignment", "cta") +
        inputBox("Reason if declining", "note") +
        b("reject", "Decline assignment");
  else if (s.status === "Rejected") body = "Awaiting reassignment.";
  else if (s.status === "Returning")
    body = admin
      ? b("receiveReturn", "Confirm parcel returned", "cta")
      : "Waiting for seller to receive parcel.";
  else if (s.status === "Exception requested")
    body = admin
      ? "<p>Partner reports full cash collection from " +
        esc(s.exception?.recipient) +
        ". " +
        esc(s.exception?.reason) +
        "</p>" +
        inputBox("Review note (10+ characters)", "note") +
        verifyAdmin("approveException") +
        b("approveException", "Approve handover", "cta") +
        b("denyException", "Reject and send new code")
      : "Awaiting seller verification. Do not collect twice.";
  else if (s.status === "Out for delivery")
    body = admin
      ? "Waiting for the partner to verify handover."
      : inputBox("Recipient name", "recipient") +
        inputBox(
          "Cash collected in full (₹)",
          "cash",
          "",
          "type=number min=1",
        ) +
        inputBox(
          "Customer delivery code",
          "otp",
          "",
          "inputmode=numeric maxlength=6",
        ) +
        (s.window.from > indiaDay()
          ? inputBox("Reason for early delivery", "early")
          : "") +
        b("deliver", "Confirm cash and delivery", "cta") +
        b("renew", "Send new code") +
        inputBox("Exception reason or attempt note", "note") +
        b("requestException", "Request seller verification") +
        "<label>Failure reason" +
        choices("reason", [
          "Recipient unavailable",
          "Address needs clarification",
          "Access restricted",
          "Partner delayed",
        ]) +
        "</label>" +
        b("fail", "Record failed attempt");
  else if (action)
    body =
      (["out", "retry", "retryOut"].includes(action[0])
        ? deliveryInputs(s.window)
        : "") +
      b(...action, "cta") +
      (s.status === "Delivery attempt failed"
        ? inputBox("Reason for return", "note") +
          b("return", "Return to seller")
        : "");
  return `${s.status === "Assigned" && s.acceptBy ? "<p>Respond by " + new Date(s.acceptBy).toLocaleString("en-IN") + "</p>" : ""}<div class="shipment-controls" data-job="${o.id}" data-rev="${o.revision}">${body}<p role="alert"></p></div><p class="shipment-error" role="alert"></p>`;
}
function installCashFlows(api) {
  document.addEventListener(
    "click",
    async (e) => {
      const b = e.target.closest("[data-flow]");
      if (!b) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const root = b.closest("[data-job]"),
        d = b.dataset,
        body = {
          ...readBox(root),
          id: root.dataset.job,
          revision: Number(root.dataset.rev),
        },
        msg = root.querySelector("[role=alert]");
      b.disabled = true;
      try {
        if (d.flow === "code") {
          await api("seller/approval", {
            id: body.id,
            revision: body.revision,
            action: d.purpose,
          });
          msg.textContent = "Check your seller email for the approval code.";
          return;
        }
        if (
          d.flow === "cash" &&
          !(await reviewAction(
            "Record " +
              moneyIN(Number(d.amount)) +
              " as " +
              d.kind +
              " for MM-" +
              body.id.slice(0, 8).toUpperCase() +
              "?",
            { title: "Review cash entry", label: "Record entry" },
          ))
        )
          return;
        if (d.flow === "cash")
          await api("seller/payment", {
            ...body,
            kind: d.kind,
            amount: Number(d.amount),
            method: "COD",
          });
        else await api(d.flow, { ...body, decision: d.decision });
        if ($("#sellerPanel")) sessionStorage.reopenOrder = body.id;
        location.reload();
      } catch (err) {
        msg.textContent = err.message;
      } finally {
        b.disabled = false;
      }
    },
    true,
  );
}
async function devices(api) {
  const host = $("#buyerTools");
  if (!host) return;
  const box = document.createElement("details");
  box.innerHTML = "<summary>Signed-in devices</summary><div></div>";
  host.append(box);
  const update = async () => {
    try {
      const data = await api("devices");
      box.lastChild.innerHTML = data
        .map(
          (x) =>
            `<div class="ops-row"><span>${esc(x.device)}<br>Signed in ${new Date(x.started).toLocaleString("en-IN")}</span>${x.current ? "This device" : '<button class="line" data-device="' + x.device_id + '">Sign out</button>'}</div>`,
        )
        .join("");
    } catch (e) {
      box.lastChild.textContent = e.message;
    }
  };
  box.ontoggle = () => {
    if (box.open) update();
  };
  box.onclick = async (e) => {
    const id = e.target.dataset.device;
    if (id)
      try {
        await api("devices/remove", { id });
        await update();
      } catch (err) {
        box.lastChild.textContent = err.message;
      }
  };
}
async function availability(root, api) {
  const b = document.createElement("button");
  b.className = "line";
  root.prepend(b);
  const paint = (x) => {
    b.textContent = x.available
      ? "Available · Pause new jobs"
      : "Paused · Accept new jobs";
    b.onclick = () => load({ available: !x.available });
  };
  async function load(body) {
    try {
      b.disabled = true;
      paint(await api("partner/availability", body));
    } catch (e) {
      b.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  }
  await load();
}
