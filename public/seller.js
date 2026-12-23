function deliveryDates(window) {
  if (!window) return "";
  const format = (value) =>
    new Date(value + "T00:00:00Z").toLocaleDateString("en-IN", {
      dateStyle: "medium",
      timeZone: "UTC",
    });
  return window.from === window.to
    ? format(window.from)
    : format(window.from) + " – " + format(window.to);
}
function deliveryInputs(window = {}) {
  return `<div class="delivery-dates"><label>Delivery from<input type="date" name="from" value="${esc(window?.from)}"></label><label>Delivery by<input type="date" name="to" value="${esc(window?.to)}"></label></div>`;
}
function shipmentCard(order, controls = false, partners = []) {
  const shipment = order.manual_shipment || order.mock_shipment;
  const editable =
    controls &&
    order.manual_workflow &&
    order.cancellation !== "Requested" &&
    !["Cancelled", "Closed"].includes(order.status);
  if (!shipment) {
    if (!editable || order.status !== "Confirmed") return "";
    return `<section class="shipment-card"><h2>Assign delivery</h2><p>Confirmed window ${esc(deliveryDates(order.quote_window))}</p>
      <div class="shipment-controls"><label>Delivery partner<select name="partnerAccount"><option value="">Choose a partner</option>${partners
        .filter((person) => person.active && person.available)
        .map(
          (person) =>
            `<option value="${esc(person.id)}">${esc(person.name)} · ${esc(person.email)}</option>`,
        )
        .join("")}</select></label>
      <label>Priority<select name="priority"><option>Standard</option><option>Urgent</option></select></label><label>Carrier tracking reference<input name="reference" maxlength="100"></label>
      <label>HTTPS tracking link<input name="url" type="url" maxlength="500"></label></div>
      <button class="cta" data-shipment-action="assign">Assign delivery</button> <a class="line" href="#delivery-team">Manage delivery partners</a><p class="shipment-error" role="alert"></p></section>`;
  }
  const actions = {
    Accepted: ["dispatch", "Mark dispatched"],
    Dispatched: ["out", "Mark out for delivery"],
    "Delivery attempt failed": ["retry", "Schedule retry"],
    "Retry scheduled": ["retryOut", "Mark out for delivery"],
    "Out for delivery": ["deliver", "Mark delivered"],
  };
  const action = editable ? actions[shipment.status] : null;
  const current = order.status === "Cancelled" ? "Cancelled" : shipment.status;
  const showPhone =
    shipment.status === "Out for delivery" && current !== "Cancelled";
  const history = shipment.events
    .slice()
    .reverse()
    .map((event) => {
      const time = new Date(event.at).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      });
      return `<li><strong>${esc(event.proof || "")} ${esc(event.retry ? "Retry scheduled · Out for delivery" : event.status)}</strong><time datetime="${esc(event.at)}">${esc(time)} IST</time>${event.reason ? `<p>${esc(event.reason)}</p>` : ""}${event.window ? `<p>Delivery window ${esc(deliveryDates(event.window))}</p>` : ""}</li>`;
    })
    .join("");
  return `<section class="shipment-card"><div class="shipment-heading"><div><h2>Delivery tracking</h2><small>${esc(shipment.partner || "Archived simulated shipment")}</small></div><strong class="shipment-current">${esc(current)}</strong></div>
  <dl class="shipment-meta"><div><dt>Order reference</dt><dd>MM-${esc(order.id.slice(0, 8).toUpperCase())}</dd></div>
  ${shipment.reference || shipment.number ? `<div><dt>Tracking reference</dt><dd>${esc(shipment.reference || shipment.number)}</dd></div>` : ""}
  ${shipment.window ? `<div><dt>Delivery window</dt><dd>${esc(deliveryDates(shipment.window))}</dd></div>` : ""}</dl>
  ${shipment.url?.startsWith("https://") ? `<p><a class="line" href="${esc(shipment.url)}" target="_blank" rel="noopener noreferrer">Track with delivery partner</a></p>` : ""}
  ${shipment.businessPhone && (showPhone || controls) ? `<p><a class="line" href="tel:${esc(shipment.businessPhone)}">Call dispatch · ${esc(shipment.businessPhone)}</a></p>` : ""}
  ${
    editable &&
    partners.length &&
    !["Returning", "Exception requested", "Delivered"].includes(
      shipment.status,
    ) &&
    !order.reschedule
      ? `<details><summary>Reassign delivery</summary><div class="shipment-controls"><label>Replacement partner<select name="partnerAccount"><option value="">Select partner</option>${partners
          .filter((p) => p.active && p.available)
          .map(
            (p) => '<option value="' + p.id + '">' + esc(p.name) + "</option>",
          )
          .join(
            "",
          )}</select></label><label>Priority<select name="priority"><option>Standard</option><option>Urgent</option></select></label><label>New reference<input name="reference"></label><label>Tracking link<input name="url" type="url"></label><button class="line" data-shipment-action="reassign">Reassign and restart dispatch</button></div></details>`
      : ""
  }
  <ol class="shipment-events" aria-label="Shipment history">${history}</ol>
${shipment.recipient && shipment.status === "Delivered" ? "<p>Received by " + esc(shipment.recipient) + "</p>" : ""}${editable ? deliveryActions(order, shipment, action, !!order.email) : ""}</section>`;
}

function watchOrders(root, refresh, api, scope) {
  let stamp = "",
    repeat = 0;
  let busy = false;
  const run = async () => {
    if (!root.isConnected) {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      return;
    }
    if (document.hidden || root.hidden || busy) return;
    busy = true;
    try {
      if (api) {
        const next = JSON.stringify(await api("changes?scope=" + scope));
        if (next === stamp && ++repeat < 5) return;
        stamp = next;
        repeat = 0;
      }
      await refresh();
    } catch {
      stamp = "";
      const target =
        root.querySelector(".sync-state") ||
        document.querySelector("#guestSync");
      if (target) target.textContent = "Reconnecting…";
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(run, 30000);
  document.addEventListener("visibilitychange", run);
}
function invoiceLink(o) {
  return o.price && o.status !== "Cancelled"
    ? `<a class="line" href="/api/orders/${encodeURIComponent(o.id)}/invoice" download>Pro forma PDF</a>${["Confirmed", "Dispatched", "Delivered", "Closed"].includes(o.status) ? `<a class="line" href="/api/orders/${o.id}/invoice?confirm=1" download>Order confirmation</a>` : ""}`
    : "";
}
function performanceSummary(orders, range) {
  const list = orders.filter(
    (o) =>
      !range || Date.now() - new Date(o.created).getTime() <= range * 86400000,
  );
  const delivered = list.filter(
    (o) =>
      o.status === "Delivered" ||
      (o.status === "Closed" &&
        o.activity.some((a) => a.status === "Delivered")),
  );
  const sum = (items) => items.reduce((s, o) => s + (o.price || 0), 0);
  const money = (n) => "₹" + n.toLocaleString("en-IN");
  const products = new Map();
  for (const o of delivered)
    for (const l of o.lines)
      products.set(l.name, (products.get(l.name) || 0) + l.qty);
  const report = orders.summary;
  const top = report
    ? report.top || []
    : [...products].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const active = list.filter((o) =>
    ["Priced", "Confirmed", "Dispatched"].includes(o.status),
  );
  return `<section class="sales-summary"><div><div class="sales-heading"><small>Order analytics</small><select aria-label="Analytics period">${[
    [0, "All time"],
    [7, "Last 7 days"],
    [30, "Last 30 days"],
  ]
    .map(
      ([v, label]) =>
        `<option value="${v}" ${range === v ? "selected" : ""}>${label}</option>`,
    )
    .join("")}</select></div>
 <strong>${money(Number(report?.revenue ?? sum(delivered)))}</strong><span>Delivered value · ${report?.delivered ?? delivered.length} of ${report?.period_total ?? list.length} orders</span>
 <p>${money(Number(report?.outstanding ?? sum(active)))} in quotes and open orders &nbsp; · &nbsp; ${report?.cancelled ?? list.filter((o) => o.status === "Cancelled").length} cancelled</p>
 <em>By order date, including delivery. See each order for payments and refunds.</em></div>
 <div><small>Top products · delivered packs</small>${top.map(([name, n]) => `<div class="pack-rank"><span>${esc(name)}</span><b>${n}</b><div><i style="width:${(100 * n) / top[0][1]}%"></i></div></div>`).join("") || "<p>Delivered products will appear here.</p>"}</div></section>`;
}
function deliveryLog(o) {
  if (!o.notices?.length) return "";
  return `<section><h2>Customer emails</h2>${o.notices.map((m) => `<div class="notice-log"><span>${esc(m.event)}</span><b>${esc(m.delivery)}</b>${["Sent", "Skipped"].includes(m.delivery) ? "" : `<button class="line" data-retry="${m.revision}">Retry email</button>`}</div>`).join("")}</section>`;
}
function mountSeller(root, api, statuses) {
  let offset = pageStart(),
    sequence = 0,
    debounce;
  const getOrders = async () => {
    const data = await api(
      "seller/orders?summary=1&days=" +
        range +
        "&offset=" +
        offset +
        "&q=" +
        encodeURIComponent(query) +
        "&status=" +
        encodeURIComponent(filter) +
        "&sort=" +
        (oldest ? "oldest" : "newest"),
    );
    return Object.assign(data.items, {
      total: data.total,
      offset: data.offset,
      summary: data.summary,
    });
  };
  let shipmentBusy = false;
  let partners = [];
  let range = [7, 30].includes(Number(param("days")))
      ? Number(param("days"))
      : 0,
    loading = false,
    dirty = false;
  const find = (s) => root.querySelector(s);
  const ref = (o) => "MM-" + o.id.slice(0, 8).toUpperCase();
  const date = (t) =>
    new Date(t).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  const money = (p) => (p ? "₹" + p.toLocaleString("en-IN") : "Pending");
  const badge = (s) => `<span class="os-status os-${esc(s)}">${esc(s)}</span>`;
  const options = (s, choices = statuses) =>
    choices
      .map((v) => `<option ${v === s ? "selected" : ""}>${v}</option>`)
      .join("");
  let orders = [],
    query = param("q"),
    filter = [...statuses, "active", "Cancelled", "requests"].includes(
      param("status"),
    )
      ? param("status")
      : "",
    oldest = param("sort") === "oldest",
    active = null;
  const groups = [
    ["All orders", ""],
    ["New requests", "Received"],
    ["In progress", "active"],
    ["Delivered", "Delivered"],
    ["Cancel requests", "requests"],
  ];
  const matches = (o, v) =>
    v === "requests"
      ? o.cancellation === "Requested"
      : v === "active"
        ? statuses.slice(0, 5).includes(o.status)
        : !v || o.status === v;
  const header = `<div class="os-top"><div><small>Seller dashboard</small><h1>Orders</h1></div>${api ? '<span class="sync-state">Auto-updating</span><button class="line" data-auth="logout">Sign out</button>' : "<span>Sample orders · Changes reset on reload</span>"}</div>`;
  function refetch() {
    offset = 0;
    remember({
      page: null,
      status: filter,
      q: query,
      sort: oldest ? "oldest" : null,
      order: null,
    });
    load();
  }
  function list() {
    if (!root.isConnected) return;
    document.title = "Orders · Admin | Maharaja Masala";
    offset = orders.offset ?? 0;
    validPage(orders.total ?? orders.length);
    if (param("order")) remember({ order: null }, true);
    active = null;
    root.innerHTML =
      header +
      `<small>All matching orders · across all pages</small><div id="insights">${performanceSummary(orders, range)}</div><div class="os-metrics">${groups.map(([label, v]) => `<button data-filter="${v}" aria-pressed="${filter === v}">${label}<b>${orders.summary ? { "": orders.total, Received: orders.summary.received, active: orders.summary.active, Delivered: orders.summary.completed, requests: orders.summary.requests }[v] : orders.filter((o) => matches(o, v)).length}</b></button>`).join("")}</div>
<div class="os-controls"><input type="search" aria-label="Search orders" placeholder="Search order ID, buyer, phone or product" value="${esc(query)}">
<select aria-label="Filter status"><option value="">All statuses</option><option value="active" ${filter === "active" ? "selected" : ""}>In progress</option><option value="requests" ${filter === "requests" ? "selected" : ""}>Cancellation requests</option><option ${filter === "Cancelled" ? "selected" : ""}>Cancelled</option>${options(filter)}</select>
<button data-sort>${oldest ? "Oldest ↑" : "Newest ↓"}</button><button data-refresh>Refresh</button></div>
${pager(offset, orders.total ?? orders.length)}<div id="os-list"></div>${pager(offset, orders.total ?? orders.length)}`;
    rows();
  }
  function rows() {
    const search = query.toLowerCase().trim();
    const found = api
      ? orders
      : orders.filter(
          (o) =>
            matches(o, filter) &&
            [
              ref(o),
              o.id,
              o.email,
              ...Object.values(o.contact),
              ...o.lines.map((l) => l.name),
            ]
              .join(" ")
              .toLowerCase()
              .includes(search),
        );
    if (oldest && !api) found.reverse();
    find("#os-list").innerHTML = found.length
      ? `<div class="os-row os-label"><span>Order · IST</span><span>Buyer</span><span>Packs</span><span>Estimate</span><span>Status</span></div>` +
        found
          .map(
            (o) =>
              `<button class="os-row" data-open="${esc(o.id)}"><span><b>${ref(o)}</b><em>${date(o.created)}</em></span><span><b>${esc(o.contact.name)}</b><em>${esc(o.contact.city)}</em></span><span>${o.lines.reduce((a, l) => a + l.qty, 0)}<i> ${o.lines.length === 1 && o.lines[0].qty === 1 ? "pack" : "packs"}</i></span><span>${o.status === "Cancelled" ? "—" : money(o.price)}</span>${badge(o.cancellation === "Requested" ? "Requested" : o.status)}<span aria-hidden="true">→</span></button>`,
          )
          .join("")
      : `<p>${query || filter ? "No matching orders. Try another search or filter." : "No orders yet."}</p>`;
  }
  function detail(o, scroll = true) {
    dirty = false;
    active = o;
    document.title = ref(o) + " · Orders | Maharaja Masala";
    const c = o.contact;
    const canQuote =
      o.manual_workflow &&
      ["Received", "Reviewing", "Priced"].includes(o.status) &&
      o.cancellation !== "Requested";
    const accepted =
      o.manual_workflow &&
      !["Received", "Reviewing", "Priced"].includes(o.status);
    let orderStatuses = statuses;
    if (o.manual_workflow || o.mock_shipment) {
      orderStatuses = canQuote
        ? o.status === "Received"
          ? ["Received", "Reviewing", "Priced"]
          : o.status === "Reviewing"
            ? ["Reviewing", "Priced"]
            : ["Priced"]
        : o.status === "Delivered"
          ? ["Delivered", "Closed"]
          : [o.status];
    }
    root.innerHTML = `<button data-back>← All orders</button>
<div class="os-top"><div><small>${date(o.created)} IST</small><h1>${ref(o)}</h1></div>${badge(o.status)}</div>
<div id="sync-warning" role="status"></div><div class="os-detail"><div><section><h2>Items requested</h2>
${o.lines.map((l) => `<p><b>${esc(l.name)}</b> · ${esc(l.size)} × ${l.qty}</p>`).join("")}
${breakdown(o)}${quoteDesk(o, true)}${api ? invoiceLink(o) : ""}${payments(o, true)}<hr><h2>Delivery details</h2><p><b>${esc(c.name)}</b><br>${esc(o.email)}<br>${esc(c.phone)}</p><p>${[c.street, c.city, c.pin].map(esc).join(", ")}</p></section>
${shipmentCard(o, !!api, partners)}${deliveryLog(o)}<section><h2>Order timeline</h2>${[
      ...o.activity,
      { at: o.created, status: "Received" },
    ]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .map(
        (a) =>
          `<p>${esc(a.status)} ${esc(a.feedback || a.actor || "")} ${esc(a.note || "")}${a.price ? " · " + money(a.price) : ""}${a.tracking ? " · " + esc(a.tracking) : ""}${a.note_changed ? " · Note edited" : ""}<em>${date(a.at)} IST</em></p>`,
      )
      .join("")}</section></div>
${
  o.status === "Cancelled"
    ? "<section><h2>Cancellation approved</h2><p>This order is cancelled. Its history is preserved.</p></section>"
    : `<form id="os-edit"><h2>Update order</h2><p>${api ? "Buyers see the status, estimate and tracking in their account." : "Sample order · Changes reset on reload."}</p>
${
  o.cancellation === "Requested"
    ? `<div class="order-flag">The buyer requested cancellation. Review it before changing the status.</div><input type="hidden" name="status" value="${esc(o.status)}"><label>Cancellation decision<select name="decision" required><option value="">Choose a decision</option><option value="Approve">Approve cancellation</option><option value="Decline">Decline cancellation</option></select></label>`
    : `<label>Status<select name="status">${options(
        o.status,
        orderStatuses,
      )}</select></label>`
}
${canQuote ? itemFields(o) : ""}<label>Estimate including delivery (₹)<input name="price" type="number" min="1" max="999999999" value="${o.price ?? ""}" ${accepted || o.manual_workflow ? "readonly" : ""}></label>
${canQuote ? `<div id="quote-delivery-fields">${deliveryInputs(o.quote_window || o.quotes?.at(-1)?.terms)}<label class="stock-check"><input name="stockChecked" type="checkbox" ${o.quote_window ? "checked" : ""}> Availability checked with the business</label></div>` : ""}
${o.mock_shipment || o.manual_workflow ? `<input type="hidden" name="tracking" value="${esc(o.tracking)}">` : `<label>Courier and tracking reference<input maxlength="150" name="tracking" value="${esc(o.tracking)}"></label>`}
<label>Private seller note<textarea rows="3" maxlength="1500" name="internal_note">${esc(o.internal_note)}</textarea></label>
<div role="alert"></div><button type="submit" class="cta">${canQuote ? "Save quote or review" : "Save changes"}</button></form>`
}</div>`;
    if (scroll) root.scrollIntoView({ block: "start" });
  }
  async function load() {
    clearTimeout(debounce);
    sequence++;
    loading = true;
    root.innerHTML = header + listSkeleton("Loading orders…");
    try {
      if (api)
        [orders, partners] = await Promise.all([
          getOrders(),
          api("seller/delivery-partners"),
        ]);
      else orders = sampleOrders();
      if (!root.isConnected) return;
      const id = param("order") || sessionStorage.reopenOrder;
      if (api && id) {
        delete sessionStorage.reopenOrder;
        const next =
          orders.find((x) => x.id === id) ||
          (await api("seller/orders?q=" + encodeURIComponent(id))).find(
            (x) => x.id === id,
          );
        if (next) {
          remember({ order: id }, true);
          return detail(next);
        }
      }
      list();
    } catch (e) {
      root.innerHTML =
        header +
        '<p role="alert">' +
        esc(e.message) +
        "</p><button data-refresh>Retry</button>";
    } finally {
      loading = false;
    }
  }
  if (api)
    watchOrders(
      root,
      async () => {
        if (loading || shipmentBusy || find("#os-edit button")?.disabled)
          return;
        const atStart = active,
          previous = orders;
        try {
          const data = await getOrders();
          if (
            !root.isConnected ||
            atStart !== active ||
            previous !== orders ||
            loading ||
            shipmentBusy ||
            find("#os-edit button")?.disabled
          )
            return;
          const indicator = find(".sync-state");
          if (indicator) indicator.textContent = "Auto-updating";
          if (
            data.total === orders.total &&
            JSON.stringify(data.summary) === JSON.stringify(orders.summary) &&
            JSON.stringify(data) === JSON.stringify(orders)
          )
            return;
          orders = data;
          if (active) {
            const latest = orders.find((o) => o.id === active.id);
            if (latest && JSON.stringify(latest) !== JSON.stringify(active)) {
              if (dirty)
                find("#sync-warning").innerHTML =
                  '<p>Order changed. Your edits are still here. <button data-latest class="line">Load latest and discard edits</button></p>';
              else detail(latest, false);
            }
          } else {
            const focus = root.contains(document.activeElement)
              ? document.activeElement
              : null;
            const target = focus?.matches("input")
              ? "input"
              : focus?.matches("select")
                ? focus.closest("#insights")
                  ? "#insights select"
                  : ".os-controls select"
                : null;
            const start = focus?.selectionStart,
              end = focus?.selectionEnd;
            list();
            if (target) {
              find(target).focus({ preventScroll: true });
              if (start != null) find(target).setSelectionRange(start, end);
            }
          }
        } catch {
          const indicator = find(".sync-state");
          if (indicator) indicator.textContent = "Reconnecting…";
        }
      },
      api,
      "admin",
    );
  root.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b || shipmentBusy || find("#os-edit button")?.disabled) return;
    const d = b.dataset;

    if (d.shipmentAction) {
      if (dirty) {
        toast("Save your order edits before changing the shipment");
        return;
      }
      const order = active;
      if (!(await confirmShipment(d.shipmentAction, order.id))) return;
      shipmentBusy = true;
      b.disabled = true;
      try {
        const fields = b
          .closest(".shipment-card")
          .querySelectorAll("input,select");
        await api("seller/manual-delivery", {
          ...Object.fromEntries(
            [...fields].map((field) => [field.name, field.value]),
          ),
          id: order.id,
          revision: order.revision,
          action: d.shipmentAction,
        });
        orders = await getOrders();
        detail(
          orders.find((item) => item.id === order.id) ||
            (await api("seller/orders?q=" + order.id).then((a) => a[0])),
          false,
        );
        find(".shipment-current")?.setAttribute("tabindex", "-1");
        find(".shipment-current")?.focus({ preventScroll: true });
        toast("Shipment updated");
      } catch (error) {
        const feedback = find(".shipment-error");
        if (feedback) feedback.textContent = error.message;
        else toast(esc(error.message));
      } finally {
        b.disabled = false;
        shipmentBusy = false;
      }
      return;
    }
    if ("latest" in d) detail(orders.find((o) => o.id === active.id));
    if ("retry" in d) {
      const id = active.id;
      b.disabled = true;
      try {
        const result = await api("seller/retry", {
          id,
          revision: Number(d.retry),
        });
        toast(
          result.delivery === "Sent"
            ? "Email sent"
            : "Email failed. Check sender settings.",
        );
        orders = await getOrders();
        if (active?.id === id && !dirty)
          detail(
            orders.find((o) => o.id === id),
            false,
          );
      } catch (err) {
        toast(esc(err.message));
      } finally {
        b.disabled = false;
      }
    }
    if ("filter" in d) {
      filter = d.filter;
      refetch();
    }
    if ("sort" in d) {
      oldest = !oldest;
      refetch();
    }
    if ("refresh" in d) load();
    if ("open" in d) {
      clearTimeout(debounce);
      sequence++;
      remember({ order: d.open });
      detail(orders.find((o) => o.id === d.open));
    }
    if ("back" in d) {
      list();
      root.scrollIntoView({ block: "start" });
    }
  };
  root.oninput = (e) => {
    if (e.target.closest("#os-edit")) {
      dirty = true;
      if (find("[name=unit]")) captureQuote(find("#os-edit"), active);
    }
    if (e.target.type === "search") {
      query = e.target.value;
      const token = ++sequence;
      clearTimeout(debounce);
      debounce = setTimeout(async () => {
        try {
          offset = 0;
          remember({ q: query, page: null }, true);
          const data = await getOrders();
          if (token === sequence && !active && root.isConnected) {
            orders = data;
            list();
            find(".os-controls input").focus();
            find(".os-controls input").setSelectionRange(
              query.length,
              query.length,
            );
          }
        } catch (err) {
          toast(esc(err.message));
        }
      }, 500);
    }
  };
  root.onchange = (e) => {
    if (e.target.matches("#insights select")) {
      range = Number(e.target.value);
      remember({ days: range || null });
      load();
    }
    if (e.target.matches(".os-controls select")) {
      filter = e.target.value;
      refetch();
    }
  };
  root.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const f = e.target,
      b = f.querySelector("button"),
      error = f.querySelector("[role=alert]");
    if (b.disabled || shipmentBusy) return;
    const d = Object.fromEntries(new FormData(f)),
      o = active;
    d.stockChecked = d.stockChecked === "on";
    if (d.status === "Priced" && f.elements.unit) {
      d.quote = captureQuote(f, o);
      d.price = f.elements.price.value;
    } else if (f.elements.unit) d.price = null;
    d.price = d.price ? Number(d.price) : null;
    d.tracking = d.tracking.trim();
    d.internal_note = d.internal_note.trim();
    if (d.status === "Priced" && !d.price) {
      error.textContent =
        "Enter an estimate before marking this order as priced.";
      return;
    }
    if (
      d.status === "Closed" &&
      o.status !== "Closed" &&
      !(await reviewAction(
        "Close this order? The buyer will see it as closed.",
      ))
    )
      return;
    if (
      d.decision === "Approve" &&
      !(await reviewAction("Cancel this order and notify the buyer?"))
    )
      return;
    b.disabled = true;
    try {
      const saved = api
        ? await api("seller/orders", { ...d, id: o.id, revision: o.revision })
        : {
            activity: [
              ...o.activity,
              {
                ...d,
                at: new Date(),
                note_changed: o.internal_note !== d.internal_note,
              },
            ],
          };
      if (api) {
        dirty = false;
        try {
          orders = await getOrders();
        } catch {
          await load();
          return;
        }
        if (root.isConnected) {
          const latest = orders.find((v) => v.id === o.id);
          if (!latest) {
            list();
            toast("Saved. Order moved out of this filter.");
            return;
          }
          detail(latest);
          toast(
            latest.notices?.[0]?.delivery === "Failed"
              ? "Saved. Email failed. See customer emails."
              : "Order updated",
          );
        }
        return;
      }
      Object.assign(o, d, saved);
      if (root.isConnected) {
        detail(o);
        toast(api ? "Order updated" : "Sample order updated");
      }
    } catch (err) {
      error.textContent = err.message;
      b.disabled = false;
    }
  };
  load();
}
let sampleData;
function sampleOrders() {
  return (sampleData ??= [
    "Ananya Das",
    "Rohan Sen",
    "Meera Roy",
    "Amit Nath",
    "Priya Dey",
    "Kabir Paul",
    "Diya Saha",
  ].map((name, i) => ({
    id: [
      "89E2CB01",
      "72AE910F",
      "46FBD402",
      "88ED100B",
      "51FAB224",
      "AA3B120F",
      "445CA459",
    ][i],
    created: new Date(Date.now() - (i + 1) * 7600000),
    contact: {
      name,
      city: ["Silchar", "Guwahati", "Shillong"][i % 3],
      street: "12 Market Road",
      pin: "000000",
      phone: "Sample number",
    },
    email: "buyer" + i + "@example.com",
    status: [
      "Received",
      "Reviewing",
      "Received",
      "Dispatched",
      "Priced",
      "Delivered",
      "Confirmed",
    ][i],
    price: [null, null, null, 5400, 2500, 6950, 3200][i],
    tracking: "",
    internal_note: "",
    activity: [],
    lines: [
      { name: "Turmeric Powder", size: "100 g", qty: 10 + i * 2 },
      { name: "Cumin Powder", size: "100 g", qty: 5 + i },
    ],
  })));
}
