import { Injectable } from "@nestjs/common";
import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import type { Response } from "express";
import type { ReportResponse, ReportSection } from "@maharaja/shared";

const refOf = (o: any) => "MM-" + String(o.id).slice(0, 8).toUpperCase();
const amount = (n: number) => "INR " + Number(n).toLocaleString("en-IN");
const day = (d: string | Date) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

const safeCell = (v: unknown) =>
  typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;

function exportSections(report: ReportResponse): Array<Omit<ReportSection, "key">> {
  const s = report.stats;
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
    ...report.sections.map(({ key: _k, ...rest }) => rest),
  ];
}

@Injectable()
export class PdfService {
  renderInvoicePdf(res: Response, o: any): void {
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
      info: { Title: title + " " + refOf(o) },
    });
    res
      .attachment(
        refOf(o) +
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
      s: string,
      x: number,
      y: number,
      width: number,
      size = 11,
      bold = false,
      color = ink,
      align: "left" | "right" = "left",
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
    write(refOf(o), 333, 70, 218, 12, false, "white", "right");
    write("DELIVERY TO", 44, 151, 240, 10, true, wine);
    write(String(o.contact.name || ""), 44, 173, 290, 13, true);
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
    write("Generated " + day(new Date()), 360, 201, 190, 10, false, muted, "right");
    doc.rect(44, y, 507, 34).fill("#f5eee2");
    write("Product", 56, y + 9, 290, 11, true);
    write("Pack size", 350, y + 9, 110, 11, true);
    write("Packs", 470, y + 9, 70, 11, true, ink, "right");
    y += 40;
    for (const [i, line] of (o.lines as any[]).entries()) {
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

  async buildExcelWorkbook(report: ReportResponse): Promise<Buffer> {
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
      if (rows.length) {
        sheet.autoFilter = {
          from: { row: 4, column: 1 },
          to: { row: 4, column: columns.length },
        };
      } else {
        sheet.addRow(["No results"]);
      }
    }
    return Buffer.from(await book.xlsx.writeBuffer());
  }

  renderReportPdf(report: ReportResponse, res: Response): void {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 36,
      autoFirstPage: false,
      info: { Title: "Maharaja Masala business reports" },
    });
    doc.pipe(res);
    let page = 0;
    let y = 0;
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
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      const widths = weights.map((w) => (w * width) / totalWeight);
      const drawRow = (values: Array<string | number | null>, head = false, index = 0) => {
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
          drawHeading();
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
      };
      const drawHeading = () => {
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
        drawRow(columns, true);
      };
      if (!page || y > 430) newPage();
      drawHeading();
      if (rows.length) rows.forEach((r, i) => drawRow(r, false, i));
      else {
        if (y + 26 > 550) {
          newPage();
          drawHeading();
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
}
