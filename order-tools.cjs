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
  const doc = new PDFDocument({
    size: "A4",
    margin: 44,
    info: { Title: "Pro forma invoice " + ref(o) },
  });
  res.attachment(ref(o) + "-pro-forma.pdf").type("application/pdf");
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
  write("PRO FORMA INVOICE", 333, 38, 218, 13, true, "white", "right");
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
  write("ORDER DATE", 360, 151, 190, 10, true, wine, "right");
  write(day(o.created), 360, 173, 190, 12, true, ink, "right");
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
  for (const line of o.lines) {
    if (y > 690) {
      doc.addPage();
      y = 50;
    }
    write(line.name, 56, y + 6, 285);
    write(line.size, 350, y + 6, 110);
    write(String(line.qty), 470, y + 6, 70, 11, false, ink, "right");
    y += 31;
    doc.moveTo(44, y).lineTo(551, y).strokeColor("#e6dac8").stroke();
  }
  if (y > 650) {
    doc.addPage();
    y = 50;
  }
  write("Estimate including delivery", 44, y + 18, 285, 13, true, wine);
  write(amount(o.price), 326, y + 15, 225, 17, true, wine, "right");
  write(
    "This estimate does not confirm payment or serve as a tax invoice.",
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
  return {
    subject: "Maharaja Masala | " + title,
    text: [
      title,
      "",
      o.price ? "Estimate including delivery: " + amount(o.price) : "",
      o.tracking ? "Tracking: " + o.tracking : "",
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
