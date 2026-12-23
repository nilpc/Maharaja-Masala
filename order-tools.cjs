const PDFDocument = require("pdfkit");

const ref = (o) => "MM-" + o.id.slice(0, 8).toUpperCase();
const amount = (n) => "INR " + n.toLocaleString("en-IN");
const day = (d) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
function invoice(res, o) {
  const title = o.version
    ? "QUOTATION V" + o.version
    : o.receipt
      ? "PAYMENT RECEIPT"
      : o.confirmation
        ? "ORDER CONFIRMATION"
        : "PRO FORMA INVOICE";
  const doc = new PDFDocument({
    size: "A4",
    margin: 44,
    info: { Title: title + " " + ref(o) },
  });
  res
    .attachment(
      ref(o) +
        (o.version
          ? "-quote-v" + o.version
          : o.receipt
            ? "-receipt"
            : o.confirmation
              ? "-confirmation"
              : "-pro-forma") +
        ".pdf",
    )
    .type("application/pdf");
  const wine = "#781e24",
    ink = "#302722",
    muted = "#695c50";
  const write = (
    s,
    x,
    y,
    width,
    size = 11,
    bold = false,
    color = ink,
    align = "left",
  ) =>
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(size)
      .fillColor(color)
      .text(s, x, y, { width, align });
  doc.rect(0, 0, 596, 118).fill(wine);
  write("MAHARAJA MASALA", 44, 33, 320, 22, true, "white");
  write(
    "Star Food Udyog  /  Silchar, Assam",
    44,
    72,
    310,
    11,
    false,
    "#f8e6cf",
  );
  write(title, 333, 38, 218, 13, true, "white", "right");
  write(ref(o), 333, 70, 218, 12, false, "white", "right");
  write("DELIVERY TO", 44, 151, 240, 10, true, wine);
  write(o.contact.name, 44, 173, 290, 13, true);
  write(
    [o.contact.street, o.contact.city, o.contact.pin].join(", "),
    44,
    doc.y + 6,
    285,
  );
  let y = Math.max(290, doc.y + 28);
  write(
    o.issued ? "QUOTE DATE" : "ORDER DATE",
    360,
    151,
    190,
    10,
    true,
    wine,
    "right",
  );
  write(day(o.issued || o.created), 360, 173, 190, 12, true, ink, "right");
  write(
    "Generated " + day(new Date()),
    360,
    201,
    190,
    10,
    false,
    muted,
    "right",
  );
  doc.rect(44, y, 507, 34).fill("#f5eee2");
  write("Product", 56, y + 9, 290, 11, true);
  write("Pack size", 350, y + 9, 110, 11, true);
  write("Packs", 470, y + 9, 70, 11, true, ink, "right");
  y += 40;
  for (const [i, line] of o.lines.entries()) {
    if (y > 635) {
      doc.addPage();
      y = 50;
    }
    write(line.name, 56, y + 6, 285);
    write(line.size, 350, y + 6, 110);
    write(String(line.qty), 470, y + 6, 70, 11, false, ink, "right");
    y += Math.max(
      26,
      doc.heightOfString(line.name, { width: 285 }) + 10,
      doc.heightOfString(line.size, { width: 110 }) + 10,
    );
    if (o.quote_window?.units) {
      const u = o.quote_window.units[i];
      write(
        amount(u) + " per pack   /   " + amount(u * line.qty),
        56,
        y,
        480,
        10,
        false,
        muted,
      );
      y += 19;
    }
    doc.moveTo(44, y).lineTo(551, y).strokeColor("#e6dac8").stroke();
  }
  if (y > 515) {
    doc.addPage();
    y = 50;
  }
  const w = o.quote_window;
  if (w?.units) {
    write(
      "Delivery " +
        amount(w.freight) +
        "   Tax " +
        amount(w.tax) +
        "   Discount " +
        amount(w.discount),
      44,
      y + 10,
      505,
    );
    write(
      "Terms: " +
        w.terms +
        "   /   Quote valid through " +
        w.expiry +
        "   /   Delivery " +
        w.from +
        " to " +
        w.to,
      44,
      y + 32,
      502,
      10,
    );
    y = doc.y + 6;
  }
  if (o.receipt) {
    write(
      [
        o.receipt.kind,
        o.receipt.method,
        day(o.receipt.at),
        o.receipt.reference,
      ].join(" / "),
      44,
      y + 6,
      495,
    );
    y = doc.y + 6;
  }
  write(
    o.receipt
      ? o.receipt.kind
      : o.confirmation
        ? "Confirmed total"
        : "Estimate including delivery",
    44,
    y + 18,
    285,
    13,
    true,
    wine,
  );
  write(
    amount(o.receipt?.amount || o.price),
    326,
    y + 15,
    225,
    17,
    true,
    wine,
    "right",
  );
  write(
    o.receipt
      ? "Payment record only. This is not a tax invoice."
      : "This document does not confirm payment or serve as a tax invoice.",
    44,
    y + 63,
    507,
    10,
    false,
    muted,
  );
  write(
    "Star Food Udyog  ·  Opposite Goshala, Kathal Road, Silchar, Assam 788005",
    44,
    y + 92,
    507,
    10,
    false,
    muted,
  );
  doc.end();
  doc.pipe(res);
}
function message(o, origin) {
  const title = ref(o) + " · " + o.event;
  const details = o.delivery_details;
  return {
    subject: "Maharaja Masala | " + title,
    text: [
      title,
      "",
      o.price
        ? (o.event === "Delivered" ? "Cash collected: " : "Order total: ") +
          amount(o.price)
        : "",
      details?.window?.expiry
        ? "Quote valid through " + details.window.expiry + " · Cash on delivery"
        : "",
      o.event === "Out for delivery" ? "Pay in full by cash at handover." : "",
      o.tracking ? "Tracking: " + o.tracking : "",
      details?.window
        ? "Delivery window: " + details.window.from + " to " + details.window.to
        : "",
      details?.partner ? "Delivery partner: " + details.partner : "",
      details?.businessPhone ? "Call dispatch: " + details.businessPhone : "",
      details?.reason ? "Attempt details: " + details.reason : "",
      details?.receipt
        ? "Download your COD receipt after signing in: " +
          origin +
          "/api/orders/" +
          o.id +
          "/invoice?receipt=" +
          details.receipt
        : "",
      "View your order: " + origin + "/#account",
      "Maharaja Masala · Star Food Udyog",
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}
async function sendUpdate(env, email, body, key) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], ...body }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error("Delivery failed");
}
module.exports = { invoice, message, sendUpdate };
