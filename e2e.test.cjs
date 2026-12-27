const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const { randomUUID } = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { build } = require("./server.cjs");
const { todayInIndia } = require("./validation.cjs");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error("No Chrome/Chromium binary found for E2E tests.");
  }
  return found;
}

async function launchChromeCdp() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mm-e2e-"));
  const proc = spawn(
    findChrome(),
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--metrics-recording-only",
      "--mute-audio",
      "--password-store=basic",
      "--use-mock-keychain",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      "--user-data-dir=" + userDataDir,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const activePortFile = path.join(userDataDir, "DevToolsActivePort");
  const cleanupProfile = () => {
    try {
      fs.rmSync(userDataDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch {}
  };

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    let settled = false;
    const settle = (fn, val, cleanup = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      if (cleanup) {
        if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {}
        }
        cleanupProfile();
      }
      fn(val);
    };
    const timer = setTimeout(() => {
      settle(
        reject,
        new Error("Timed out waiting for Chrome DevTools:\n" + stderr),
        true,
      );
    }, 45000);
    const poll = setInterval(() => {
      try {
        if (!fs.existsSync(activePortFile)) return;
        const lines = fs
          .readFileSync(activePortFile, "utf8")
          .trim()
          .split(/\r?\n/);
        if (
          lines.length >= 2 &&
          /^\d+$/.test(lines[0]) &&
          lines[1].startsWith("/")
        ) {
          settle(resolve, "ws://127.0.0.1:" + lines[0] + lines[1]);
        }
      } catch {}
    }, 100);
    poll.unref?.();
    proc.on("error", (err) => settle(reject, err, true));
    proc.on("exit", (code) => {
      settle(
        reject,
        new Error("Chrome exited early (" + code + "):\n" + stderr),
        true,
      );
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) settle(resolve, match[1]);
    });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("CDP WebSocket error")), {
      once: true,
    });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();

  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message || "CDP error"));
      else entry.resolve(msg.result);
    } else {
      for (const fn of listeners) fn(msg);
    }
  });

  ws.addEventListener("close", () => {
    for (const entry of pending.values()) {
      entry.reject(new Error("CDP WebSocket closed"));
    }
    pending.clear();
  });

  function send(method, params = {}, sessionId) {
    const id = nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify(payload));
    });
  }

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function close() {
    try {
      await Promise.race([send("Browser.close"), delay(1000)]);
    } catch {}
    try {
      ws.close();
    } catch {}
    if (proc.exitCode === null) {
      proc.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          proc.kill("SIGKILL");
          resolve();
        }, 3000);
        proc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    try {
      fs.rmSync(userDataDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch {}
  }

  return { send, on, close };
}

function addDays(isoDate, days) {
  return new Date(Date.parse(isoDate) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("Phase 8A browser E2E: storefront, OTP checkout, quote, manual COD handover, 2FA settlement, reports and enquiries", async (t) => {
  const apiPort = await freePort();
  const webPort = await freePort();
  const apiUrl = "http://127.0.0.1:" + apiPort;
  const origin = "http://127.0.0.1:" + webPort;
  const db = new PGlite();
  let app;
  let webProc;
  let cdp;
  t.after(async () => {
    try {
      if (cdp) await cdp.close();
    } finally {
      try {
        if (webProc && webProc.exitCode === null) {
          webProc.kill("SIGTERM");
          await new Promise((resolve) => {
            const timer = setTimeout(() => {
              try { webProc.kill("SIGKILL"); } catch {}
              resolve();
            }, 3000);
            webProc.once("exit", () => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      } finally {
        try {
          if (app) await app.close();
        } finally {
          await db.close();
        }
      }
    }
  });
  const mail = new Map();
  let claims;
  const env = {
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: "e2e-client",
    SELLER_GOOGLE_SUB: "seller-sub",
    AUTH_SECRET: randomUUID(),
    EMAIL_FROM: "e2e@example.test",
    RESEND_API_KEY: "stub",
    SERVE_LEGACY_PUBLIC: "false",
    TRUST_PROXY_HOPS: "1",
  };
  const google = {
    verifyIdToken: async ({ audience, idToken }) => {
      assert.equal(audience, "e2e-client");
      assert.equal(idToken, "valid");
      return { getPayload: () => claims };
    },
  };
  app = await build({
    db,
    env,
    google,
    deliver: async (_, email, code) => mail.set(email, code),
    notify: async () => {},
  });
  await app.listen(apiPort, "127.0.0.1");

  let webStderr = "";
  webProc = spawn(
    process.execPath,
    [
      path.join(__dirname, "node_modules/next/dist/bin/next"),
      "start",
      "-p",
      String(webPort),
      "-H",
      "127.0.0.1",
    ],
    {
      cwd: path.join(__dirname, "apps/web"),
      env: { ...process.env, API_INTERNAL_URL: apiUrl },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  webProc.stderr.on("data", (c) => {
    webStderr += c;
  });

  const readyDeadline = Date.now() + 30000;
  let webReady = false;
  while (Date.now() < readyDeadline) {
    if (webProc.exitCode !== null) {
      throw new Error("Next.js server exited early:\n" + webStderr);
    }
    try {
      const r = await fetch(origin + "/health");
      if (r.ok) {
        webReady = true;
        break;
      }
    } catch {}
    await delay(150);
  }
  if (!webReady) {
    throw new Error("Timed out waiting for Next.js server:\n" + webStderr);
  }

  cdp = await launchChromeCdp();

  const errors = [];
  const badResponses = [];
  const gsiStubBody = Buffer.from(
    "window.google={accounts:{id:{initialize(){},renderButton(){},disableAutoSelect(){}}}};",
  ).toString("base64");

  async function newRolePage() {
    const { browserContextId } = await cdp.send("Target.createBrowserContext");
    const { targetId } = await cdp.send("Target.createTarget", {
      url: "about:blank",
      browserContextId,
    });
    const { sessionId } = await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });

    const loadWaiters = [];
    const responseWaiters = [];

    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === "Runtime.exceptionThrown") {
        const detail = msg.params.exceptionDetails;
        errors.push(
          detail?.exception?.description || detail?.text || "Runtime exception",
        );
      } else if (msg.method === "Network.responseReceived") {
        const { url, status } = msg.params.response;
        if (url.startsWith(origin) && status >= 400) {
          badResponses.push(status + " " + url);
        }
        for (let i = responseWaiters.length - 1; i >= 0; i--) {
          const w = responseWaiters[i];
          if (w.match(msg.params.response)) {
            clearTimeout(w.timer);
            responseWaiters.splice(i, 1);
            w.resolve(msg.params.response);
          }
        }
      } else if (msg.method === "Page.loadEventFired") {
        while (loadWaiters.length) {
          const w = loadWaiters.shift();
          clearTimeout(w.timer);
          w.resolve();
        }
      } else if (msg.method === "Fetch.requestPaused") {
        cdp
          .send(
            "Fetch.fulfillRequest",
            {
              requestId: msg.params.requestId,
              responseCode: 200,
              responseHeaders: [
                { name: "Content-Type", value: "application/javascript" },
              ],
              body: gsiStubBody,
            },
            sessionId,
          )
          .catch(() => {});
      }
    });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    await cdp.send(
      "Fetch.enable",
      { patterns: [{ urlPattern: "https://accounts.google.com/*" }] },
      sessionId,
    );

    async function evaluate(expression) {
      const res = await cdp.send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (res.exceptionDetails) {
        throw new Error(
          res.exceptionDetails.exception?.description ||
            res.exceptionDetails.text ||
            "Evaluation failed",
        );
      }
      return res.result?.value;
    }

    async function waitFor(condExpr, timeout = 15000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await evaluate("Boolean(" + condExpr + ")")) return;
        await delay(50);
      }
      throw new Error("Timed out waiting for: " + condExpr);
    }

    function waitForResponse(match, timeout = 15000) {
      return new Promise((resolve, reject) => {
        const entry = {
          match,
          resolve,
          timer: setTimeout(() => {
            const idx = responseWaiters.indexOf(entry);
            if (idx >= 0) responseWaiters.splice(idx, 1);
            reject(new Error("Timed out waiting for matching response"));
          }, timeout),
        };
        responseWaiters.push(entry);
      });
    }

    async function goto(url, timeout = 15000) {
      const loaded = new Promise((resolve, reject) => {
        const entry = {
          resolve,
          timer: setTimeout(
            () => reject(new Error("Timed out loading " + url)),
            timeout,
          ),
        };
        loadWaiters.push(entry);
      });
      await cdp.send("Page.navigate", { url }, sessionId);
      await loaded;
    }

    const isHydratedExpr = (q) =>
      `(() => { const el = document.querySelector(${q}); return Boolean(el && Object.keys(el).some(k => k.startsWith("__reactProps$") || k.startsWith("__reactFiber$"))); })()`;

    async function fill(selector, value) {
      const q = JSON.stringify(selector);
      const v = JSON.stringify(String(value));
      await waitFor(isHydratedExpr(q));
      await evaluate(`(() => {
        const el = document.querySelector(${q});
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(el, ${v});
        else el.value = ${v};
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
    }

    async function selectOption(selector, value) {
      const q = JSON.stringify(selector);
      const v = JSON.stringify(String(value));
      await waitFor(isHydratedExpr(q));
      await evaluate(`(() => {
        const el = document.querySelector(${q});
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        if (setter) setter.call(el, ${v});
        else el.value = ${v};
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
    }

    async function check(selector) {
      const q = JSON.stringify(selector);
      await waitFor(isHydratedExpr(q));
      await evaluate(`(() => {
        const el = document.querySelector(${q});
        if (!el.checked) el.click();
      })()`);
    }

    async function click(selector) {
      const q = JSON.stringify(selector);
      await waitFor(
        `(() => { const el = document.querySelector(${q}); return Boolean(el && !el.disabled && Object.keys(el).some(k => k.startsWith("__reactProps$") || k.startsWith("__reactFiber$"))); })()`,
      );
      await evaluate(`(() => {
        const el = document.querySelector(${q});
        el.scrollIntoView({ block: "center" });
        el.click();
      })()`);
    }

    async function clickText(selector, substring) {
      const q = JSON.stringify(selector);
      const s = JSON.stringify(substring);
      await waitFor(
        `[...document.querySelectorAll(${q})].some(el => !el.disabled && el.textContent.includes(${s}))`,
      );
      await evaluate(`(() => {
        const el = [...document.querySelectorAll(${q})].find(el => !el.disabled && el.textContent.includes(${s}));
        el.scrollIntoView({ block: "center" });
        el.click();
      })()`);
    }

    async function text(selector = "body") {
      const q = JSON.stringify(selector);
      return (await evaluate(`document.querySelector(${q})?.innerText || ""`)) || "";
    }

    async function setViewport(width, height, mobile = false) {
      await cdp.send(
        "Emulation.setDeviceMetricsOverride",
        { width, height, deviceScaleFactor: 1, mobile },
        sessionId,
      );
    }

    return {
      eval: evaluate,
      waitFor,
      waitForResponse,
      goto,
      fill,
      selectOption,
      check,
      click,
      clickText,
      text,
      setViewport,
    };
  }

  async function signInGoogle(page, email, sub) {
    await page.goto(origin + "/account");
    await page.waitFor(
      `performance.getEntriesByType("resource").some(r => r.name.endsWith("/api/session") && r.responseEnd > 0)`,
    );
    const session = await page.eval(
      `fetch("/api/session", { credentials: "same-origin" }).then(r => r.json())`,
    );
    claims = { email, email_verified: true, sub, nonce: session.nonce };
    const status = await page.eval(
      `fetch("/api/google", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: "valid" })
      }).then(r => r.status)`,
    );
    assert.equal(status, 200);
  }

  const buyer = await newRolePage();
  const seller = await newRolePage();
  const partner = await newRolePage();

  const today = todayInIndia();
  const tomorrow = addDays(today, 1);
  let orderId;

  const dashboardLinks = (page) => page.eval(
    `Array.from(document.querySelectorAll('a[href="/admin"],a[href="/delivery-team"],a[href="/deliveries"]'), a => a.pathname)`,
  );

  await t.test("public footer and signed-out routes hide dashboard navigation", async () => {
    for (const path of ["/admin", "/delivery-team", "/deliveries"]) {
      await buyer.goto(origin + path);
      await buyer.waitFor('document.querySelector("main h1")?.textContent.includes("Sign in to continue")');
      assert.deepEqual(await dashboardLinks(buyer), []);
      assert.doesNotMatch(await buyer.text(), /seller console|partner console|partner deliveries/i);
    }
  });

  await t.test("seller opens overview without PIN settings and approves delivery partner", async () => {
    await signInGoogle(seller, "seller@gmail.com", "seller-sub");
    await signInGoogle(partner, "partner@gmail.com", "partner-sub");

    await seller.goto(origin + "/account");
    await seller.waitFor(`document.querySelector('main a[href="/admin"]')`);
    assert.deepEqual(await dashboardLinks(seller), ["/admin", "/delivery-team"]);
    await partner.goto(origin + "/deliveries");
    await partner.waitFor('document.querySelector("main h1")?.textContent.includes("Page unavailable")');
    assert.deepEqual(await dashboardLinks(partner), []);

    await seller.goto(origin + "/admin?view=settings");
    await seller.waitFor('document.querySelector(".sales-heading")');
    assert.equal(await seller.eval('document.querySelectorAll("[data-pins], textarea[name=pins]").length'), 0);
    await seller.goto(origin + "/admin?view=overview");
    await seller.waitFor('document.querySelector(".ops-stats")');

    await seller.goto(origin + "/delivery-team");
    await seller.fill('#deliveryTeam input[name="email"]', "partner@gmail.com");
    await seller.fill('#deliveryTeam input[name="name"]', "Barak Dispatch");
    await seller.fill('#deliveryTeam input[name="businessPhone"]', "+919000000002");
    await seller.click("#deliveryTeam form button.cta");
    await seller.waitFor(
      `document.querySelector(".delivery-team-list")?.textContent.includes("Barak Dispatch")`,
    );
  });

  await t.test("approved partners only see their delivery dashboard", async () => {
    await partner.goto(origin + "/account");
    await partner.waitFor(`document.querySelector('main a[href="/deliveries"]')`);
    assert.deepEqual(await dashboardLinks(partner), ["/deliveries"]);
    for (const path of ["/admin", "/delivery-team"]) {
      await partner.goto(origin + path);
      await partner.waitFor('document.querySelector("main h1")?.textContent.includes("Page unavailable")');
    }
    await seller.goto(origin + "/deliveries");
    await seller.waitFor('document.querySelector("main h1")?.textContent.includes("Page unavailable")');
  });

  await t.test("buyer browses storefront, sees no delivery checker and adds to bag", async () => {
    await buyer.goto(origin + "/");
    await buyer.waitFor(`document.querySelectorAll(".featured .card").length > 0`);
    assert.match(await buyer.eval("document.title"), /Maharaja Masala/);
    const guestAssets = await buyer.eval(
      `performance.getEntriesByType("resource").map(r => new URL(r.name).pathname)`,
    );
    for (const apiPath of ["/api/seller/orders", "/api/seller/overview", "/api/seller/reports"]) {
      assert.ok(
        !guestAssets.includes(apiPath),
        `Guest homepage unexpectedly requested seller endpoint ${apiPath}`,
      );
    }

    assert.equal(await buyer.eval('document.querySelectorAll("#results img").length'), 0);
    await buyer.click('button[aria-label="Search spices"]');
    await buyer.fill("#query", "cumin");
    await buyer.waitFor('document.querySelector("#results .result")?.textContent.includes("Cumin")');
    await buyer.click('button[aria-label="Close search"]');
    await buyer.waitFor('!document.querySelector("dialog[open]")');

    const brokenImages = await buyer.eval(`(async () => {
      const imgs = [...document.querySelectorAll("img")];
      for (const img of imgs) {
        img.loading = "eager";
        if (!img.complete) {
          await new Promise((resolve) => {
            img.addEventListener("load", resolve, { once: true });
            img.addEventListener("error", resolve, { once: true });
            setTimeout(resolve, 4000);
          });
        }
      }
      return imgs
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src"));
    })()`);
    assert.deepEqual(brokenImages, []);
    await buyer.waitFor('document.querySelector(".hero video")?.src.includes("spices-film.mp4")');

    await buyer.goto(origin + "/products");
    await buyer.waitFor(`document.querySelectorAll("#listing .card").length === 10`);
    const productTitles = await buyer.eval(
      `[...document.querySelectorAll("#listing .card h2")].map(h => h.textContent.trim())`,
    );
    assert.ok(productTitles.includes("Maharaja Besan"));
    assert.ok(productTitles.includes("Fenugreek Seeds"));
    assert.ok(productTitles.includes("Fennel Seeds"));
    assert.ok(productTitles.includes("Mustard Seeds"));
    assert.ok(!productTitles.includes("Whole Spice Mix"));
    assert.equal(
      productTitles.filter((t) => t === "Dry Chilli Teja").length,
      1,
    );
    await buyer.click('#listing button[data-do="pack"][data-id="turmeric-10"]');
    await buyer.waitFor(
      `document.querySelector('#listing button[data-do="add"][data-id="turmeric-10"]')`,
    );
    await buyer.click('#listing button[data-do="pack"][data-id="teja"]');
    await buyer.waitFor(
      `document.querySelector('#listing button[data-do="add"][data-id="teja"]')`,
    );

    await buyer.goto(origin + "/bulk");
    await buyer.waitFor(`document.querySelectorAll("#catalogue .packRow").length === 14`);

    await buyer.goto(origin + "/products/guntur");
    assert.equal(
      await buyer.eval('document.querySelectorAll("#areaPin, #checkArea, #pinResult").length'),
      0,
    );

    await buyer.click('main .split button[data-do="add"][data-id="guntur"]');
    await buyer.click('header button[data-do="bag"]');
    await buyer.click('dialog[open] a[href="/cart"]');
    await buyer.waitFor(`location.pathname === "/cart"`);
  });

  await t.test("buyer completes passwordless OTP checkout and updates fresh-user preferences", async () => {
    await buyer.fill('#start input[name="email"]', "buyer@example.test");
    await buyer.click("#start button.cta");
    await buyer.waitFor(`document.querySelector('#verify input[name="code"]')`);
    const otp = mail.get("buyer@example.test");
    assert.match(otp, /^\d{6}$/);
    await buyer.fill('#verify input[name="code"]', otp);
    await buyer.click("#verify button.cta");

    await buyer.fill('#place input[name="name"]', "Riverbend Kitchen");
    await buyer.fill('#place input[name="phone"]', "9000000001");
    await buyer.fill('#place input[name="street"]', "Unit 6, Club Road");
    await buyer.fill('#place input[name="city"]', "Silchar");
    await buyer.fill('#place input[name="pin"]', "788001");
    await buyer.click("#place button.cta");

    await buyer.waitFor(
      `location.pathname === "/account" && document.querySelector("details.work-item[open]")`,
    );
    assert.deepEqual(await dashboardLinks(buyer), []);
    const orderText = await buyer.text("details.work-item[open]");
    assert.match(orderText, /Received/);
    assert.match(orderText, /Guntur Chilli Powder/);
    orderId = await buyer.eval(
      `document.querySelector("details.work-item[open]").getAttribute("data-record")`,
    );
    assert.ok(orderId);

    await buyer.goto(origin + "/account?tab=notifications");
    await Promise.all([
      buyer.waitForResponse(
        (r) => r.url.endsWith("/api/preferences") && r.status === 200,
      ),
      buyer.click("input[data-emails]"),
    ]);
    assert.equal(
      await buyer.eval(
        `fetch("/api/preferences", { credentials: "same-origin" }).then(r => r.json()).then(p => p.emailUpdates)`,
      ),
      false,
    );
    assert.equal((await buyer.text("#accountError")).trim(), "");

    await buyer.goto(origin + "/account?tab=addresses");
    await Promise.all([
      buyer.waitForResponse(
        (r) => r.url.endsWith("/api/preferences") && r.status === 200,
      ),
      buyer.click("button[data-store]"),
    ]);
    await buyer.waitFor(`document.body.textContent.includes("Address book · 1")`);
    assert.equal((await buyer.text("#accountError")).trim(), "");
  });

  await t.test("public distributor enquiry redirect and submission work", async () => {
    await buyer.goto(origin + "/become-a-distributor");
    assert.equal(
      await buyer.eval(`location.pathname + location.search`),
      "/contact?topic=distributor",
    );
    await buyer.waitFor(`document.querySelector('#ask select[name="category"]')`);
    assert.equal(
      await buyer.eval(
        `document.querySelector('#ask select[name="category"]')?.value`,
      ),
      "Distribution",
    );
    await buyer.fill('#ask input[name="name"]', "Meadow Foods");
    await buyer.fill('#ask input[name="city"]', "Karimganj");
    await buyer.fill('#ask input[name="email"]', "trade@meadow.example.test");
    await buyer.fill(
      '#ask textarea[name="message"]',
      "Interested in 500 mixed spice packs monthly.",
    );
    await buyer.click("#ask button.cta");
    await buyer.waitFor(
      `document.querySelector('#ask [role="status"]')?.textContent.includes("Enquiry received. Your reference is EN-")`,
    );
  });

  await t.test("seller prices quote, buyer accepts, seller assigns and partner completes COD handover", async () => {
    await seller.goto(origin + "/admin");
    await seller.click(`button.os-row[data-open="${orderId}"]`);
    await seller.waitFor(`document.querySelector("#os-edit")`);
    await seller.selectOption('#os-edit select[name="status"]', "Priced");
    await seller.fill('#os-edit input[name="unit"]', "1680");
    await seller.fill('#os-edit input[name="freight"]', "140");
    await seller.fill('#os-edit input[name="tax"]', "0");
    await seller.fill('#os-edit input[name="discount"]', "0");
    await seller.fill('#os-edit input[name="expiry"]', today);
    await seller.fill('#os-edit input[name="from"]', today);
    await seller.fill('#os-edit input[name="to"]', tomorrow);
    await seller.check('#os-edit input[name="stockChecked"]');
    await seller.click('#os-edit button[type="submit"]');
    await seller.waitFor(`document.querySelector(".os-status.os-Priced")`);
    assert.match(await seller.text("#sellerPanel"), /₹1,820/);

    await buyer.goto(origin + "/account");
    await buyer.click(`details.work-item[data-record="${orderId}"] > summary`);
    await buyer.click(`button[data-accept="${orderId}"]`);
    await buyer.click("dialog.review-action[open] button.cta");
    await buyer.waitFor(
      `document.querySelector('details.work-item[data-record="${orderId}"]')?.textContent.includes("Confirmed")`,
    );

    await seller.goto(origin + "/admin?order=" + orderId);
    await seller.waitFor(
      `[...document.querySelectorAll('select[name="partnerAccount"] option')].some(o => o.textContent.includes("Barak Dispatch"))`,
    );
    const partnerOptionValue = await seller.eval(
      `[...document.querySelectorAll('select[name="partnerAccount"] option')].find(o => o.textContent.includes("Barak Dispatch"))?.value`,
    );
    assert.ok(partnerOptionValue);
    await seller.selectOption('select[name="partnerAccount"]', partnerOptionValue);
    await seller.fill('input[name="reference"]', "BVD-E2E-1");
    await seller.click('button[data-shipment-action="assign"]');
    await seller.waitFor(
      `document.querySelector(".shipment-current")?.textContent.includes("Assigned")`,
    );

    await partner.goto(origin + "/deliveries");
    const jobSel = `details.work-item[data-record="${orderId}"]`;
    await partner.click(jobSel + " > summary");
    await partner.click(jobSel + ' button[data-shipment-action="accept"]');
    await partner.waitFor(
      `document.querySelector(${JSON.stringify(jobSel)})?.textContent.includes("Unit 6, Club Road")`,
    );
    assert.doesNotMatch(await partner.text(jobSel), /9000000001/);

    await partner.click(jobSel + ' button[data-shipment-action="dispatch"]');
    await partner.waitFor(
      `document.querySelector(${JSON.stringify(jobSel + " .shipment-current")})?.textContent.includes("Dispatched")`,
    );
    await partner.click(jobSel + ' button[data-shipment-action="out"]');
    await partner.waitFor(
      `document.querySelector(${JSON.stringify(jobSel + " .shipment-current")})?.textContent.includes("Out for delivery")`,
    );

    await buyer.goto(origin + "/account");
    await buyer.click(`details.work-item[data-record="${orderId}"] > summary`);
    await buyer.click(`button[data-handover="${orderId}"]`);
    await buyer.waitFor(
      `/^\\d{6}$/.test((document.querySelector("dialog[open] .handover-code")?.innerText || "").trim())`,
    );
    const handoverOtp = (await buyer.text("dialog[open] .handover-code")).trim();
    assert.match(handoverOtp, /^\d{6}$/);

    await partner.fill(jobSel + ' input[name="recipient"]', "Ananya Das");
    await partner.fill(jobSel + ' input[name="cash"]', "1820");
    await partner.fill(jobSel + ' input[name="otp"]', handoverOtp);
    await partner.click(jobSel + ' button[data-shipment-action="deliver"]');
    await partner.click("dialog.review-action[open] button.cta");
    await partner.waitFor(
      `document.querySelector(${JSON.stringify(jobSel + " .work-status")})?.textContent.includes("Delivered")`,
    );
  });

  await t.test("seller settles COD with 2FA code and verifies reports and enquiries", async () => {
    await seller.goto(origin + "/admin?order=" + orderId);
    await seller.clickText("details > summary", "Reconcile partner cash");
    await seller.click('button[data-flow="code"]');
    await seller.waitFor(
      `document.body.textContent.includes("Check your seller email for the approval code.")`,
    );
    const approvalCode = mail.get("seller@gmail.com");
    assert.match(approvalCode, /^\d{6}$/);

    await seller.fill('.ops-box input[name="reference"]', "Counter RC-100");
    await seller.fill('.ops-box input[name="approval"]', approvalCode);
    await seller.click('button[data-flow="cash"]');
    await seller.click("dialog.review-action[open] button.cta");
    await seller.waitFor(
      `[...document.querySelectorAll(".ops-box h3")].some(h => h.textContent.includes("Cash on delivery · Settled"))`,
    );

    await seller.goto(origin + "/admin?view=reports");
    await seller.waitFor(`document.querySelector(".report-kpis")`);
    const kpiText = await seller.text(".report-kpis");
    assert.match(kpiText, /₹1,820/);
    assert.match(kpiText, /₹0/);
    assert.match(await seller.text(".cash-meter"), /100% of COD settled/);
    assert.equal(
      await seller.eval(
        `document.querySelectorAll('#reportFiles a[href*="format=xlsx"]').length`,
      ),
      1,
    );
    assert.equal(
      await seller.eval(
        `document.querySelectorAll('#reportFiles a[href*="format=pdf"]').length`,
      ),
      1,
    );

    await seller.goto(origin + "/admin?view=enquiries");
    await seller.waitFor(`document.querySelector(".enquiry-card")`);
    const enquiryText = await seller.text(".enquiry-card");
    assert.match(enquiryText, /Meadow Foods/);
    assert.match(enquiryText, /Distributor partnership/i);
  });

  await t.test("mobile WCAG 2.2 headings, touch targets, input font sizes, and horizontal overflow", async () => {
    const routesToCheck = [
      [partner, "/deliveries", "main h1"],
      ...["/recipes", "/recipes/1", "/our-story", "/guide", "/quality", "/faq",
        "/shipping", "/terms", "/privacy", "/wishlist"].map(route => [buyer, route, "main h1"]),
      [buyer, "/", ".featured .card"],
      [buyer, "/products", ".card"],
      [buyer, "/products/besan-flours", ".card"],
      [buyer, "/bulk", "#catalogue"],
      [buyer, "/products/guntur", ".split h1"],
      [buyer, "/contact", "#ask"],
      [buyer, "/account", "main h1"],
      [seller, "/admin", "#sellerPanel .sales-heading select"],
      [seller, "/admin?view=overview", ".ops-panel:not([hidden]) .ops-stats"],
      [seller, "/admin?view=reports", ".report-kpis"],
      [seller, "/admin?view=catalog", ".ops-panel:not([hidden]) .ops-row button"],
      [seller, "/admin?view=enquiries", "#sellerEnquiries:not([hidden]) .enquiry-card"],
      [seller, "/delivery-team", "#deliveryTeam .delivery-team-list .shipment-card"],
    ];
    await buyer.setViewport(375, 812, true);
    await seller.setViewport(375, 812, true);
    for (const [page, route, readySel] of routesToCheck) {
      await page.goto(origin + route);
      await page.waitFor(`document.querySelector(${JSON.stringify(readySel)})`);
      if (route === "/") {
        await page.waitFor('document.querySelector(".hero video")?.src.includes("spices-mobile.mp4")');
        const posters = await page.eval(
          'performance.getEntriesByType("resource").map(r => new URL(r.name).pathname).filter(p => /motion-poster|mob-cover/.test(p))',
        );
        assert.equal(posters.length, 1);
        assert.match(posters[0], /^\/media\/mob-cover\.[a-f0-9]+\.avif$/);
      }
      const bannerIssues = await page.eval(`(async () => {
        const issues = [];
        for (const banner of document.querySelectorAll(".banner")) {
          const img = banner.querySelector(".banner-photo");
          const photo = img || new Image();
          if (img) img.loading = "eager";
          else photo.src = getComputedStyle(banner, "::before").backgroundImage.slice(5, -2);
          try { await photo.decode(); } catch { issues.push(photo.currentSrc || photo.src); }
          for (const link of banner.querySelectorAll("a")) {
            if (link.hash && !document.getElementById(link.hash.slice(1))) issues.push(link.hash);
            if (!link.hash && !(await fetch(link.href)).ok) issues.push(link.href);
          }
        }
        return issues;
      })()`);
      assert.deepEqual(bannerIssues, [], route + " missing banner image or destination");
      for (const [width, height] of [
        [320, 568], [360, 800], [390, 844], [430, 932], [600, 960], [639, 541], [744, 1133],
        [768, 1024], [820, 1180], [912, 1368], [1024, 768], [1180, 820], [1366, 1024],
      ]) {
        await page.setViewport(width, height, true);
        if (route === "/") {
          const columns = width < 580 ? 1 : width <= 1100 ? 2 : 3;
          await page.waitFor(`[...document.querySelectorAll(".carousel-window")].filter(win => {
            const bounds = win.getBoundingClientRect();
            const cards = [...win.querySelectorAll(".carousel-item:not([inert])")];
            return cards.length === ${columns} && cards.every(card => {
              const box = card.getBoundingClientRect();
              return box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
            });
          }).length === 2`);
        }
        const result = await page.eval(`(() => {
          const art = document.querySelector(".case-art");
          const bounds = art?.getBoundingClientRect();
          const contained = !art || [...art.querySelectorAll("img")].every(img => {
            const r = img.getBoundingClientRect();
            return r.left >= bounds.left && r.right <= bounds.right &&
              r.top >= bounds.top && r.bottom <= bounds.bottom;
          });
          return { contained, overflow: document.documentElement.scrollWidth - innerWidth };
        })()`);
        assert.ok(result.contained, route + " wholesale artwork outside background at " + width);
        assert.ok(result.overflow <= 0, route + " horizontal overflow at " + width);
      }
      await page.setViewport(375, 812, true);
      const audit = await page.eval(`(() => {
        const isVisible = (el) => {
          if (el.closest("[hidden]")) return false;
          const st = getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
          .filter(isVisible)
          .map((el) => Number(el.tagName[1]));
        const h1Count = headings.filter((n) => n === 1).length;
        const skips = [];
        for (let i = 1; i < headings.length; i++) {
          if (headings[i] - headings[i - 1] > 1) skips.push(headings[i - 1] + "->" + headings[i]);
        }
        const primaryNav = document.querySelector("header nav");
        const navLabel = primaryNav ? primaryNav.getAttribute("aria-label") || "" : "";
        const smallInputs = [...document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),select,textarea')]
          .filter(isVisible)
          .map((el) => ({
            tag: el.tagName,
            name: el.getAttribute("name") || el.getAttribute("aria-label") || el.id || "",
            size: parseFloat(getComputedStyle(el).fontSize),
          }))
          .filter((x) => x.size < 16);
        const targetSelectors = [
          ".step button",
          ".packs button",
          "#sellerPanel .sales-heading select",
          "#sellerPanel .os-controls select",
          ".ops-row button",
        ];
        const smallTargets = [];
        for (const sel of targetSelectors) {
          for (const el of document.querySelectorAll(sel)) {
            if (!isVisible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width + 0.01 < 44 || r.height + 0.01 < 44) {
              smallTargets.push({ sel, text: el.textContent.trim().slice(0, 24), w: r.width, h: r.height });
            }
          }
        }
        return { overflow, h1Count, skips, navLabel, smallInputs, smallTargets };
      })()`);
      assert.ok(audit.overflow <= 0, route + " overflow: " + audit.overflow);
      assert.equal(audit.h1Count, 1, route + " visible h1 count");
      assert.deepEqual(audit.skips, [], route + " heading skips");
      assert.ok(audit.navLabel.trim().length > 0, route + " primary nav aria-label");
      assert.deepEqual(audit.smallInputs, [], route + " inputs < 16px");
      assert.deepEqual(audit.smallTargets, [], route + " touch targets < 44px");
    }
  });

  await t.test("mobile recipe carousel continues across a card boundary and pauses for keyboard focus", async () => {
    await buyer.setViewport(390, 812, true);
    await buyer.goto(origin + "/#recipes");
    await buyer.waitFor('document.querySelector("#recipes .home-carousel[data-in-view=true] .carousel-track")');
    await buyer.eval('document.querySelector("#recipes .carousel-window").scrollIntoView({ block: "center", behavior: "instant" })');
    const title = 'document.querySelector("#recipes h3").textContent';
    const initial = await buyer.eval(title);
    await buyer.waitFor(title + ' !== ' + JSON.stringify(initial), 12000);
    await buyer.waitFor('document.querySelector("#recipes .carousel-track").getBoundingClientRect().left < 0');
    const aligned = await buyer.eval(`(async () => {
      const frame = document.querySelector("#recipes .carousel-window");
      const link = frame.querySelector("a");
      link.focus({ preventScroll: true });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = link.getBoundingClientRect();
      return box.left >= frame.getBoundingClientRect().left - 1 &&
        box.right <= frame.getBoundingClientRect().right + 1 &&
        !!document.querySelector('#recipes [aria-label="Play slideshow"]');
    })()`);
    assert.ok(aligned);
  });

  await t.test("desktop carousels advance without layout shifts", async () => {
    await buyer.setViewport(1366, 800);
    await buyer.goto(origin + "/");
    for (const section of [".featured", "#recipes"]) {
      const selector = JSON.stringify(section + " .carousel-window");
      await buyer.waitFor("document.querySelector(" + selector + ")");
      await buyer.eval(`document.querySelector(${selector}).scrollIntoView({block:"center", behavior:"instant"})`);
      await buyer.waitFor(`document.querySelector(${selector}).parentElement.dataset.inView === "true"`);
      const result = await buyer.eval(`(async () => {
        const frame = document.querySelector(${selector});
        const first = frame.querySelector("h3");
        let shifts = 0;
        const observer = new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput && entry.sources.some(source => frame.contains(source.node))) {
              shifts += entry.value;
            }
          }
        });
        observer.observe({type: "layout-shift"});
        const deadline = performance.now() + 12000;
        while (frame.querySelector("h3") === first && performance.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        await new Promise(resolve => setTimeout(resolve, 200));
        observer.disconnect();
        return {advanced: frame.querySelector("h3") !== first, shifts};
      })()`);
      assert.deepEqual(result, { advanced: true, shifts: 0 }, section);
    }
  });

  assert.deepEqual(errors, []);
  assert.deepEqual(badResponses, []);
});
