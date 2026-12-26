const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const indiaDay = () =>
  new Date(Date.now() + 19800000).toISOString().slice(0, 10);

const moneyIN = (x) => "₹" + Number(x).toLocaleString("en-IN");

const formatDateIN = (value, withTime = false) =>
  new Date(value)[withTime ? "toLocaleString" : "toLocaleDateString"](
    "en-IN",
    withTime ? { dateStyle: "medium", timeStyle: "short" } : undefined,
  );

const orderRef = (id) => "MM-" + String(id).slice(0, 8).toUpperCase();
const enquiryRef = (id) => "EN-" + String(id).slice(0, 8).toUpperCase();

const sectionHeading = (tag, title, level = 2) =>
  `<small>${tag}</small><h${level}>${title}</h${level}>`;

const inputBox = (label, name, value = "", extra = "") =>
  `<label>${esc(label)}<input name="${name}" value="${esc(value)}" ${extra}></label>`;

const textAreaBox = (label, name, value = "", extra = "") =>
  `<label>${esc(label)}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;

const choices = (name, values, value, label = "") => {
  const opts = values
    .map((entry) => {
      const [v, text] = Array.isArray(entry) ? entry : [entry, entry];
      return `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(text)}</option>`;
    })
    .join("");
  const select = `<select${label ? "" : ` aria-label="${esc(name)}"`} name="${esc(name)}">${opts}</select>`;
  return label ? `<label>${esc(label)}${select}</label>` : select;
};

const statusBanner = (text = "", role = "status", cls = "") =>
  `<p role="${role}"${cls ? ` class="${cls}"` : ""}>${esc(text)}</p>`;

const emptyState = (message, actionHtml = "") =>
  `<div class="empty"><span class="circle c0"></span><p>${message}</p>${actionHtml}</div>`;

const statGrid = (items, cls = "ops-stats") =>
  `<div class="${cls}">${items
    .map(([label, n]) => `<div><b>${esc(n)}</b>${esc(label)}</div>`)
    .join("")}</div>`;

const pinCheck =
  '<div class="ops-box"><label>Delivery PIN code<input id="areaPin" inputmode="numeric" maxlength="6"></label><button type="button" class="line" id="checkArea">Check coverage</button><p id="pinResult" role="status"></p></div>';

const apiClientConfig = { onAuthLost: null };

async function apiFetch(path, body) {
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
    if (apiClientConfig.onAuthLost) {
      apiClientConfig.onAuthLost(response.status, path, body);
    }
    throw Error(data.message || "Connection failed. Please try again.");
  }
  if (response.headers.has("X-Total-Count")) {
    data.total = Number(response.headers.get("X-Total-Count"));
    data.offset = Number(response.headers.get("X-Page-Offset"));
  }
  return data;
}

function wirePinChecker(api = apiFetch) {
  if (typeof document === "undefined") return;
  const pin = document.querySelector("#checkArea");
  if (!pin || pin.dataset.wired) return;
  pin.dataset.wired = "1";
  pin.onclick = async () => {
    const out = document.querySelector("#pinResult");
    const input = document.querySelector("#areaPin");
    try {
      const x = await api("coverage?pin=" + encodeURIComponent(input.value));
      out.textContent = x.covered
        ? "We serve this PIN. Timing is confirmed with your quote."
        : "Request a quote for a manual delivery check.";
    } catch (e) {
      out.textContent = e.message;
    }
  };
}

function assetVer() {
  if (typeof document === "undefined") return "";
  return document.querySelector('meta[name="mm-v"]')?.content || "";
}

function assetUrl(path) {
  const v = assetVer();
  return v ? `${path}${path.includes("?") ? "&" : "?"}v=${encodeURIComponent(v)}` : path;
}

const BUNDLES = {
  enquiry: {
    css: [],
    js: ["enquiries.js"],
  },
  workspace: {
    css: ["accounts.css", "dashboard.css", "operations.css", "seller.css"],
    js: [
      "dashboard.js",
      "cod.js",
      "operations.js",
      "seller.js",
      "enquiries.js",
      "accounts.js",
    ],
  },
  reports: {
    css: ["reports.css"],
    js: ["reports.js"],
  },
};

const _loadedStyles = new Map();
const _loadedScripts = new Map();
const _loadedBundles = new Map();

function loadStyle(href) {
  if (_loadedStyles.has(href)) return _loadedStyles.get(href);
  const existing = [...document.querySelectorAll('link[rel="stylesheet"]')].find(
    (el) => (el.getAttribute("href") || "").split("?")[0] === href,
  );
  if (existing) {
    const done = Promise.resolve();
    _loadedStyles.set(href, done);
    return done;
  }
  const p = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = assetUrl(href);
    link.onload = () => resolve();
    link.onerror = () => {
      _loadedStyles.delete(href);
      reject(new Error("Failed to load " + href));
    };
    document.head.append(link);
  });
  _loadedStyles.set(href, p);
  return p;
}

function loadScript(src) {
  if (_loadedScripts.has(src)) return _loadedScripts.get(src);
  const existing = [...document.querySelectorAll("script[src]")].find(
    (el) => (el.getAttribute("src") || "").split("?")[0] === src,
  );
  if (existing) {
    const done = Promise.resolve();
    _loadedScripts.set(src, done);
    return done;
  }
  const p = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = assetUrl(src);
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => {
      _loadedScripts.delete(src);
      reject(new Error("Failed to load " + src));
    };
    document.body.append(script);
  });
  _loadedScripts.set(src, p);
  return p;
}

function ensureBundle(name) {
  if (_loadedBundles.has(name)) return _loadedBundles.get(name);
  const def = BUNDLES[name];
  if (!def) return Promise.resolve();
  const p = (async () => {
    const cssWork = Promise.all(def.css.map(loadStyle));
    for (const src of def.js) {
      await loadScript(src);
    }
    await cssWork;
  })().catch((err) => {
    _loadedBundles.delete(name);
    throw err;
  });
  _loadedBundles.set(name, p);
  return p;
}
