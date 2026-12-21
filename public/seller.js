function watchOrders(root, refresh) {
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
      await refresh();
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(run, 6000);
  document.addEventListener("visibilitychange", run);
}
function invoiceLink(o) {
  return o.price && o.status !== "Cancelled"
    ? `<a class="line" href="/api/orders/${encodeURIComponent(o.id)}/invoice" download>Download invoice (PDF)</a>`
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
  const top = [...products].sort((a, b) => b[1] - a[1]).slice(0, 3);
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
 <strong>${money(sum(delivered))}</strong><span>Delivered value · ${delivered.length} of ${list.length} orders</span>
 <p>${money(sum(active))} in open quotes &nbsp; · &nbsp; ${list.filter((o) => o.status === "Cancelled").length} cancelled</p>
 <em>By order date, including delivery. Payments aren’t tracked.</em></div>
 <div><small>Top products · delivered packs</small>${top.map(([name, n]) => `<div class="pack-rank"><span>${esc(name)}</span><b>${n}</b><div><i style="width:${(100 * n) / top[0][1]}%"></i></div></div>`).join("") || "<p>Delivered products will appear here.</p>"}</div></section>`;
}
function deliveryLog(o) {
  if (!o.notices?.length) return "";
  return `<section><h2>Customer emails</h2>${o.notices.map((m) => `<div class="notice-log"><span>${esc(m.event)}</span><b>${esc(m.delivery)}</b>${m.delivery === "Sent" ? "" : `<button class="line" data-retry="${m.revision}">Retry email</button>`}</div>`).join("")}</section>`;
}
function mountSeller(root, api, statuses) {
  let range = 0,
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
  const options = (s) =>
    statuses
      .map((v) => `<option ${v === s ? "selected" : ""}>${v}</option>`)
      .join("");
  let orders = [],
    query = "",
    filter = "",
    oldest = false,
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
        ? statuses.slice(1, 5).includes(o.status)
        : !v || o.status === v;
  const header = `<div class="os-top"><div><small>Seller dashboard</small><h1>Orders</h1></div>${api ? '<span class="sync-state">Auto-updating</span><button class="line" data-auth="logout">Sign out</button>' : "<span>Sample orders · Changes reset on reload</span>"}</div>`;
  function list() {
    active = null;
    root.innerHTML =
      header +
      `<div id="insights">${performanceSummary(orders, range)}</div><div class="os-metrics">${groups.map(([label, v]) => `<button data-filter="${v}" aria-pressed="${filter === v}">${label}<b>${orders.filter((o) => matches(o, v)).length}</b></button>`).join("")}</div>
<div class="os-controls"><input type="search" aria-label="Search orders" placeholder="Search order ID, buyer, phone or product" value="${esc(query)}">
<select aria-label="Filter status"><option value="">All statuses</option><option value="active" ${filter === "active" ? "selected" : ""}>In progress</option><option value="requests" ${filter === "requests" ? "selected" : ""}>Cancellation requests</option><option ${filter === "Cancelled" ? "selected" : ""}>Cancelled</option>${options(filter)}</select>
<button data-sort>${oldest ? "Oldest ↑" : "Newest ↓"}</button><button data-refresh>Refresh</button></div>
<div id="os-list"></div>`;
    rows();
  }
  function rows() {
    const search = query.toLowerCase().trim();
    const found = orders.filter(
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
    if (oldest) found.reverse();
    find("#os-list").innerHTML = found.length
      ? `<div class="os-row os-label"><span>Order · IST</span><span>Buyer</span><span>Packs</span><span>Estimate</span><span>Status</span></div>` +
        found
          .map(
            (o) =>
              `<button class="os-row" data-open="${esc(o.id)}"><span><b>${ref(o)}</b><em>${date(o.created)}</em></span><span><b>${esc(o.contact.name)}</b><em>${esc(o.contact.city)}</em></span><span>${o.lines.reduce((a, l) => a + l.qty, 0)}<i> ${o.lines.length === 1 && o.lines[0].qty === 1 ? "pack" : "packs"}</i></span><span>${o.status === "Cancelled" ? "—" : money(o.price)}</span>${badge(o.cancellation === "Requested" ? "Requested" : o.status)}<span aria-hidden="true">→</span></button>`,
          )
          .join("")
      : `<p>${orders.length ? "No matching orders. Try another search or filter." : "No orders yet."}</p>`;
  }
  function detail(o, scroll = true) {
    dirty = false;
    active = o;
    const c = o.contact;
    root.innerHTML = `<button data-back>← All orders</button>
<div class="os-top"><div><small>${date(o.created)} IST</small><h1>${ref(o)}</h1></div>${badge(o.status)}</div>
<div id="sync-warning" role="status"></div><div class="os-detail"><div><section><h2>Items requested</h2>
${o.lines.map((l) => `<p><b>${esc(l.name)}</b> · ${esc(l.size)} × ${l.qty}</p>`).join("")}
${api ? invoiceLink(o) : ""}<hr><h2>Delivery details</h2><p><b>${esc(c.name)}</b><br>${esc(o.email)}<br>${esc(c.phone)}</p><p>${[c.street, c.city, c.pin].map(esc).join(", ")}</p></section>
${deliveryLog(o)}<section><h2>Order timeline</h2>${[
      ...o.activity,
      { at: o.created, status: "Received" },
    ]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .map(
        (a) =>
          `<p>${esc(a.status)}${a.price ? " · " + money(a.price) : ""}${a.tracking ? " · " + esc(a.tracking) : ""}${a.note_changed ? " · Note edited" : ""}<em>${date(a.at)} IST</em></p>`,
      )
      .join("")}</section></div>
${
  o.status === "Cancelled"
    ? "<section><h2>Cancellation approved</h2><p>This order is cancelled. Its history is preserved.</p></section>"
    : `<form id="os-edit"><h2>Update order</h2><p>${api ? "Buyers see the status, estimate and tracking in their account." : "Sample order · Changes reset on reload."}</p>
${o.cancellation === "Requested" ? `<div class="order-flag">The buyer requested cancellation. Review it before changing the status.</div><input type="hidden" name="status" value="${esc(o.status)}"><label>Cancellation decision<select name="decision" required><option value="">Choose a decision</option><option value="Approve">Approve cancellation</option><option value="Decline">Decline cancellation</option></select></label>` : `<label>Status<select name="status">${options(o.status)}</select></label>`}
<label>Estimate including delivery (₹)<input name="price" type="number" min="1" max="999999999" value="${o.price ?? ""}"></label>
<label>Courier and tracking reference<input maxlength="150" name="tracking" value="${esc(o.tracking)}"></label>
<label>Private seller note<textarea rows="3" maxlength="1500" name="internal_note">${esc(o.internal_note)}</textarea></label>
<div role="alert"></div><button type="submit" class="cta">Save changes</button></form>`
}</div>`;
    if (scroll) root.scrollIntoView({ block: "start" });
  }
  async function load() {
    loading = true;
    root.innerHTML = header + "<p>Loading orders…</p>";
    try {
      orders = api ? await api("seller/orders") : sampleOrders();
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
    watchOrders(root, async () => {
      if (loading || find("#os-edit button")?.disabled) return;
      const atStart = active,
        previous = orders;
      try {
        const data = await api("seller/orders");
        if (
          !root.isConnected ||
          atStart !== active ||
          previous !== orders ||
          loading ||
          find("#os-edit button")?.disabled
        )
          return;
        const indicator = find(".sync-state");
        if (indicator) indicator.textContent = "Auto-updating";
        if (JSON.stringify(data) === JSON.stringify(orders)) return;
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
    });
  root.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b || find("#os-edit button")?.disabled) return;
    const d = b.dataset;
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
        orders = await api("seller/orders");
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
      list();
    }
    if ("sort" in d) {
      oldest = !oldest;
      list();
    }
    if ("refresh" in d) load();
    if ("open" in d) detail(orders.find((o) => o.id === d.open));
    if ("back" in d) {
      list();
      root.scrollIntoView({ block: "start" });
    }
  };
  root.oninput = (e) => {
    if (e.target.closest("#os-edit")) dirty = true;
    if (e.target.type === "search") {
      query = e.target.value;
      rows();
    }
  };
  root.onchange = (e) => {
    if (e.target.matches("#insights select")) {
      range = Number(e.target.value);
      find("#insights").innerHTML = performanceSummary(orders, range);
    }
    if (e.target.matches(".os-controls select")) {
      filter = e.target.value;
      list();
    }
  };
  root.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const f = e.target,
      b = f.querySelector("button"),
      error = f.querySelector("[role=alert]");
    if (b.disabled) return;
    const d = Object.fromEntries(new FormData(f)),
      o = active;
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
      !confirm("Close this order? The buyer will see it as closed.")
    )
      return;
    if (
      d.decision === "Approve" &&
      !confirm("Cancel this order and notify the buyer?")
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
          orders = await api("seller/orders");
        } catch {
          await load();
          return;
        }
        if (root.isConnected) {
          const latest = orders.find((v) => v.id === o.id);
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
