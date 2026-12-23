// Customer data only lives in this tab's memory and the signed-in API.
function installAccounts() {
  installCashFlows(api);
  let prefs = {},
    offset = 0,
    search = "";
  async function syncPrefs() {
    if (!user) return;
    prefs = await api("preferences");
    if (prefs.saved) {
      state.saved = prefs.saved;
      persist();
    } else if (state.saved.length)
      prefs = await api("preferences", { addresses: [], saved: state.saved });
  }
  document.addEventListener("click", async (e) => {
    if (!user) return;
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    try {
      if (d.do === "fav") {
        prefs.saved = state.saved;
        await api("preferences", { addresses: [], ...prefs });
      }

      if (d.support) {
        location.assign("/contact");
        sessionStorage.helpOrder = d.support;
      }
      if (d.handover) {
        const x = await api("orders/" + d.handover + "/handover");
        show(
          "Delivery code",
          "<p>Share this only when you receive your order.</p><h2>" +
            esc(x.code) +
            "</h2><p>Expires " +
            new Date(x.until).toLocaleTimeString() +
            "</p>",
        );
      }
      if (d.respond) {
        const note = await reviewAction(
          d.respond === "Revise"
            ? "What should the seller change?"
            : "Decline this quote? Add an optional reason.",
          {
            note: true,
            title:
              d.respond === "Revise" ? "Request a revision" : "Decline quote",
            label: d.respond === "Revise" ? "Send request" : "Decline quote",
          },
        );
        if (note === null) return;
        await api("orders/respond", {
          decision: d.respond,
          id: d.orderKey,
          revision: Number(d.version),
          note,
        });
        history();
      }
    } catch (err) {
      toast(esc(err.message));
    }
  });

  let session = {},
    user = null,
    orders = [],
    queryVersion = 0,
    pendingEmail = "",
    googleReady;
  const updates =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel("mm-session")
      : null;
  if (updates)
    updates.onmessage = () => {
      forget();
      location.reload();
    };
  let lastActivity = Date.now();
  function activeSession(e) {
    if (
      !e.isTrusted ||
      !user ||
      !(user.seller || user.deliveryPartner) ||
      document.hidden ||
      Date.now() - lastActivity < 120000
    )
      return;
    lastActivity = Date.now();
    api("activity", {}).catch(() => {});
  }
  for (const name of ["pointerdown", "keydown"])
    document.addEventListener(name, activeSession, { passive: true });
  const statuses = [
    "Received",
    "Reviewing",
    "Priced",
    "Confirmed",
    "Dispatched",
    "Delivered",
    "Closed",
  ];
  const safeError = (target, message) => {
    const box = target?.querySelector("[role=alert]") || $("#accountError");
    if (box) box.textContent = message;
    else toast(esc(message));
  };
  async function api(path, body) {
    const response = await fetch("/api/" + path, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => {
      throw Error(
        "The server did not respond as expected. Refresh and try again.",
      );
    });
    if (!response.ok) {
      if (
        user &&
        (response.status === 401 ||
          (response.status === 403 && path.startsWith("partner/") && !body))
      ) {
        forget();
        render();
        toast("Your session or access has changed. Sign in again.");
      }
      throw Error(data.message || "Connection failed. Please try again.");
    }
    if (response.headers.has("X-Total-Count")) {
      data.total = Number(response.headers.get("X-Total-Count"));
      data.offset = Number(response.headers.get("X-Page-Offset"));
    }
    return data;
  }
  function forget() {
    user = null;
    prefs = {};
    search = "";
    offset = 0;
    state.saved = [];
    persist();
    orders = [];
    pendingEmail = "";

    queryVersion++;
    modal.close();
  }
  const err = '<div class="loginError" role="alert"></div>';
  function loginBox(cart) {
    const provider = session.clientId ? '<div id="googleButton"></div>' : "";
    const code = pendingEmail
      ? `<form id="verify"><label>Code sent to ${esc(pendingEmail)}<input name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6"></label><p>Valid for 10 minutes.</p><button class="cta">Verify email →</button> <button class="line" type="button" data-auth="change">Change or resend</button>${err}</form>`
      : `<form id="start"><label>Email address<input type="email" name="email" autocomplete="email" placeholder="you@example.com" maxlength="254" required></label><button class="cta">Send email code →</button>${err}</form>`;
    return `<div class="identity"><small>${cart ? "Guest checkout" : "Your account"}</small><h3>${cart ? "Continue without a password" : "Find your orders"}</h3><p>Use the same email each time to see past orders and saved delivery details.</p>${provider}${session.emailLogin ? code : ""}${!session.emailLogin && !provider ? '<p class="note">Sign-in and checkout are unavailable. Your bag will stay on this device.</p>' : ""}<div id="accountError" role="alert"></div></div>`;
  }
  function fields() {
    const v = user.profile || {};
    return (
      input(
        "name",
        "Full name",
        v.name,
        'required minlength="2" maxlength="80" autocomplete="name"',
      ) +
      input(
        "phone",
        "Mobile number",
        v.phone,
        'type="tel" pattern="[6-9][0-9]{9}" required maxlength="10" autocomplete="tel-national" placeholder="10-digit Indian mobile number"',
      ) +
      input(
        "street",
        "House number, street and area",
        v.street,
        'required minlength="2" maxlength="180" autocomplete="street-address"',
      ) +
      input(
        "city",
        "City",
        v.city,
        'required minlength="2" maxlength="80" autocomplete="address-level2"',
      ) +
      input(
        "pin",
        "PIN code",
        v.pin,
        'required inputmode="numeric" pattern="[1-9][0-9]{5}" maxlength="6" autocomplete="postal-code"',
      )
    );
  }
  const logout = () =>
    `<div class="identityLine"><b>${esc(user.email)}</b><button type="button" data-auth="logout" class="line">Sign out</button></div>`;
  pages.cart = () =>
    page(
      "Wholesale enquiry",
      "Review your request",
      lines()
        ? `<div class="split checkout"><div>${lines()}<p>Cash on delivery only. We confirm availability and delivery dates with your quote. You can accept the quote in your account.</p><a href="#products" class="line">Continue shopping</a></div>${user ? `<form id="place" class="identity"><h3>Delivery details</h3>${logout()}${fields()}<p>We’ll save these details with your request and use them to fill in your next order.</p><button class="cta">Request a quote →</button>${err}</form>` : loginBox(true)}</div>`
        : empty("Your bag is empty.") + cta("products", "Find spices"),
    );
  pages.account = () =>
    !user
      ? page("My account", "Welcome back", loginBox(false))
      : page(
          "My account",
          user.profile.name
            ? "Welcome, " + esc(user.profile.name)
            : "Your account",
          `${logout()}<div id="buyerTools"></div><div id="accountError" role="alert"></div><section id="profilePanel"><h3>Delivery profile</h3><form id="delivery">${fields()}<button class="cta">Save details</button>${err}</form></section><div class="row historyTitle"><h3>Order history</h3><span class="sync-state" id="guestSync">Checking…</span><button class="line" data-auth="refresh">Refresh</button></div><div id="history" aria-live="polite">${listSkeleton("Loading your orders…")}</div>${user.seller ? cta("admin", "Manage orders") : ""}${user.deliveryPartner ? cta("deliveries", "My deliveries") : ""}`,
        ) +
        band(
          "On this device",
          "Saved recipes",
          state.cookbook.length
            ? dishCards(state.cookbook)
            : cta("recipes", "Explore recipes"),
          "linen",
        ) +
        recent();

  pages.admin = () =>
    !session.enabled || !user?.seller
      ? page(
          "Seller access",
          "Restricted dashboard",
          "<p>Sign in with the store owner’s Google account to manage orders.</p>" +
            cta("account", "Go to account"),
        )
      : (session.enabled
          ? '<div id="sellerViews" class="wrap" role="group" aria-label="Seller dashboard views"><button class="line" data-seller-view="orders" aria-pressed="true">Orders</button><button class="line" data-seller-view="enquiries" aria-pressed="false">Enquiries</button><a class="line" href="#delivery-team">Delivery partners</a></div>'
          : "") +
        '<section id="sellerPanel" class="wrap">Loading orders...</section>' +
        (session.enabled
          ? '<section id="sellerEnquiries" class="wrap" hidden><div class="row"><h1>Enquiries</h1><button class="line" data-enquiry-refresh>Refresh enquiries</button></div><p role="status"></p><div class="enquiry-pagination"></div><div class="enquiry-list"></div><div class="enquiry-pagination"></div></section>'
          : "");

  pages.deliveries = () =>
    user?.deliveryPartner
      ? page(
          "Delivery partner",
          "My deliveries",
          logout() +
            '<section id="partnerDeliveries"><button class="line" data-refresh-deliveries>Refresh deliveries</button><p role="status"></p><div class="partner-jobs"></div></section>',
        )
      : page(
          "Delivery partner",
          "Restricted access",
          "<p>Sign in with the approved delivery partner’s Google account.</p>" +
            cta("account", "Go to account"),
        );
  pages["delivery-team"] = () =>
    user?.seller
      ? page(
          "Seller dashboard",
          "Delivery partners",
          cta("admin", "Back to orders") +
            '<section id="deliveryTeam"><p>The partner must sign in to the store with Google once. Add that email and a business number customers can call.</p><form class="identity"><label>Verified Google email<input type="email" name="email" required maxlength="254"></label><label>Partner name<input name="name" minlength="2" maxlength="80" required></label><label>Business dispatch number<input type="tel" name="businessPhone" maxlength="16" required></label><button class="cta">Save partner</button></form><p role="status"></p><div class="delivery-team-list"></div></section>',
        )
      : page(
          "Seller access",
          "Restricted dashboard",
          cta("account", "Go to account"),
        );
  pages.privacy = () =>
    page(
      "Account information",
      "Privacy",
      '<p>We save your verified email, delivery profile and quote requests in our store database. When you send an enquiry, we save the details you provide so the team can respond. Use the account page to update delivery details for future orders. Sign out on shared devices.</p><p>Your bag and cookbook stay on this browser. Your saved spices and addresses sync to your account. Your assigned delivery partner sees the delivery address while fulfilling the order. We use Google for sign-in, Neon for storage and Resend for email. Contact Star Food Udyog through the enquiry form for corrections, access or deletion requests. Clearing browser data leaves account records intact.</p><button class="line" data-do="clear">Clear local data</button>',
    );
  function record(o, i) {
    const c = o.contact;
    const steps = statuses.slice(0, 6),
      position = steps.indexOf(o.status);
    const expired = (o.quote_window?.expiry || o.quote_window?.to) < indiaDay();
    const pending = o.cancellation === "Requested";
    const eligible = position >= 0 && position < 4 && !o.cancellation;
    return `<article class="record order-sheet"><div class="row"><strong>MM-${o.id.slice(0, 8).toUpperCase()}</strong><span>${new Date(o.created).toLocaleDateString("en-IN")} · ${esc(o.status)}</span></div>
 ${orderTimeline(o)}
 ${position < 0 ? "" : `<ol class="order-steps" aria-label="Order progress">${steps.map((v, j) => `<li class="${j <= position ? "done" : ""}" ${j === position ? 'aria-current="step"' : ""}>${v}</li>`).join("")}</ol>`}
 <p>${o.lines.map((l) => esc(l.name) + " · " + esc(l.size) + " × " + l.qty).join("<br>")}</p>
 ${breakdown(o)}${quoteDesk(o)}${payments(o)}${o.manual_shipment?.status === "Out for delivery" && o.status === "Dispatched" ? `<button class="cta" data-handover="${o.id}">View delivery code</button>` : ""}
 ${!o.quote_window?.units && o.price && o.status !== "Cancelled" ? `<strong>Estimate including delivery ₹${o.price.toLocaleString("en-IN")}</strong>` : ""}
 ${o.manual_workflow && !o.manual_shipment && o.status !== "Cancelled" ? `<p><strong>Delivery estimate</strong> · ${esc(o.quote_window ? deliveryDates(o.quote_window) : "Pending seller and PIN code review")}</p>` : ""}
 <details><summary>Delivery details</summary><p>${[c.name, c.phone, c.street, c.city, c.pin].map(esc).join(" · ")}</p></details>
 ${o.mock_shipment || o.manual_shipment ? shipmentCard(o) : o.tracking ? `<p>Tracking &amp; delivery updates · ${esc(o.tracking)}</p>` : ""}
 ${pending ? '<p class="order-flag">Cancellation requested. Waiting for the seller to review.</p>' : o.cancellation === "Declined" ? "<p>The seller declined your cancellation request.</p>" : ""}
 <div class="order-links"><button class="line" data-support="${o.id}">Get help</button>${o.status === "Priced" && o.manual_workflow && !pending ? `<button class="line" data-respond="Revise" data-order-key="${o.id}" data-version="${o.revision}">${expired ? "Request new quote" : "Request changes"}</button><button class="line" data-respond="Decline" data-order-key="${o.id}" data-version="${o.revision}">Decline quote</button>` : ""}${!expired && o.manual_workflow && o.status === "Priced" && o.quote_window && !pending ? `<button class="cta" data-accept="${o.id}">Accept quote</button>` : ""}${invoiceLink(o)}<button class="line" data-reorder="${i}">Add these items again</button>${eligible ? `<button class="order-cancel" data-cancel="${o.id}">Request cancellation</button>` : ""}</div></article>`;
  }
  let historyBusy = false;
  async function history(automatic = false) {
    const root = $("#history");
    if (!root || !user || (automatic && historyBusy)) return;
    const version = ++queryVersion;
    historyBusy = true;
    try {
      const data = await api(
        "orders?limit=8&offset=" + offset + "&q=" + encodeURIComponent(search),
      );
      if (!root.isConnected || version !== queryVersion) return;
      offset = data.offset;
      validPage(data.total, 8);
      const signature = JSON.stringify([
        offset,
        search,
        indiaDay(),
        data.total,
        data,
      ]);
      const indicator = $("#guestSync");
      if (indicator) indicator.textContent = "Auto-updating";
      if (root.orderSnapshot === signature) return;
      root.orderSnapshot = signature;
      orders = data;
      const open = openedRecords(root);
      if (
        sessionStorage.newOrder &&
        data.some((o) => o.id === sessionStorage.newOrder)
      ) {
        open.add(sessionStorage.newOrder);
        toast(
          "Request MM-" +
            sessionStorage.newOrder.slice(0, 8).toUpperCase() +
            " saved",
        );
        delete sessionStorage.newOrder;
      }
      const controls = pager(offset, data.total, 8);
      root.innerHTML =
        (data.length || offset
          ? controls +
            data.map((o, i) => foldRecord(o, record(o, i), open)).join("") +
            controls
          : "") ||
        (search
          ? "<p>No matching orders. Try another search or select All orders.</p>"
          : "<p>No order requests yet.</p>" + cta("products", "Browse spices"));
      restoreRecordFocus(root, open);
      if (!automatic) jumpToList(root);
    } catch (e) {
      if (root.isConnected) {
        if (!root.orderSnapshot) root.textContent = e.message;
        const indicator = $("#guestSync");
        if (indicator) indicator.textContent = "Reconnecting…";
      }
    } finally {
      if (version === queryVersion) historyBusy = false;
    }
  }

  async function authenticated(path, body) {
    const data = await api(path, body);
    const savedBefore = state.saved;
    forget();
    state.saved = savedBefore;
    user = data.user;
    await syncPrefs();
    updates?.postMessage("signed-in");
    render();
  }
  async function googleButton() {
    const root = $("#googleButton");
    if (!root) return;
    if (!googleReady)
      googleReady = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.onload = () => {
          try {
            google.accounts.id.initialize({
              client_id: session.clientId,
              nonce: session.nonce,
              callback: ({ credential }) =>
                authenticated("google", { credential }).catch((e) =>
                  safeError(null, e.message),
                ),
            });
            resolve();
          } catch (e) {
            reject(e);
          }
        };
        script.onerror = reject;
        document.head.append(script);
      });
    try {
      await googleReady;
      if (root.isConnected)
        google.accounts.id.renderButton(root, {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "continue_with",
          width: Math.min(330, root.clientWidth),
        });
    } catch {
      root.textContent = "Google sign-in could not load. Try email instead.";
    }
  }
  document.addEventListener(
    "submit",
    async (e) => {
      const f = e.target;
      if (!["start", "verify", "place", "delivery"].includes(f.id)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const d = Object.fromEntries(new FormData(f)),
        button = f.querySelector("button[type=submit],button.cta");
      if (button.disabled) return;
      button.disabled = true;
      safeError(f, "");
      try {
        if (f.id === "start") {
          await api("email/start", d);
          pendingEmail = d.email;
          render();
          $("#verify input")?.focus();
        } else if (f.id === "verify")
          await authenticated("email/verify", { ...d, email: pendingEmail });
        else if (f.id === "delivery") {
          user.profile = await api("profile", d);
          render();
          toast("Delivery details saved");
        } else {
          if (
            products.some(
              (p) => state.cart[p.id] && available(p) === "Unavailable",
            )
          )
            throw Error("Remove unavailable items first.");
          const payload = {
            ...d,
            email: user.email,
            items: products
              .filter((p) => state.cart[p.id])
              .map((p) => ({ id: p.id, qty: state.cart[p.id] })),
          };
          const pending = await pendingCheckout(payload);
          const result = await api("orders", {
            ...payload,
            requestId: pending.id,
          });
          pending.complete();
          user.profile = d;
          state.cart = {};
          persist();
          sessionStorage.newOrder = result.id;
          location.assign("/account");
        }
      } catch (error) {
        safeError(f, error.message);
      } finally {
        button.disabled = false;
      }
    },
    true,
  );
  document.addEventListener("click", async (e) => {
    const b = e.target.closest(
      "[data-auth],[data-reorder],[data-cancel],[data-accept]",
    );
    if (!b) return;
    try {
      if (b.dataset.accept) {
        const o = orders.find((order) => order.id === b.dataset.accept);
        if (
          !o ||
          !(await reviewAction(
            "Confirm this order and pay cash at delivery. Total including delivery ₹" +
              o.price.toLocaleString("en-IN") +
              "?",
          ))
        )
          return;
        b.disabled = true;
        try {
          await api("orders/accept", { id: o.id, revision: o.revision });
          await history();
          toast("Quote accepted");
        } finally {
          b.disabled = false;
        }
      } else if (b.dataset.cancel) {
        const o = orders.find((x) => x.id === b.dataset.cancel);
        if (
          !o ||
          !(await reviewAction(
            "Request cancellation of MM-" +
              o.id.slice(0, 8).toUpperCase() +
              "? The seller will review your request.",
          ))
        )
          return;
        b.disabled = true;
        try {
          await api("orders/cancel", { id: o.id, revision: o.revision });
          await history();
          toast("Cancellation requested");
        } finally {
          b.disabled = false;
        }
      } else if (b.dataset.auth === "logout") {
        await api("logout", {});
        forget();
        updates?.postMessage("signed-out");
        window.google?.accounts.id.disableAutoSelect();
        location.reload();
      } else if (b.dataset.auth === "change") {
        pendingEmail = "";
        render();
      } else if (b.dataset.auth === "refresh") await history();
      else {
        for (const l of orders[Number(b.dataset.reorder)].lines)
          if (product(l.id))
            state.cart[l.id] = Math.min(999, (state.cart[l.id] || 0) + l.qty);
        persist();
        bag();
      }
    } catch (error) {
      safeError(null, error.message);
    }
  });
  installEnquiryForm(api);
  return {
    async init() {
      try {
        session = await api("session");
        user = session.user;
        await syncPrefs();
      } catch {
        session = {};
      }
    },
    mount() {
      if (session.enabled) {
        installSellerViews(api);
        workspace(api);
        publicExtras(api);
        mountAlerts(api);
      }
      if ($("#ask") && sessionStorage.helpOrder && user) {
        const f = $("#ask").elements;
        f.category.value = "Delivery";
        f.message.value =
          "Help with order MM-" +
          sessionStorage.helpOrder.slice(0, 8).toUpperCase() +
          " — ";
        f.email.value = user.email;
        f.name.value = user.profile.name || "";
        f.city.value = user.profile.city || "";
        delete sessionStorage.helpOrder;
        $("#ask").scrollIntoView();
      }
      setupEnquiryGuide();
      if ($("#buyerTools")) {
        offset = pageStart(8);
        search = param("q");
      }
      if ($("#buyerTools"))
        customerTools(api, user, prefs, (q) => {
          search = q.trim();
          remember({ q: search, page: null });
          $("#buyerTools [name=findOrder]").value = search;
          offset = 0;
          history();
        });
      if ($("#partnerDeliveries"))
        mountPartnerDeliveries($("#partnerDeliveries"), api);
      devices(api);
      dashboardShell(user);
      if ($("#deliveryTeam")) mountDeliveryTeam($("#deliveryTeam"), api);
      restoreSeller();
      if ($("#sellerPanel") && adminView() === "orders")
        mountSeller($("#sellerPanel"), session.enabled ? api : null, statuses);
      if ($("#history") && !$("#history").hidden) {
        history();
        watchOrders($("#history"), () => history(true), api, "customer");
      }
      if ($("#googleButton")) googleButton();
    },
  };
}
