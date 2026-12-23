function openedRecords(root) {
  const ids = new Set(
    [...root.querySelectorAll("details[data-record][open]")].map(
      (el) => el.dataset.record,
    ),
  );
  ids.focused =
    document.activeElement?.closest("[data-record]")?.dataset.record;
  return ids;
}
function restoreRecordFocus(root, ids) {
  if (ids.focused)
    root
      .querySelector('[data-record="' + ids.focused + '"]>summary')
      ?.focus({ preventScroll: true });
}
function foldRecord(o, body, open, job = false) {
  const ship = o.manual_shipment;
  const status =
    o.cancellation === "Requested"
      ? "Cancellation requested"
      : o.status === "Cancelled"
        ? o.status
        : ship?.status || o.status;
  const date = job
    ? deliveryDates(ship.window)
    : new Date(o.created).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
  const title = job
    ? o.contact?.name || ship.reference || "Delivery assignment"
    : o.lines[0].name +
      (o.lines.length > 1 ? " + " + (o.lines.length - 1) + " more" : "");
  const price = job ? o.cod_amount : o.price;
  return `<details class="work-item" data-record="${o.id}" ${open.has(o.id) ? "open" : ""}><summary>
 <span class="work-title"><b>${esc(title)}</b><span>MM-${o.id.slice(0, 8).toUpperCase()} · ${esc(date)}</span></span>
 <span class="work-status">${job && ship.priority === "Urgent" ? "Urgent · " : ""}${esc(status)}</span>
 <strong>${price != null ? moneyIN(price) : "Awaiting quote"}</strong>
 <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>
 </summary>${body}</details>`;
}
function deliveryFilters(root, refresh) {
  const form = document.createElement("form");
  form.className = "job-filters";
  form.action = "/deliveries";
  function select(key, title, items) {
    return (
      "<label>" +
      title +
      '<select name="' +
      key +
      '"><option value="">All</option>' +
      items
        .map(
          (v) =>
            "<option " +
            (param(key) === v ? "selected" : "") +
            ">" +
            v +
            "</option>",
        )
        .join("") +
      "</select></label>"
    );
  }
  form.innerHTML =
    select("status", "Status", [
      "Assigned",
      "Accepted",
      "Rejected",
      "Dispatched",
      "Out for delivery",
      "Delivery attempt failed",
      "Retry scheduled",
      "Exception requested",
      "Returning",
      "Returned",
      "Delivered",
    ]) +
    select("priority", "Priority", ["Urgent", "Standard"]) +
    '<label>Delivery date<input type="date" name="date"></label><button type="submit" class="cta">Apply filters</button><a class="line" href="/deliveries">Clear</a>';
  form.elements.date.value = param("date");
  refresh.after(form);
  const params = () =>
    new URLSearchParams([...new FormData(form)].filter(([, v]) => v));
  form.onsubmit = (e) => {
    e.preventDefault();
    const q = params().toString();
    location.assign("/deliveries" + (q ? "?" + q : ""));
  };
  return params();
}
function dashboardShell(user) {
  const seller = $("#sellerViews"),
    buyer = $("#buyerTools"),
    driver = $("#partnerDeliveries"),
    team = $("#deliveryTeam");
  const enabled = !!(user && (seller || buyer || driver || team));
  document.body.classList.toggle("dashboard", enabled);
  if (!enabled) return;
  const bar = document.createElement("div");
  bar.className = "work-bar";
  bar.innerHTML = `<div class="wrap"><a href="/"><img src="/images/brand.svg" alt="Maharaja home"></a><strong>${buyer ? "My account" : driver ? "Delivery partner" : "Admin"}</strong>
 <a href="${buyer ? "/products" : team ? "/admin" : "/account"}">${buyer ? "Shop" : team ? "Orders" : "Account"}</a>
 <button data-auth="logout">Sign out</button></div>`;
  $("main").prepend(bar);
  if (seller) {
    const menu = document.createElement("button");
    menu.className = "work-menu wrap";
    menu.type = "button";
    menu.setAttribute("aria-controls", "sellerViews");
    menu.setAttribute("aria-expanded", "false");
    menu.setAttribute("aria-label", "Dashboard menu");
    menu.textContent = "Dashboard menu";
    seller.before(menu);
    menu.onclick = () =>
      menu.setAttribute(
        "aria-expanded",
        menu.getAttribute("aria-expanded") === "false",
      );
    seller.onkeydown = (e) => {
      if (e.key === "Escape") {
        menu.setAttribute("aria-expanded", "false");
        menu.focus();
      }
    };
  }
  if (buyer) accountSections(buyer);
}
function accountSections(host) {
  const sections = ["Orders", "Profile", "Addresses", "Notifications"];
  const active =
    sections.find((v) => v.toLowerCase() === param("tab")) || "Orders";
  const nav = document.createElement("div");
  nav.className = "account-nav";
  nav.setAttribute("role", "navigation");
  nav.setAttribute("aria-label", "Account sections");
  nav.innerHTML = sections
    .map(
      (v) =>
        '<a href="/account' +
        (v === "Orders" ? "" : "?tab=" + v.toLowerCase()) +
        '" ' +
        (v === active ? 'aria-current="page"' : "") +
        ">" +
        v +
        "</a>",
    )
    .join("");
  host.before(nav);
  document.title = active + " · My account | Maharaja Masala";
  const profile = active === "Profile",
    alerts = active === "Notifications",
    orders = active === "Orders",
    addresses = active === "Addresses";
  $("#profilePanel").hidden = !profile;
  $("#history").hidden = $(".historyTitle").hidden = !orders;
  host.querySelector(".ops-fields").hidden = !orders;
  host.querySelector(".ops-box").hidden = orders;
  const addr = host.querySelector(".ops-box details");
  addr.hidden = !addresses;
  addr.open = addresses;
  host.querySelector(":scope > details").hidden = !profile;
  host.querySelector(".ops-row").hidden = !profile;
  document.querySelector("main .identityLine").append(host.querySelector("a"));
  host.querySelector(".ops-check").hidden = host.querySelector(
    ".ops-box p",
  ).hidden = !alerts;
}

function reviewAction(message, options = {}) {
  const el = document.createElement("dialog");
  el.className = "review-action";
  el.setAttribute("aria-labelledby", "review-heading");
  el.setAttribute("aria-describedby", "review-copy");
  el.innerHTML =
    '<form method="dialog"><h2 id="review-heading"></h2><p id="review-copy"></p>' +
    (options.note
      ? '<label>Note to seller<textarea maxlength="400" rows="3"></textarea></label>'
      : "") +
    '<div><button type="button" class="line" autofocus>Go back</button><button class="cta" value="yes"></button></div></form>';
  el.querySelector("h2").textContent = options.title || "Confirm action";
  el.querySelector("p").textContent = message;
  el.querySelector(".cta").textContent = options.label || "Confirm";
  el.querySelector(".line").onclick = () => el.close();
  el.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.close("yes");
  };
  document.body.append(el);
  return new Promise((resolve) => {
    el.onclose = () => {
      const yes = el.returnValue === "yes";
      resolve(
        options.note
          ? yes
            ? el.querySelector("textarea").value.trim()
            : null
          : yes,
      );
      el.remove();
    };
    el.showModal();
    if (options.note) el.querySelector("textarea").focus();
  });
}
function orderTimeline(o) {
  if (!o.timeline?.length) return "";
  return (
    '<details class="order-log"><summary>Order timeline · ' +
    o.timeline.length +
    '</summary><ol class="shipment-events">' +
    o.timeline
      .map(
        (e) =>
          "<li><strong>" +
          esc(e.label) +
          '</strong><time datetime="' +
          esc(e.at) +
          '">' +
          new Date(e.at).toLocaleString("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
          }) +
          " IST</time></li>",
      )
      .join("") +
    "</ol></details>"
  );
}
function listSkeleton(label) {
  return (
    '<div class="list-wait" role="status">' +
    esc(label) +
    "<span></span><span></span><span></span></div>"
  );
}
async function pendingCheckout(payload) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const key =
    "mmPending:" +
    Array.from(new Uint8Array(bytes), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const id = sessionStorage.getItem(key) || crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return { id, complete: () => sessionStorage.removeItem(key) };
}
function confirmShipment(action, id) {
  const messages = {
    deliver:
      "Confirm that you have collected the full cash amount and handed the parcel to the recipient.",
    fail: "Record a failed attempt and notify the customer?",
    return:
      "Start a return to the seller? This stops the current delivery attempt.",
    receiveReturn: "Confirm that the returned parcel is back with the seller.",
    requestException:
      "Submit this cash collection for seller review without a handover code?",
    approveException:
      "Confirm delivery and full cash collection without a customer code?",
    denyException: "Reject this exception and send a new handover code?",
    reject:
      "Decline this assignment and return it to the seller for reassignment?",
    reassign:
      "Transfer this delivery and revoke access for the previous partner?",
  };
  return messages[action]
    ? reviewAction(messages[action], {
        title: "Order MM-" + id.slice(0, 8).toUpperCase(),
      })
    : true;
}
