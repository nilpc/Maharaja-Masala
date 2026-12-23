function setupEnquiryGuide() {
  const form = document.querySelector("#ask");
  if (!form) return;
  const guides = {
    Distribution:
      "Tell us about your distribution business, the towns and retailers you serve, and your expected monthly volumes.",
    Delivery:
      "Include your order reference and the help you need. Keep your delivery code private.",
    Wholesale:
      "List the spices, pack sizes, quantities and delivery PIN code you need.",
    "Product information":
      "Tell us which spice or pack size you are asking about.",
    Retail: "Tell us where you shop and which product you are looking for.",
    "Quality documents": "Mention the product and the document you need.",
  };
  const update = () => {
    const category = form.elements.category.value;
    document.querySelector("#enquiryGuide").textContent =
      guides[category] || "Tell us what you need and where you’re based.";
    form.querySelector("button").textContent =
      category === "Distribution"
        ? "Send partnership enquiry →"
        : "Send enquiry →";
  };
  form.elements.category.onchange = update;
  form.onreset = () => queueMicrotask(update);
  update();
}
function installEnquiryForm(api) {
  const pending = new WeakMap();
  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.id !== "ask") return;
    event.preventDefault();
    const submit = form.querySelector("button");
    if (submit.disabled) return;
    const success = form.querySelector('[role="status"]');
    const error = form.querySelector('[role="alert"]');
    success.textContent = error.textContent = "";
    const data = {
      ...Object.fromEntries(new FormData(form)),
      source: form.dataset.source,
    };
    const snapshot = JSON.stringify(data);
    let request = pending.get(form);
    if (request?.snapshot !== snapshot) {
      request = { snapshot, id: crypto.randomUUID() };
      pending.set(form, request);
    }
    submit.disabled = true;
    try {
      const receipt = await api("enquiries", {
        ...data,
        requestId: request.id,
      });
      pending.delete(form);
      if (
        snapshot ===
        JSON.stringify({
          ...Object.fromEntries(new FormData(form)),
          source: form.dataset.source,
        })
      ) {
        form.reset();
      }
      success.textContent =
        "Enquiry received. Your reference is " + enquiryRef(receipt.id) + ".";
    } catch (err) {
      error.textContent = err.message;
    } finally {
      submit.disabled = false;
    }
  });
}

function enquiryRef(id) {
  return "EN-" + id.slice(0, 8).toUpperCase();
}

function mountEnquiries(root, api) {
  const body = root.querySelector(".enquiry-list");
  const feedback = root.querySelector('[role="status"]');
  let request = 0;
  const refresh = root.querySelector("[data-enquiry-refresh]");
  let offset = pageStart(25);
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Search by name, stage or Distributor";
  search.setAttribute("aria-label", "Search enquiries");
  refresh.before(search);
  search.value = param("q");
  search.onchange = () => {
    remember({ q: search.value.trim(), page: null });
    load(0);
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter") search.blur();
  };

  async function load(start) {
    const token = ++request;
    refresh.disabled = true;
    feedback.textContent = "Loading enquiries…";

    try {
      const data = await api(
        "seller/enquiries?offset=" +
          start +
          "&q=" +
          encodeURIComponent(search.value),
      );
      if (!root.isConnected || token !== request) return;
      offset = data.offset;
      validPage(data.total, 25);

      for (const el of root.querySelectorAll(".enquiry-pagination"))
        el.innerHTML = pager(offset, data.total, 25);
      body.replaceChildren();
      for (const enquiry of data.enquiries) {
        const card = document.createElement("article");
        card.className = "enquiry-card";
        const heading = document.createElement("h2");
        heading.textContent = enquiry.name;
        const category = document.createElement("small");
        category.textContent =
          (enquiry.category === "Distribution"
            ? "Distributor partnership"
            : enquiry.source + " · " + enquiry.category) +
          " · " +
          enquiryRef(enquiry.id);
        const contact = document.createElement("p");
        const reply = document.createElement("a");
        reply.href =
          "mailto:" +
          encodeURIComponent(enquiry.email) +
          "?subject=" +
          encodeURIComponent(enquiryRef(enquiry.id));
        reply.textContent = enquiry.email;
        contact.append(enquiry.city + " · ", reply);
        const received = document.createElement("p");
        received.className = "enquiry-date";
        received.textContent =
          new Date(enquiry.created).toLocaleString("en-IN", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Kolkata",
          }) + " IST";
        const message = document.createElement("p");
        message.className = "enquiry-message";
        message.textContent = enquiry.message;
        card.append(category, heading, contact, received, message);
        enquiryEditor(card, enquiry, api);
        body.append(card);
      }
      feedback.textContent = data.enquiries.length
        ? "Showing enquiries " +
          (offset + 1) +
          "–" +
          (offset + data.enquiries.length)
        : "No enquiries yet.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      if (token === request) refresh.disabled = false;
    }
  }

  refresh.onclick = () => load(offset);
  load(offset);
}

function installSellerViews(api) {
  const orders = document.querySelector("#sellerPanel");
  const enquiries = document.querySelector("#sellerEnquiries");
  const controls = document.querySelector("#sellerViews");
  if (!enquiries || !controls) return;
  const buttons = [...controls.querySelectorAll("button")];
  let opened = false;
  controls.addEventListener("click", (event) => {
    const selected = event.target.closest("button[data-seller-view]");
    if (!selected) return;
    const showingEnquiries = selected.dataset.sellerView === "enquiries";
    buttons.forEach((button) =>
      button.setAttribute("aria-pressed", button === selected),
    );
    enquiries.hidden = !showingEnquiries;
    orders.hidden = showingEnquiries;
    if (showingEnquiries && !opened) {
      opened = true;
      mountEnquiries(enquiries, api);
    }
  });
}

function mountDeliveryTeam(root, api) {
  const form = root.querySelector("form");
  const feedback = root.querySelector('[role="status"]');
  const list = root.querySelector(".delivery-team-list");

  async function load() {
    try {
      const people = await api("seller/delivery-partners");
      list.innerHTML =
        people
          .map(
            (person) => `<article class="shipment-card">
        <h2>${esc(person.name)}</h2><p>${esc(person.email)} · ${esc(person.business_phone)}</p>
        <p>${person.active ? "Active" : "Access disabled"}</p>
        ${person.active ? `<button class="line" data-disable-partner="${esc(person.id)}">Disable access</button>` : ""}
      </article>`,
          )
          .join("") || "<p>No delivery partners yet.</p>";
    } catch (error) {
      feedback.textContent = error.message;
    }
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const submit = form.querySelector("button");
    submit.disabled = true;
    try {
      await api(
        "seller/delivery-partners",
        Object.fromEntries(new FormData(form)),
      );
      form.reset();
      feedback.textContent = "Delivery partner saved.";
      await load();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-disable-partner]");
    if (
      !button ||
      !(await reviewAction(
        "Disable this partner’s access to assigned deliveries?",
      ))
    )
      return;
    button.disabled = true;
    try {
      await api("seller/delivery-partners/disable", {
        id: button.dataset.disablePartner,
      });
      feedback.textContent = "Delivery partner access disabled.";
      await load();
    } catch (error) {
      feedback.textContent = error.message;
      button.disabled = false;
    }
  });
  load();
}

function mountPartnerDeliveries(root, api) {
  availability(root, api);
  const feedback = root.querySelector('[role="status"]');
  const list = root.querySelector(".partner-jobs");
  const refresh = root.querySelector("[data-refresh-deliveries]");
  let orders = [],
    offset = pageStart(8);
  let busy = false;

  async function load() {
    const records = await api(
      "partner/deliveries?limit=8&offset=" + offset + "&" + filters,
    );
    const open = openedRecords(list);
    orders = records;
    if (!root.isConnected) return;
    offset = records.offset;
    validPage(records.total, 8);
    const controls = pager(offset, orders.total, 8);
    list.innerHTML =
      controls +
      (orders
        .map((order) => {
          const contact = order.contact;
          return foldRecord(
            order,
            `<article class="record" data-delivery-id="${esc(order.id)}">
        ${contact ? `<p><small>${esc(order.manual_shipment.priority || "Standard")} · ${order.manual_shipment.window.from > indiaDay() ? "Upcoming" : order.manual_shipment.window.to < indiaDay() ? "Overdue" : "Today"}</small><br><strong>Deliver to ${esc(contact.name)}</strong><br><a class="line" target="_blank" rel="noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([contact.street, contact.city, contact.pin].join(", "))}">Navigate →</a><br>${[contact.street, contact.city, contact.pin].map(esc).join(", ")}</p>` : ""}
        <strong>${order.cash_status ? esc(order.cash_status) : order.manual_shipment.status === "Returned" ? "Returned" : order.manual_shipment.status === "Exception requested" ? "Pending verification" : "Cash on delivery"} · ${moneyIN(order.cod_amount)}</strong>${shipmentCard({ ...order, manual_workflow: true }, true)}
      </article>`,
            open,
            true,
          );
        })
        .join("") ||
        (filters.size
          ? '<p>No matching deliveries. <a class="line" href="/deliveries">Clear filters</a></p>'
          : "<p>No assignments yet. New deliveries will appear here.</p>")) +
      controls;
    restoreRecordFocus(list, open);
  }
  async function refreshList() {
    if (busy) return;
    busy = true;
    refresh.disabled = true;
    try {
      await load();
      feedback.textContent = "";
    } catch (error) {
      list.replaceChildren();
      feedback.textContent = error.message;
    } finally {
      busy = refresh.disabled = false;
    }
  }
  const filters = deliveryFilters(root, refresh);
  list.innerHTML = listSkeleton("Loading deliveries…");
  refresh.onclick = refreshList;
  watchOrders(
    root,
    async () => {
      if (
        !busy &&
        !list.querySelector("input:focus,select:focus") &&
        ![...list.querySelectorAll("input")].some(
          (f) => f.value !== f.defaultValue,
        )
      )
        await refreshList();
      else feedback.textContent = "Refresh to see the latest deliveries.";
    },
    api,
    "partner",
  );
  list.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-shipment-action]");
    if (!button || busy) return;
    const card = button.closest("[data-delivery-id]");
    const order = orders.find((item) => item.id === card.dataset.deliveryId);
    const input = Object.fromEntries(
      [...card.querySelectorAll("input,select")].map((field) => [
        field.name,
        field.value,
      ]),
    );
    if (!(await confirmShipment(button.dataset.shipmentAction, order.id)))
      return;
    busy = button.disabled = refresh.disabled = true;
    try {
      await api("partner/deliveries", {
        ...input,
        id: order.id,
        revision: order.revision,
        action: button.dataset.shipmentAction,
      });
      await load();
      feedback.textContent = "Delivery updated.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      busy = button.disabled = refresh.disabled = false;
    }
  });
  refreshList();
}
