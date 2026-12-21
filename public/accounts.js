// Customer data only lives in this tab's memory and the signed-in API.
function installAccounts() {
  let session = {},
    user = null,
    orders = [],
    queryVersion = 0,
    pendingEmail = "",
    googleReady,
    requestKey = "",
    previous = "";
  const updates =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel("mm-session")
      : null;
  if (updates)
    updates.onmessage = () => {
      forget();
      location.reload();
    };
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
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (
        response.status === 401 &&
        (["orders", "profile"].includes(path) || path.startsWith("seller/"))
      ) {
        forget();
        render();
      }
      throw Error(data.message || "Connection failed. Please try again.");
    }
    return data;
  }
  function forget() {
    user = null;
    orders = [];
    pendingEmail = "";
    previous = "";
    requestKey = "";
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
        ? `<div class="split checkout"><div>${lines()}<p>Prices and delivery are confirmed separately. No payment is taken here.</p><a href="#products" class="line">Continue shopping</a></div>${user ? `<form id="place" class="identity"><h3>Delivery details</h3>${logout()}${fields()}<p>We’ll save these details with your request and use them to fill in your next order.</p><button class="cta">Request a quote →</button>${err}</form>` : loginBox(true)}</div>`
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
          `${logout()}<div id="accountError" role="alert"></div><details><summary>Delivery profile</summary><form id="delivery">${fields()}<button class="cta">Save details</button>${err}</form></details><div class="row historyTitle"><h3>Order history</h3><span class="sync-state" id="guestSync">Checking…</span><button class="line" data-auth="refresh">Refresh</button></div><div id="history" aria-live="polite">Loading your orders…</div>${user.seller ? cta("admin", "Manage orders") : ""}`,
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
  const demoAdmin = pages.admin;
  pages.admin = () =>
    session.enabled && !user?.seller
      ? page(
          "Seller access",
          "Restricted dashboard",
          "<p>Sign in with the store owner’s Google account to manage orders.</p>" +
            cta("account", "Go to account"),
        )
      : (session.enabled
          ? '<div id="sellerViews" class="wrap" role="group" aria-label="Seller dashboard views"><button class="line" data-seller-view="orders" aria-pressed="true">Orders</button><button class="line" data-seller-view="enquiries" aria-pressed="false">Enquiries</button></div>'
          : "") +
        '<section id="sellerPanel" class="wrap">Loading orders...</section>' +
        (session.enabled
          ? '<section id="sellerEnquiries" class="wrap" hidden><div class="row"><h1>Enquiries</h1><button class="line" data-enquiry-refresh>Refresh enquiries</button></div><p role="status"></p><div class="enquiry-list"></div><nav aria-label="Enquiry pages"><button class="line" data-previous>Previous</button><button class="line" data-next>Next</button></nav></section>'
          : "") +
        (!session.enabled
          ? '<details class="wrap"><summary>Local catalogue tools</summary>' +
            demoAdmin() +
            "</details>"
          : "");
  pages.privacy = () =>
    page(
      "Account information",
      "Privacy",
      '<p>We save your verified email, delivery profile and quote requests in our store database. When you send an enquiry, we save the details you provide so the team can respond. Use the account page to update delivery details for future orders. Sign out on shared devices.</p><p>Your bag, wishlist and cookbook use this browser’s local storage. Clearing them does not delete orders.</p><button class="line" data-do="clear">Clear local data</button>',
    );
  function record(o, i) {
    const c = o.contact;
    const steps = statuses.slice(0, 6),
      position = steps.indexOf(o.status);
    const pending = o.cancellation === "Requested";
    const eligible = position >= 0 && position < 4 && !o.cancellation;
    return `<article class="record order-sheet"><div class="row"><strong>MM-${o.id.slice(0, 8).toUpperCase()}</strong><span>${new Date(o.created).toLocaleDateString("en-IN")} · ${esc(o.status)}</span></div>
 ${position < 0 ? "" : `<ol class="order-steps" aria-label="Order progress">${steps.map((v, j) => `<li class="${j <= position ? "done" : ""}" ${j === position ? 'aria-current="step"' : ""}>${v}</li>`).join("")}</ol>`}
 <p>${o.lines.map((l) => esc(l.name) + " · " + esc(l.size) + " × " + l.qty).join("<br>")}</p>
 ${o.price && o.status !== "Cancelled" ? `<strong>Estimate including delivery ₹${o.price.toLocaleString("en-IN")}</strong>` : ""}
 <details><summary>Delivery details</summary><p>${[c.name, c.phone, c.street, c.city, c.pin].map(esc).join(" · ")}</p></details>
 ${o.tracking ? `<p>Tracking &amp; delivery updates · ${esc(o.tracking)}</p>` : ""}
 ${pending ? '<p class="order-flag">Cancellation requested. Waiting for the seller to review.</p>' : o.cancellation === "Declined" ? "<p>The seller declined your cancellation request.</p>" : ""}
 <div class="order-links">${invoiceLink(o)}<button class="line" data-reorder="${i}">Add these items again</button>${eligible ? `<button class="order-cancel" data-cancel="${o.id}">Request cancellation</button>` : ""}</div></article>`;
  }
  let historyBusy = false;
  async function history(automatic = false) {
    const root = $("#history");
    if (!root || !user || (automatic && historyBusy)) return;
    const version = ++queryVersion;
    historyBusy = true;
    try {
      const data = await api("orders");
      if (!root.isConnected || version !== queryVersion) return;
      const signature = JSON.stringify(data);
      const indicator = $("#guestSync");
      if (indicator) indicator.textContent = "Auto-updating";
      if (root.orderSnapshot === signature) return;
      root.orderSnapshot = signature;
      orders = data;
      root.innerHTML =
        data.map(record).join("") ||
        "<p>No order requests yet.</p>" + cta("products", "Browse spices");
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
    forget();
    user = data.user;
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
          const fingerprint = JSON.stringify(payload);
          if (fingerprint !== previous) {
            previous = fingerprint;
            requestKey = crypto.randomUUID();
          }
          const result = await api("orders", {
            ...payload,
            requestId: requestKey,
          });
          previous = "";
          user.profile = d;
          state.cart = {};
          persist();
          location.hash = "account";
          toast("Request MM-" + result.id.slice(0, 8).toUpperCase() + " saved");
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
    const b = e.target.closest("[data-auth],[data-reorder],[data-cancel]");
    if (!b) return;
    try {
      if (b.dataset.cancel) {
        const o = orders.find((x) => x.id === b.dataset.cancel);
        if (
          !o ||
          !confirm(
            "Request cancellation of MM-" +
              o.id.slice(0, 8).toUpperCase() +
              "? The seller will review your request.",
          )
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
      } catch {
        session = {};
      }
    },
    mount() {
      if (session.enabled) installSellerViews(api);
      if ($("#sellerPanel"))
        mountSeller($("#sellerPanel"), session.enabled ? api : null, statuses);
      if ($("#history")) {
        history();
        watchOrders($("#history"), () => history(true));
      }
      if ($("#googleButton")) googleButton();
    },
  };
}
