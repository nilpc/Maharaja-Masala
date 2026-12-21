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
  const previous = root.querySelector("[data-previous]");
  const next = root.querySelector("[data-next]");
  const refresh = root.querySelector("[data-enquiry-refresh]");
  let offset = 0;

  async function load(start) {
    if (refresh.disabled) return;
    [previous, next, refresh].forEach((button) => {
      button.disabled = true;
    });
    feedback.textContent = "Loading enquiries…";
    let more = false;
    try {
      const data = await api("seller/enquiries?offset=" + start);
      if (!root.isConnected) return;
      offset = start;
      more = data.more;
      body.replaceChildren();
      for (const enquiry of data.enquiries) {
        const card = document.createElement("article");
        card.className = "enquiry-card";
        const heading = document.createElement("h3");
        heading.textContent = enquiry.name;
        const category = document.createElement("small");
        category.textContent =
          enquiry.source +
          " · " +
          enquiry.category +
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
      refresh.disabled = false;
      previous.disabled = offset === 0;
      next.disabled = !more;
    }
  }

  previous.onclick = () => load(Math.max(0, offset - 25));
  next.onclick = () => load(offset + 25);
  refresh.onclick = () => load(offset);
  load(0);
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
