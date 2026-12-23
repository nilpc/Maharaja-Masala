const PDFDocument = require("pdfkit");
const ExcelJS = require("exceljs");

// A single database snapshot drives the dashboard and both export formats.
const sql = `WITH base AS (
 SELECT o.id,o.customer,o.delivery_partner,o.created,o.status,o.price,o.lines,o.contact->>'name' AS buyer,
 o.manual_shipment->>'status' AS stage, o.manual_shipment->>'partner' AS carrier,
 o.status='Delivered' OR (o.status='Closed' AND o.activity @> '[{"status":"Delivered"}]') AS delivered,
 to_char(o.created AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month,
 (SELECT count(*) FROM jsonb_array_elements(o.manual_shipment->'events') e WHERE e->>'status'='Delivery attempt failed') AS attempts,
 cash.*
 FROM shop_orders o
 CROSS JOIN LATERAL (
 SELECT coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Collected'),0) AS collected,
 coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Settled'),0) AS settled,
 coalesce(sum((p->>'amount')::bigint) FILTER(WHERE p->>'kind'='Refunded'),0) AS refunded,
 max(p->>'at') FILTER(WHERE p->>'kind'='Collected') AS paid_at
 FROM jsonb_array_elements(o.payments) p WHERE p->>'method'='COD'
 ) cash
 WHERE ($1::date IS NULL OR o.created>=($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
 AND ($2::date IS NULL OR o.created<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
), orders AS (
 SELECT *,CASE WHEN delivered THEN coalesce(price,0) ELSE 0 END AS gross, collected-settled AS due FROM base
), demand AS (
 SELECT l->>'name' AS product,l->>'size' AS pack,count(distinct o.id) AS requests,
 sum((l->>'qty')::bigint) AS packs,coalesce(sum((l->>'qty')::bigint) FILTER(WHERE o.delivered),0) AS shipped
 FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.lines) l
 GROUP BY 1,2
), buyers AS (
 SELECT c.email,coalesce(nullif(c.profile->>'name',''),max(o.buyer)) AS name,count(*) AS requests,count(*) FILTER(WHERE delivered) AS deliveries,
 sum(gross) AS gross,sum(refunded) AS refunds,to_char(max(o.created) AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS latest
 FROM orders o JOIN shop_customers c ON c.id=o.customer GROUP BY c.id,c.email,c.profile
), partners AS (
 SELECT p.customer_id,p.name,count(*) AS jobs,count(*) FILTER(WHERE delivered) AS deliveries,
 sum(attempts) AS attempts,count(*) FILTER(WHERE stage='Returned') AS returns,sum(settled) AS settled,sum(due) AS due
 FROM orders o JOIN shop_delivery_partners p ON o.delivery_partner=p.customer_id GROUP BY p.customer_id,p.name
), months AS (
 SELECT month,count(*) AS requests,count(*) FILTER(WHERE delivered) AS deliveries,sum(gross) AS gross,sum(refunded) AS refunds,
 sum(gross-refunded) AS net,sum(due) AS due FROM orders GROUP BY month
), states AS (
 SELECT status,count(*) AS requests,sum(gross) AS gross,sum(collected) AS collected,sum(refunded) AS refunds FROM orders GROUP BY status
)
SELECT count(*) AS orders,count(*) FILTER(WHERE delivered) AS delivered,count(distinct customer) AS buyers,
 coalesce(sum(gross),0) AS gross,coalesce(sum(refunded),0) AS refunds,coalesce(sum(collected),0) AS collected,coalesce(sum(settled),0) AS settled,
 (SELECT json_agg(json_build_array(month,requests,deliveries,gross,refunds,net,due) ORDER BY month DESC) FROM months) AS monthly,
 (SELECT json_agg(json_build_array(status,requests,gross,collected,refunds) ORDER BY requests DESC,status) FROM states) AS statuses,
 (SELECT json_agg(json_build_array(product,pack,requests,packs,shipped) ORDER BY packs DESC,product,pack) FROM demand) AS products,
 (SELECT json_agg(json_build_array(name,email,requests,deliveries,gross,refunds,latest) ORDER BY gross DESC,requests DESC,email) FROM buyers) AS customers,
 (SELECT json_agg(json_build_array(name,jobs,deliveries,attempts,returns,settled,due) ORDER BY due DESC,name,customer_id) FROM partners) AS partners,
 json_agg(json_build_array('MM-'||upper(left(id::text,8)),carrier,buyer,to_char(paid_at::timestamptz AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD'),due) ORDER BY paid_at,id) FILTER(WHERE due>0) AS outstanding
 FROM orders`;
const sections = [
  [
    "monthly",
    "Monthly sales",
    [
      "Month",
      "Orders",
      "Delivered",
      "Gross",
      "Refunds",
      "Net sales",
      "COD due",
    ],
    [3, 4, 5, 6],
    "Grouped by order month. Net sales equal delivered value less completed COD refunds.",
  ],
  [
    "statuses",
    "Order status",
    ["Status", "Orders", "Gross", "Collected", "Refunds"],
    [2, 3, 4],
    "Current order status. Gross includes delivered orders subsequently closed.",
  ],
  [
    "products",
    "Product demand",
    ["Product", "Pack size", "Requests", "Packs requested", "Packs delivered"],
    [],
    "Requested packs include cancelled and unconfirmed requests. Delivered packs count fulfilled orders only.",
  ],
  [
    "customers",
    "Customers",
    [
      "Customer",
      "Email",
      "Orders",
      "Delivered",
      "Gross",
      "Refunds",
      "Last order",
    ],
    [4, 5],
    "Customers ranked by delivered value. Repeat orders are grouped by customer account.",
  ],
  [
    "partners",
    "Delivery partners",
    [
      "Partner",
      "Jobs",
      "Delivered",
      "Failed attempts",
      "Returned",
      "Settled",
      "COD due",
    ],
    [5, 6],
    "Grouped by the current partner. Failed attempts include earlier attempts on reassigned jobs.",
  ],
  [
    "outstanding",
    "Outstanding COD",
    ["Order", "Partner", "Customer", "Collected on", "COD due"],
    [4],
    "Cash collected at delivery and still awaiting settlement with the seller.",
  ],
];
function validate(value, check) {
  if (value === undefined || value === "") return null;
  check(
    typeof value === "string" &&
      /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    "Choose a valid report date.",
  );
  return value;
}
async function buildReport(query, one, check) {
  const from = validate(query.from, check),
    to = validate(query.to, check);
  check(
    !from || !to || from <= to,
    "Start date must be on or before the end date.",
  );
  const row = await one(sql, [from, to]);
  const stats = Object.fromEntries(
    [
      "orders",
      "delivered",
      "buyers",
      "gross",
      "refunds",
      "collected",
      "settled",
    ].map((k) => [k, Number(row[k])]),
  );
  stats.due = stats.collected - stats.settled;
  stats.net = stats.gross - stats.refunds;
  const scope =
    "Order dates (IST)   " +
    (from || "First order") +
    "  to  " +
    (to || "Latest order");
  return {
    from,
    to,
    scope,
    stats,
    sections: sections.map(([key, title, columns, money, note]) => ({
      key,
      title,
      columns,
      money,
      note,
      rows: row[key] || [],
    })),
  };
}
function exportSections({ stats: s, sections }) {
  return [
    {
      title: "Summary",
      columns: [
        "Orders",
        "Delivered",
        "Buyers",
        "Gross",
        "Refunds",
        "Net sales",
      ],
      money: [3, 4, 5],
      rows: [[s.orders, s.delivered, s.buyers, s.gross, s.refunds, s.net]],
      note: "Current results for orders placed in the selected period. All monetary values are in INR.",
    },
    {
      title: "Cash summary",
      columns: ["Collected", "Settled", "COD due"],
      money: [0, 1, 2],
      rows: [[s.collected, s.settled, s.due]],
      note: "Cash due equals collections less partner settlements. Refunds are tracked separately.",
    },
    ...sections,
  ];
}

const safeCell = (v) =>
  typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;

async function workbook(report) {
  const book = new ExcelJS.Workbook();
  book.creator = "Maharaja Masala";
  for (const section of exportSections(report)) {
    const { columns, money, rows, title, note } = section;
    const sheet = book.addWorksheet(title, {
      views: [{ state: "frozen", ySplit: 4 }],
    });
    for (const [i, text] of [
      "Maharaja Masala   /   " + title,
      report.scope + "   /   INR",
      note,
    ].entries()) {
      sheet.mergeCells(i + 1, 1, i + 1, columns.length);
      const cell = sheet.getCell(i + 1, 1);
      cell.value = text;
      cell.font = {
        bold: i === 0,
        size: i === 0 ? 16 : 11,
        color: { argb: "FF641A20" },
      };
      cell.alignment = { vertical: "middle", wrapText: true };
      sheet.getRow(i + 1).height = i === 2 ? 42 : 30;
    }
    const header = sheet.addRow(columns);
    header.height = 26;
    header.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF721D23" },
      };
    });
    columns.forEach((name, i) => {
      const col = sheet.getColumn(i + 1);
      col.width =
        name === "Email"
          ? 38
          : ["Customer", "Partner", "Product", "Status", "Pack size"].includes(
                name,
              )
            ? 27
            : 19;
    });
    for (const values of rows) {
      const line = sheet.addRow(values.map(safeCell));
      line.eachCell((cell, n) => {
        if (money.includes(n - 1)) cell.numFmt = "#,##0;[Red](#,##0);0";
        cell.alignment = { vertical: "middle", wrapText: true };
        if (line.number % 2 === 0)
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFFAF4ED" },
          };
      });
    }
    if (rows.length)
      sheet.autoFilter = {
        from: { row: 4, column: 1 },
        to: { row: 4, column: columns.length },
      };
    else sheet.addRow(["No results"]);
  }
  return book.xlsx.writeBuffer();
}
function pdf(report, res) {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 36,
    autoFirstPage: false,
    info: { Title: "Maharaja Masala business reports" },
  });
  doc.pipe(res);
  let page = 0,
    y = 0;
  const width = 768;
  const newPage = () => {
    doc.addPage();
    doc
      .font("Helvetica-Bold")
      .fontSize(18)
      .fillColor("#741d22")
      .text("Maharaja Masala   /   Business reports", 36, 32);
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#554134")
      .text(report.scope + "   /   Amounts in INR", 36, 58);
    doc.text("Page " + ++page, 722, 37, { width: 80, align: "right" });
    y = 92;
  };
  for (const { title, columns, rows, money, note } of exportSections(report)) {
    const weights = columns.map((c) =>
      c === "Email"
        ? 2.3
        : ["Partner", "Customer", "Product", "Pack size"].includes(c)
          ? 1.65
          : 1,
    );
    const widths = weights.map(
      (w) => (w * width) / weights.reduce((a, b) => a + b, 0),
    );
    function row(values, head = false, index = 0) {
      const text = values.map((v, i) =>
        v == null
          ? "-"
          : !head && money.includes(i)
            ? Number(v).toLocaleString("en-IN")
            : String(v),
      );
      doc.font(head ? "Helvetica-Bold" : "Helvetica").fontSize(10);
      const h = Math.max(
        26,
        ...text.map(
          (t, i) => doc.heightOfString(t, { width: widths[i] - 14 }) + 13,
        ),
      );
      if (!head && y + h > 550) {
        newPage();
        heading();
        doc.font("Helvetica").fontSize(10);
      }
      doc
        .rect(36, y, width, h)
        .fill(head ? "#721D23" : index % 2 ? "#FAF4ED" : "#FFFFFF");
      doc.fillColor(head ? "#FFFFFF" : "#31241B");
      let x = 36;
      text.forEach((t, i) => {
        doc.text(t, x + 7, y + 7, {
          width: widths[i] - 14,
          align: money.includes(i) ? "right" : "left",
        });
        x += widths[i];
      });
      y += h;
    }
    function heading() {
      doc
        .font("Helvetica-Bold")
        .fontSize(14)
        .fillColor("#721D23")
        .text(title, 36, y);
      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor("#59483e")
        .text(note, 36, y + 20, { width });
      y += 44;
      row(columns, true);
    }
    if (!page || y > 430) newPage();
    heading();
    if (rows.length) rows.forEach((r, i) => row(r, false, i));
    else {
      if (y + 26 > 550) {
        newPage();
        heading();
      }
      doc.rect(36, y, width, 26).fill("#FFFFFF");
      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor("#31241B")
        .text("No results", 43, y + 7, { width: width - 14 });
      y += 26;
    }
    y += 24;
  }
  doc.end();
}
module.exports = function reports(api, one, check) {
  api.get("/seller/reports", async (req, res) => {
    const format = req.query.format || "json";
    check(["json", "xlsx", "pdf"].includes(format), "Choose Excel or PDF.");
    const report = await buildReport(req.query, one, check);
    if (format === "json") return res.json(report);
    const filename =
      "maharaja-" +
      (report.from || "start") +
      "-" +
      (report.to || "latest") +
      "." +
      format;
    if (format === "pdf") {
      res.attachment(filename);
      return pdf(report, res);
    }
    const bytes = await workbook(report);
    res.attachment(filename).send(Buffer.from(bytes));
  });
};
