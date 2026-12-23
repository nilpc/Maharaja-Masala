const { randomUUID, randomInt, createHmac } = require("node:crypto");
const { hash, check, emailOf, isId } = require("./validation.cjs");

function createAuth({
  db,
  env,
  one,
  rows,
  deliver,
  google,
  prod,
  origin,
  key,
  clientId,
  otp,
}) {
  const cookieOptions = {
    httpOnly: true,
    secure: prod || origin.startsWith("https:"),
    sameSite: "lax",
    path: "/api",
  };
  const codeHash = (email, code) =>
    createHmac("sha256", key)
      .update(email + "|" + code)
      .digest("hex");
  const seller = (u) =>
    !!u &&
    env.SELLER_GOOGLE_SUB &&
    u.google_sub === env.SELLER_GOOGLE_SUB &&
    u.via_google;

  async function isPartner(u) {
    return !!(
      u?.via_google &&
      (await one(
        "SELECT customer_id FROM shop_delivery_partners WHERE customer_id=$1 AND active",
        [u.id],
      ))
    );
  }

  async function who(req) {
    if (req.shopUser) return req.shopUser;
    const sid = req.cookies.shop;
    if (!sid || !db) return null;
    const u = await one(
      "SELECT c.*,s.google_login AS via_google, s.seen,s.started FROM shop_sessions s JOIN shop_customers c ON c.id=s.customer WHERE s.digest=$1 AND s.expires>now()",
      [hash(sid)],
    );
    if (u?.via_google && (seller(u) || (await isPartner(u)))) {
      if (
        Date.now() - new Date(u.seen) > 1800000 ||
        Date.now() - new Date(u.started) > 43200000
      ) {
        await rows("DELETE FROM shop_sessions WHERE digest=$1", [hash(sid)]);
        return null;
      }
      if (req.method === "POST" || req.path === "/session")
        await rows("UPDATE shop_sessions SET seen=now() WHERE digest=$1", [
          hash(sid),
        ]);
    }
    req.shopUser = u;
    return u;
  }

  async function required(req) {
    const u = await who(req);
    check(u, "Please verify your email or sign in again.", 401);
    return u;
  }

  async function requirePartner(req) {
    const user = await required(req);
    check(await isPartner(user), "Delivery partner access required.", 403);
    return user;
  }

  const publicUser = async (u) =>
    u
      ? {
          email: u.email,
          profile: u.profile,
          seller: Boolean(seller(u)),
          deliveryPartner: await isPartner(u),
        }
      : null;

  async function login(req, res, email, sub = null) {
    const user = await one(
      `INSERT INTO shop_customers(id,email,google_sub) VALUES($1,$2,$3)
 ON CONFLICT(email) DO UPDATE SET google_sub=COALESCE(shop_customers.google_sub,EXCLUDED.google_sub)
 WHERE EXCLUDED.google_sub IS NULL OR shop_customers.google_sub IS NULL OR shop_customers.google_sub=EXCLUDED.google_sub
 RETURNING *`,
      [randomUUID(), email, sub],
    );
    check(user, "Please sign in by email.", 403);
    const id = randomUUID();
    await rows("DELETE FROM shop_sessions WHERE expires<=now() OR digest=$1", [
      hash(req.cookies.shop || ""),
    ]);
    await rows(
      "INSERT INTO shop_sessions(digest,customer,expires,google_login,device) VALUES($1,$2,now()+interval '14 days',$3,$4)",
      [
        hash(id),
        user.id,
        !!sub,
        String(req.headers["user-agent"] || "Unknown device").slice(0, 180),
      ],
    );
    res.cookie("shop", id, { ...cookieOptions, maxAge: 14 * 86400000 });
    res.json({ user: await publicUser({ ...user, via_google: !!sub }) });
  }

  function routes(api, { limit, authLimit }) {
    api.get("/session", async (req, res) => {
      const nonce = isId(req.cookies.googleNonce)
        ? req.cookies.googleNonce
        : randomUUID();
      if (db && clientId)
        res.cookie("googleNonce", nonce, { ...cookieOptions, maxAge: 3600000 });
      res.json({
        enabled: !!db,
        emailLogin: otp,
        clientId: db ? clientId : "",
        nonce,
        user: await publicUser(await who(req)),
      });
    });
    api.post("/activity", limit(40), async (req, res) => {
      await required(req);
      res.json({ ok: true });
    });
    api.post("/logout", async (req, res) => {
      if (db && req.cookies.shop)
        await rows("DELETE FROM shop_sessions WHERE digest=$1", [
          hash(req.cookies.shop),
        ]);
      res.clearCookie("shop", cookieOptions);
      res.json({ ok: true });
    });
    api.post("/email/start", limit(8), async (req, res) => {
      check(otp, "Email sign-in is not configured.", 503);
      const email = emailOf(req.body.email),
        code = String(randomInt(100000, 1000000)),
        digest = codeHash(email, code);
      await rows("DELETE FROM shop_codes WHERE issued < now()-interval '1 day'");
      const created = await one(
        `INSERT INTO shop_codes(email,digest) VALUES($1,$2) ON CONFLICT(email) DO UPDATE SET digest=EXCLUDED.digest,issued=now(),attempts=0,consumed=false WHERE shop_codes.issued < now()-interval '60 seconds' RETURNING email`,
        [email, digest],
      );
      check(created, "Wait one minute before requesting a new code.", 429);
      try {
        await deliver(env, email, code);
      } catch {
        await rows("DELETE FROM shop_codes WHERE email=$1 AND digest=$2", [
          email,
          digest,
        ]);
        check(false, "Email could not be delivered. Try again.", 503);
      }
      res.json({ ok: true });
    });
    api.post("/email/verify", authLimit, async (req, res) => {
      check(otp, "Email sign-in is not configured.", 503);
      const email = emailOf(req.body.email),
        code = req.body.code;
      check(
        typeof code === "string" && /^\d{6}$/.test(code),
        "Enter all six digits.",
      );
      const verified = await one(
        `UPDATE shop_codes SET attempts=attempts+1,consumed=(digest=$2) WHERE email=$1 AND NOT consumed AND attempts<5 AND issued>now()-interval '10 minutes' RETURNING consumed`,
        [email, codeHash(email, code)],
      );
      check(
        verified?.consumed,
        "Invalid or expired code. Request a new code if needed.",
        401,
      );
      await login(req, res, email);
    });
    api.post("/google", authLimit, async (req, res) => {
      check(db && clientId, "Google sign-in is not configured.", 503);
      const fail = "Google verification failed. Reload or use an email code.";
      check(
        typeof req.body.credential === "string" && req.cookies.googleNonce,
        fail,
        401,
      );
      const ticket = await google
        .verifyIdToken({ idToken: req.body.credential, audience: clientId })
        .catch(() => null);
      const p = ticket?.getPayload();
      check(
        p?.sub &&
          p.email_verified === true &&
          p.nonce === req.cookies.googleNonce,
        fail,
        401,
      );
      const email = emailOf(p.email);
      check(
        email.endsWith("@gmail.com") || p.hd,
        "For this Google address, please sign in with an email code.",
        403,
      );
      const existing = await one(
        "SELECT email FROM shop_customers WHERE google_sub=$1",
        [p.sub],
      );
      check(
        !existing || existing.email === email,
        "Google email has changed. Use email verification.",
        403,
      );
      res.clearCookie("googleNonce", cookieOptions);
      await login(req, res, email, p.sub);
    });
  }

  return {
    cookieOptions,
    codeHash,
    seller,
    who,
    required,
    isPartner,
    requirePartner,
    publicUser,
    login,
    routes,
  };
}

module.exports = { createAuth };
