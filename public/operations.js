const indiaDay = () =>
  new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const moneyIN = (x) => "₹" + Number(x).toLocaleString("en-IN");
const inputBox = (label, name, value = "", extra = "") =>
  `<label>${esc(label)}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
const choices = (name, values, value) =>
  `<select aria-label="${name}" name="${name}">${values.map((v) => `<option ${v === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;

function itemFields(o) {
  const w = o.quote_window || o.quotes?.at(-1)?.terms || {};
  return `<div class="ops-fields"><strong>Unit prices in rupees</strong>${o.lines.map((l, i) => inputBox(l.name + " · " + l.size + " × " + l.qty, "unit", w.units?.[i] || "", 'type="number" min="1"')).join("")}
 ${["freight", "tax", "discount"].map((x) => inputBox(x === "freight" ? "Delivery" : x === "tax" ? "Tax" : "Discount", x, w[x] || 0, 'type="number" min="0"')).join("")}
 ${inputBox("Valid through", "expiry", w.expiry, 'type="date" min="' + indiaDay() + '"')}
 <strong>Cash on delivery · Full payment at handover</strong></div>`;
}
function captureQuote(f, o) {
  const data = new FormData(f),
    units = data.getAll("unit").map(Number),
    freight = Number(data.get("freight")),
    tax = Number(data.get("tax")),
    discount = Number(data.get("discount"));
  f.elements.price.value =
    o.lines.reduce(
      (v, l, i) => v + l.qty * units[i],
      tax + freight - discount,
    ) || "";
  return {
    units,
    freight,
    tax,
    discount,
    expiry: data.get("expiry"),
    terms: "Cash on delivery",
  };
}
function breakdown(o) {
  const w = o.quote_window;
  if (!w?.units) return "";
  const days = Math.round(
    (Date.parse(w.expiry) - Date.parse(indiaDay())) / 86400000,
  );
  return `<div class="ops-box"><strong>Quotation</strong>${o.lines.map((l, i) => `<div class="ops-row"><span>${esc(l.name)} · ${l.qty} × ${moneyIN(w.units[i])}</span><b>${moneyIN(l.qty * w.units[i])}</b></div>`).join("")}
 <p>Delivery ${moneyIN(w.freight)} · Tax ${moneyIN(w.tax)} · Discount ${moneyIN(w.discount)}</p><strong>Total ${moneyIN(o.price)}</strong><p>${esc(w.terms)}</p>${o.status === "Priced" ? "<p>Valid through " + esc(w.expiry) + " · " + (days < 0 ? "Expired" : days === 0 ? "Last day" : days + " days left") + "</p>" : ""}</div>`;
}
function enquiryEditor(card, e, api) {
  const box = document.createElement("div");
  box.className = "ops-fields";
  box.innerHTML =
    choices(
      "stage",
      ["New", "Contacted", "Follow-up", "Converted", "Closed"],
      e.stage,
    ) +
    inputBox("Follow-up date", "followup", e.followup, 'type="date"') +
    inputBox("Private notes", "memo", e.memo, 'maxlength="1000"') +
    '<button class="line">Save enquiry</button><span role="status"></span>';
  box.querySelector("button").onclick = async () => {
    try {
      await api("seller/enquiries", { id: e.id, ...readBox(box) });
      box.lastChild.textContent = "Saved";
    } catch (err) {
      box.lastChild.textContent = err.message;
    }
  };
  card.append(box);
}
const readBox = (el) =>
  Object.fromEntries(
    [...el.querySelectorAll("input,textarea,select")].map((x) => [
      x.name,
      x.type === "checkbox" ? x.checked : x.value,
    ]),
  );
function workspace(api) {
  const nav = $("#sellerViews");
  if (!nav) return;
  const panel = document.createElement("section");
  panel.className = "wrap ops-panel";
  panel.hidden = true;
  nav.after(panel);
  nav.insertAdjacentHTML(
    "beforeend",
    [
      "Overview",
      "Reports",
      "Partner report",
      "Catalog",
      "Customers",
      "Activity",
      "Settings",
    ]
      .map(
        (t) => '<button class="line" data-area="' + t + '">' + t + "</button>",
      )
      .join(""),
  );
  let area = "",
    offset = 0,
    q = "",
    catalog = [];
  function editor(p = {}) {
    panel.innerHTML = `<button class="line" data-return>← Catalog</button><h1>${p.id ? "Edit product" : "New product"}</h1>
 <div class="ops-fields" id="productEditor">${inputBox("Product name", "name", p.name)}${choices("category", cats, p.category)}${inputBox("Pack size", "size", p.size)}
 <label>Description<textarea name="description" maxlength="650">${esc(p.description)}</textarea></label>
 ${inputBox("Ingredients and allergens", "ingredients", p.ingredients)}${inputBox("Storage and shelf life", "storage", p.storage)}
 <label>Product image · up to 1 MB<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label>
 ${["featured", "hidden", "archived"].map((k, i) => '<label class="ops-check"><input type="checkbox" name="' + k + '" ' + (p[k] ? "checked" : "") + ">" + ["Featured on homepage", "Hide from shoppers", "Archive product"][i] + "</label>").join("")}
 <button class="cta" data-save-product="${p.id || ""}">Save product</button><p role="alert"></p></div>`;
  }
  async function open() {
    const current = area;
    panel.innerHTML = listSkeleton("Loading dashboard…");
    try {
      if (area === "Reports") return await showReports(panel, api);
      let html = "<h1>" + area + "</h1>";
      if (area === "Overview" || area === "Settings") {
        const { summary: s, metrics: m } = await api("seller/overview");
        html +=
          area === "Settings"
            ? '<p>Enter the delivery PIN codes confirmed by the business. Other locations will require review.</p><textarea aria-label="Serviceable PIN codes" name="pins">' +
              esc(s.pins) +
              '</textarea><button class="cta" data-pins>Save coverage</button>'
            : `<small>Needs attention</small><div class="ops-stats">${[
                ["New enquiries", s.enquiries],
                ["Awaiting assignment", s.unassigned],
                ["Failed attempts", s.failed],
                ["Cancellations", s.cancellations],
                ["Failed emails", s.mail],
              ]
                .map(([label, n]) => "<div><b>" + n + "</b>" + label + "</div>")
                .join("")}</div>
 <h2>All orders by status</h2>${m.map((x) => '<div class="ops-row"><span>' + esc(x.status) + "</span><strong>" + x.count + "</strong></div>").join("")}<p>Accepted order value · ${moneyIN(m.reduce((s, x) => s + Number(x.value), 0))}</p><a class="line" download="order-summary.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent("Status,Orders,Accepted INR\n" + m.map((x) => [x.status, x.count, x.value].join(",")).join("\n"))}">Download summary CSV</a>`;
      } else if (area === "Partner report") {
        const partners = await api("seller/performance");
        html +=
          "<p>Orders by current partner. Cash outstanding is the amount collected but not yet handed over.</p>" +
          (pagedItems(
            partners,
            (items) =>
              items
                .map(
                  (p) =>
                    `<div class="ops-box"><h2>${esc(p.name)}</h2><p>${p.jobs} assignments · ${p.delivered} delivered · ${p.rejected} declined · ${p.returned} returned</p><strong>${moneyIN(p.outstanding)} outstanding · ${moneyIN(p.settled)} settled</strong></div>`,
                )
                .join(""),
            12,
          ) || "<p>No partners yet.</p>");
      } else if (area === "Catalog") {
        catalog = await api("seller/catalog");
        html +=
          '<button class="cta" data-edit="">Add product</button>' +
          pagedItems(
            catalog,
            (items) =>
              items
                .map(
                  (p) =>
                    `<div class="ops-row"><img width="64" height="68" alt="" src="${p.image || `images/${p.id}480.webp`}"><span>${esc(p.name)} · ${esc(p.size)}<br>${p.archived ? "Archived" : p.hidden ? "Hidden" : p.featured ? "Featured" : "Visible"}</span><button class="line" data-edit="${p.id}">Edit</button></div>`,
                )
                .join(""),
            12,
          );
      } else {
        const buyers = area === "Customers";
        const data = await api(
          "seller/" +
            (buyers ? "customers" : "audit") +
            "?offset=" +
            offset +
            "&q=" +
            encodeURIComponent(q),
        );
        if (!panel.isConnected) return;
        offset = data.offset;
        validPage(data.total);
        html +=
          (buyers
            ? inputBox("Find customer", "q", q, 'type="search"') +
              '<button class="line" data-find>Search</button>'
            : "") +
          pager(offset, data.total) +
          data
            .slice(0, 50)
            .map(
              (r) =>
                `<div class="ops-row"><span>${esc(r.email)}<br>${buyers ? esc(r.name) + " · " + esc(r.city) : esc(r.action) + " · " + esc(r.target)}</span><span>${buyers ? r.orders + " orders · " : ""}${new Date(r.latest || r.created).toLocaleString("en-IN")}</span></div>`,
            )
            .join("") +
          (data.length
            ? pager(offset, data.total)
            : "<p>No matching records.</p>");
      }
      if (area === current) panel.innerHTML = html + '<p role="alert"></p>';
    } catch (e) {
      panel.textContent = e.message;
    }
  }
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    area = b.dataset.area;
    panel.hidden = !area;
    nav
      .querySelectorAll("button")
      .forEach((x) => x.setAttribute("aria-pressed", x === b));
    if (!area) return;
    $("#sellerPanel").hidden = $("#sellerEnquiries").hidden = true;
    q = param("q");
    offset = pageStart();
    open();
  });
  panel.onkeydown = (e) => {
    if (e.key === "Enter" && e.target.name === "q")
      panel.querySelector("[data-find]").click();
  };
  panel.onclick = async (e) => {
    if (area === "Reports") return;
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    try {
      if ("edit" in d) return editor(catalog.find((p) => p.id === d.edit));
      if ("find" in d) {
        q = readBox(panel).q.trim();
        remember({ q, page: null });
        offset = 0;
      }

      if ("pins" in d) await api("seller/coverage", readBox(panel));
      if ("saveProduct" in d) {
        const p = catalog.find((x) => x.id === d.saveProduct);
        const file = panel.querySelector("[type=file]").files[0];
        if (file && file.size > 1000000)
          throw Error("Choose an image under 1 MB.");
        b.disabled = true;
        const image = file
          ? await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.onerror = reject;
              r.readAsDataURL(file);
            })
          : null;
        await api("seller/catalog", {
          ...readBox(panel),
          id: p?.id,
          version: p?.version,
          image,
        });
        products = await api("catalog");
        cleanCart();
      }
      await open();
    } catch (err) {
      b.disabled = false;
      panel.querySelector("[role=alert]").textContent = err.message;
    }
  };
}
function cleanCart() {
  for (const id in state.cart) if (!product(id)) delete state.cart[id];
  persist();
}
function customerTools(api, user, prefs, history) {
  const host = $("#buyerTools");
  if (!host) return;
  const addresses = prefs.addresses || [];
  host.innerHTML = `<div class="ops-box"><div class="ops-row"><a class="line" href="#saved">Wishlist</a><button class="line" data-allout>Sign out everywhere</button></div>
 <div id="inbox"></div>
 <label class="ops-check"><input type="checkbox" data-emails ${prefs.emailUpdates === false ? "" : "checked"}>Email me routine order updates</label>
 <p>Quotes and delivery codes still arrive by email.</p>
 <details><summary>Address book · ${addresses.length}</summary>${addresses.map((a, i) => `<div class="ops-row"><span>${esc(a.name)} · ${esc(a.street)}, ${esc(a.city)} ${esc(a.pin)}</span><button class="line" data-use="${i}">Use as default</button><button class="line" data-remove-address="${i}">Remove</button></div>`).join("")}<button class="line" data-store>Save address from delivery profile</button></details>
 </div><div class="ops-fields">${inputBox("Find an order", "findOrder", param("q"), 'placeholder="Product, reference, status or date"')}<button class="line" data-search>Search orders</button><button class="line" data-quotes>Pending quotes</button><button class="line" data-reset-orders>All orders</button></div>`;
  if (param("tab") === "notifications") {
    const box = $("#inbox");
    box.textContent = "Loading updates…";
    api("notifications")
      .then((data) => {
        box.innerHTML =
          data
            .map(
              (n) =>
                "<p>MM-" +
                n.order_id.slice(0, 8).toUpperCase() +
                " · " +
                esc(n.event) +
                " · " +
                new Date(n.created).toLocaleString("en-IN") +
                "</p>",
            )
            .join("") || "<p>No updates yet.</p>";
      })
      .catch((err) => {
        box.textContent = err.message;
      });
  }
  host.onkeydown = (e) => {
    if (e.key === "Enter" && e.target.name === "findOrder")
      host.querySelector("[data-search]").click();
  };
  host.onclick = async (e) => {
    const b = e.target.closest("button,input");
    if (!b) return;
    const d = b.dataset;
    try {
      if ("allout" in d && (await reviewAction("Sign out on all devices?"))) {
        await api("logout-all", {});
        if (typeof BroadcastChannel === "function")
          new BroadcastChannel("mm-session").postMessage("signed-out");
        location.reload();
      }
      if ("emails" in d) {
        prefs.emailUpdates = b.checked;
        Object.assign(
          prefs,
          await api("preferences", { addresses: [], saved: [], ...prefs }),
        );
      }
      if ("use" in d) {
        user.profile = await api("profile", addresses[d.use]);
        render();
      }
      if ("store" in d || "removeAddress" in d) {
        const next =
          "store" in d
            ? [...addresses, readBox($("#delivery"))]
            : addresses.filter((_, i) => i !== Number(d.removeAddress));
        Object.assign(
          prefs,
          await api("preferences", { saved: [], ...prefs, addresses: next }),
        );
        render();
      }
      if ("search" in d || "quotes" in d || "resetOrders" in d)
        history(
          "quotes" in d
            ? "Priced"
            : "search" in d
              ? host.querySelector("[name=findOrder]").value
              : "",
        );
    } catch (err) {
      $("#accountError").textContent = err.message;
    }
  };
}
function publicExtras(api) {
  const pin = $("#checkArea");
  if (pin)
    pin.onclick = async () => {
      try {
        const x = await api(
          "coverage?pin=" + encodeURIComponent($("#areaPin").value),
        );
        $("#pinResult").textContent = x.covered
          ? "We serve this PIN. Timing is confirmed with your quote."
          : "Request a quote for a manual delivery check.";
      } catch (e) {
        $("#pinResult").textContent = e.message;
      }
    };
}
const pinCheck =
  '<div class="ops-box"><label>Delivery PIN code<input id="areaPin" inputmode="numeric" maxlength="6"></label><button type="button" class="line" id="checkArea">Check coverage</button><p id="pinResult" role="status"></p></div>';

function mountAlerts(api) {
  const anchor = $("#sellerViews") || $("#partnerDeliveries");
  if (!anchor) return;
  const admin = anchor.id === "sellerViews";
  const feed = document.createElement("details");
  feed.className = "wrap ops-alerts";
  feed.innerHTML =
    '<summary>Recent notifications</summary><div role="status"></div>';
  if (admin) anchor.after(feed);
  else anchor.prepend(feed);
  feed.ontoggle = async () => {
    if (!feed.open) return;
    const box = feed.lastChild;
    box.textContent = "Loading…";
    try {
      const data = await api((admin ? "seller" : "partner") + "/notifications");
      box.innerHTML =
        data
          .map(
            (x) =>
              '<div class="ops-row"><b>' +
              esc(x.event) +
              "</b><span>" +
              (x.event.endsWith(" enquiry") ? "Enquiry " : "MM-") +
              x.order_id.slice(0, 8).toUpperCase() +
              "</span><time>" +
              new Date(x.created).toLocaleString("en-IN") +
              "</time></div>",
          )
          .join("") || "No updates yet.";
    } catch (e) {
      box.textContent = e.message;
    }
  };
}
