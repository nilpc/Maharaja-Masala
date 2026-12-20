function mountSeller(root, api, statuses) {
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
  ];
  const matches = (o, v) =>
    v === "active"
      ? statuses.slice(1, 5).includes(o.status)
      : !v || o.status === v;
  const header = `<div class="os-top"><div><small>Seller dashboard</small><h1>Orders</h1></div>${api ? '<button class="line" data-auth="logout">Sign out</button>' : "<span>Sample orders · Changes reset on reload</span>"}</div>`;
  function list() {
    active = null;
    root.innerHTML =
      header +
      `<div class="os-metrics">${groups.map(([label, v]) => `<button data-filter="${v}" aria-pressed="${filter === v}">${label}<b>${orders.filter((o) => matches(o, v)).length}</b></button>`).join("")}</div>
<div class="os-controls"><input type="search" aria-label="Search orders" placeholder="Search order ID, buyer, phone or product" value="${esc(query)}">
<select aria-label="Filter status"><option value="">All statuses</option><option value="active" ${filter === "active" ? "selected" : ""}>In progress</option>${options(filter)}</select>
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
              `<button class="os-row" data-open="${esc(o.id)}"><span><b>${ref(o)}</b><em>${date(o.created)}</em></span><span><b>${esc(o.contact.name)}</b><em>${esc(o.contact.city)}</em></span><span>${o.lines.reduce((a, l) => a + l.qty, 0)}<i> packs</i></span><span>${money(o.price)}</span>${badge(o.status)}<span aria-hidden="true">→</span></button>`,
          )
          .join("")
      : `<p>${orders.length ? "No matching orders. Try another search or filter." : "No orders yet."}</p>`;
  }
  function detail(o) {
    active = o;
    const c = o.contact;
    root.innerHTML = `<button data-back>← All orders</button>
<div class="os-top"><div><small>${date(o.created)} IST</small><h1>${ref(o)}</h1></div>${badge(o.status)}</div>
<div class="os-detail"><div><section><h2>Items requested</h2>
${o.lines.map((l) => `<p><b>${esc(l.name)}</b> · ${esc(l.size)} × ${l.qty}</p>`).join("")}
<hr><h2>Delivery details</h2><p><b>${esc(c.name)}</b><br>${esc(o.email)}<br>${esc(c.phone)}</p><p>${[c.street, c.city, c.pin].map(esc).join(", ")}</p></section>
<section><h2>Order timeline</h2>${[
      ...o.activity,
      { at: o.created, status: "Received" },
    ]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .map(
        (a) =>
          `<p>${esc(a.status)}${a.price ? " · " + money(a.price) : ""}${a.tracking ? " · " + esc(a.tracking) : ""}${a.note_changed ? " · Note edited" : ""}<em>${date(a.at)} IST</em></p>`,
      )
      .join("")}</section></div>
<form id="os-edit"><h2>Update order</h2><p>${api ? "Buyers see the status, estimate and tracking in their account." : "Sample order · Changes reset on reload."}</p>
<label>Status<select name="status">${options(o.status)}</select></label>
<label>Estimate including delivery (₹)<input name="price" type="number" min="1" max="999999999" value="${o.price ?? ""}"></label>
<label>Courier and tracking reference<input maxlength="150" name="tracking" value="${esc(o.tracking)}"></label>
<label>Private seller note<textarea rows="3" maxlength="1500" name="internal_note">${esc(o.internal_note)}</textarea></label>
<div role="alert"></div><button type="submit" class="cta">Save changes</button></form></div>`;
    root.scrollIntoView({ block: "start" });
  }
  async function load() {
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
    }
  }
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || find("#os-edit button")?.disabled) return;
    const d = b.dataset;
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
    if (e.target.type === "search") {
      query = e.target.value;
      rows();
    }
  };
  root.onchange = (e) => {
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
