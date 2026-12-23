const { createHash, timingSafeEqual } = require("node:crypto");

const hash = (s) => createHash("sha256").update(s).digest("hex");
const normalize = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8"),
    bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function check(
  ok,
  message = "Check your contact details and quantities.",
  status = 400,
) {
  if (!ok) throw Object.assign(new Error(message), { clientStatus: status });
}

function emailOf(raw) {
  const email = normalize(raw);
  check(
    email.length <= 254 && /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(email),
    "Enter a valid email address.",
  );
  return email;
}

function details(body) {
  const { name, phone, street, city, pin } = body;
  check(
    [name, street, city].every(
      (v, i) =>
        typeof v === "string" &&
        v.trim().length >= 2 &&
        v.length <= (i === 1 ? 180 : 80),
    ),
  );
  check(
    typeof phone === "string" &&
      /^[6-9]\d{9}$/.test(phone) &&
      typeof pin === "string" &&
      /^[1-9]\d{5}$/.test(pin),
  );
  return {
    name: name.trim(),
    phone,
    street: street.trim(),
    city: city.trim(),
    pin,
  };
}

function orderLines(items, products) {
  check(
    Array.isArray(items) && items.length > 0 && items.length <= products.length,
  );
  const seen = new Set();
  return items.map((item) => {
    const p = products.find((p) => p.id === item?.id);
    check(
      p &&
        !seen.has(p.id) &&
        Number.isInteger(item.qty) &&
        item.qty >= 1 &&
        item.qty <= 999,
    );
    seen.add(p.id);
    return { id: p.id, name: p.name, size: p.size, qty: item.qty };
  });
}

const isId = (v) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    v,
  );

function checkOrderVersion(id, revision) {
  check(
    isId(id) &&
      Number.isInteger(revision) &&
      revision >= 0 &&
      revision < 2147483647,
    "Invalid order version.",
  );
}

function todayInIndia() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

function deliveryWindow({ from, to }) {
  const valid = (value) =>
    typeof value === "string" &&
    /^2[0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  check(
    valid(from) && valid(to) && from <= to && to >= todayInIndia(),
    "Enter a valid current or future delivery window.",
  );
  return { from, to };
}

function likePattern(raw, stripPrefix = false) {
  let s = String(raw || "").toLowerCase();
  if (stripPrefix) s = s.replace(/^mm-/, "");
  return "%" + s.replace(/[\\%_]/g, "\\$&") + "%";
}

async function sendCode(env, email, code, purpose) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: purpose || "Your Maharaja Masala verification code",
      text:
        "Your code is " +
        code +
        (purpose ? ". Valid for 5 minutes." : ". It expires in 10 minutes.") +
        " Do not share this code. If you did not request it, ignore this email.",
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error("Mail delivery failed");
}

module.exports = {
  hash,
  normalize,
  safeEqual,
  check,
  emailOf,
  details,
  orderLines,
  isId,
  checkOrderVersion,
  todayInIndia,
  deliveryWindow,
  likePattern,
  sendCode,
};
