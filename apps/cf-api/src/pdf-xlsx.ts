import type { ReportResponse, ReportSection } from "@maharaja/shared";

const enc = new TextEncoder();

function pdfEscape(input: string): string {
  // Replace non-WinAnsi chars cleanly (e.g. ₹ -> INR) and escape PDF literal parens/backslashes
  const safe = String(input ?? "")
    .replaceAll("₹", "INR ")
    .replaceAll("·", "-")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replace(/[^\x20-\x7E]/g, " ");
  return safe
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

const fmtINR = (n: number): string => "INR " + Number(n || 0).toLocaleString("en-IN");
const fmtDay = (d: string | Date): string =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const refOf = (id: string): string => "MM-" + String(id).slice(0, 8).toUpperCase();

class MiniPdfBuilder {
  private pages: string[][] = [[]];
  private readonly pageW = 595;
  private readonly pageH = 842;

  private current(): string[] {
    return this.pages[this.pages.length - 1];
  }

  newPage(): void {
    this.pages.push([]);
  }

  rect(x: number, yTop: number, w: number, h: number, rgb: [number, number, number]): void {
    const y = this.pageH - yTop - h;
    this.current().push(
      `q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f Q`,
    );
  }

  line(x1: number, yTop: number, x2: number, rgb: [number, number, number] = [0.90, 0.85, 0.78]): void {
    const y = this.pageH - yTop;
    this.current().push(
      `q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG 0.7 w ${x1.toFixed(1)} ${y.toFixed(1)} m ${x2.toFixed(1)} ${y.toFixed(1)} l S Q`,
    );
  }

  text(
    str: string,
    x: number,
    yTop: number,
    size: number,
    opts: { bold?: boolean; color?: [number, number, number]; alignRight?: boolean } = {},
  ): void {
    const y = this.pageH - yTop - size;
    const font = opts.bold ? "/F2" : "/F1";
    const c = opts.color ?? [0.19, 0.15, 0.13];
    const escaped = pdfEscape(str);
    // Simple average width approximation for right alignment in Helvetica
    let drawX = x;
    if (opts.alignRight) {
      const approxW = escaped.replace(/\\([()\\])/g, "$1").length * size * (opts.bold ? 0.54 : 0.50);
      drawX = Math.max(24, x - approxW);
    }
    this.current().push(
      `BT ${font} ${size} Tf ${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)} rg 1 0 0 1 ${drawX.toFixed(1)} ${y.toFixed(1)} Tm (${escaped}) Tj ET`,
    );
  }

  build(title: string): Uint8Array {
    // Object layout:
    // 1 = Catalog, 2 = Pages, 3 = F1 (Helvetica), 4 = F2 (Helvetica-Bold), 5 = Info
    // For each page i: contentObj = 6 + i*2, pageObj = 7 + i*2
    const objects: string[] = [];
    const pageKids: string[] = [];
    for (let i = 0; i < this.pages.length; i++) {
      pageKids.push(`${7 + i * 2} 0 R`);
    }
    objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
    objects.push(
      `2 0 obj\n<< /Type /Pages /Kids [${pageKids.join(" ")}] /Count ${this.pages.length} >>\nendobj\n`,
    );
    objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
    objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);
    objects.push(`5 0 obj\n<< /Title (${pdfEscape(title)}) /Producer (Maharaja Masala) >>\nendobj\n`);

    for (let i = 0; i < this.pages.length; i++) {
      const stream = this.pages[i].join("\n");
      const streamLen = enc.encode(stream).length;
      const contentId = 6 + i * 2;
      const pageId = 7 + i * 2;
      objects.push(
        `${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj\n`,
      );
      objects.push(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageW} ${this.pageH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
      );
    }

    const parts: Uint8Array[] = [enc.encode("%PDF-1.4\n")];
    const offsets: number[] = [0];
    let pos = parts[0].length;
    for (const obj of objects) {
      offsets.push(pos);
      const bytes = enc.encode(obj);
      parts.push(bytes);
      pos += bytes.length;
    }
    const xrefPos = pos;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    parts.push(enc.encode(xref));

    const totalLen = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(totalLen);
    let cursor = 0;
    for (const p of parts) {
      out.set(p, cursor);
      cursor += p.length;
    }
    return out;
  }
}

const WINE: [number, number, number] = [0.471, 0.118, 0.141];
const CREAM: [number, number, number] = [0.961, 0.933, 0.886];
const INK: [number, number, number] = [0.188, 0.153, 0.133];
const MUTED: [number, number, number] = [0.412, 0.361, 0.314];
const GOLD_TEXT: [number, number, number] = [0.973, 0.902, 0.812];
const WHITE: [number, number, number] = [1, 1, 1];

export function renderInvoicePdf(o: Record<string, any>): {
  filename: string;
  bytes: Uint8Array;
} {
  const title = o.version
    ? `QUOTATION V${o.version}`
    : o.receipt
      ? "PAYMENT RECEIPT"
      : o.confirmation
        ? "ORDER CONFIRMATION"
        : "PRO FORMA INVOICE";
  const suffix = o.version
    ? `-quote-v${o.version}`
    : o.receipt
      ? "-receipt"
      : o.confirmation
        ? "-confirmation"
        : "-pro-forma";
  const ref = refOf(o.id);
  const pdf = new MiniPdfBuilder();

  pdf.rect(0, 0, 595, 114, WINE);
  pdf.text("MAHARAJA MASALA", 44, 32, 21, { bold: true, color: WHITE });
  pdf.text("Star Food Udyog / Silchar, Assam", 44, 68, 10.5, { color: GOLD_TEXT });
  pdf.text(title, 551, 36, 12.5, { bold: true, color: WHITE, alignRight: true });
  pdf.text(ref, 551, 66, 11.5, { color: WHITE, alignRight: true });

  pdf.text("DELIVERY TO", 44, 146, 9.5, { bold: true, color: WINE });
  pdf.text(String(o.contact?.name || ""), 44, 166, 12.5, { bold: true });
  pdf.text(
    [o.contact?.street, o.contact?.city, o.contact?.pin].filter(Boolean).join(", ").slice(0, 72),
    44,
    186,
    10.5,
  );

  pdf.text(o.issued ? "QUOTE DATE" : "ORDER DATE", 551, 146, 9.5, {
    bold: true,
    color: WINE,
    alignRight: true,
  });
  pdf.text(fmtDay(o.issued || o.created), 551, 166, 11.5, {
    bold: true,
    alignRight: true,
  });
  pdf.text(`Generated ${fmtDay(new Date())}`, 551, 188, 9.5, {
    color: MUTED,
    alignRight: true,
  });

  let y = 240;
  pdf.rect(44, y, 507, 30, CREAM);
  pdf.text("Product", 56, y + 9, 10.5, { bold: true });
  pdf.text("Pack size", 345, y + 9, 10.5, { bold: true });
  pdf.text("Packs", 539, y + 9, 10.5, { bold: true, alignRight: true });
  y += 36;

  const lines = (o.lines || []) as Array<{ name: string; size: string; qty: number }>;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (y > 680) {
      pdf.newPage();
      y = 48;
    }
    pdf.text(String(ln.name).slice(0, 46), 56, y + 6, 10.5);
    pdf.text(String(ln.size).slice(0, 22), 345, y + 6, 10.5);
    pdf.text(String(ln.qty), 539, y + 6, 10.5, { alignRight: true });
    y += 24;
    if (Array.isArray(o.quote_window?.units) && o.quote_window.units[i] !== undefined) {
      const u = Number(o.quote_window.units[i]);
      pdf.text(`${fmtINR(u)} per pack  /  ${fmtINR(u * ln.qty)}`, 56, y, 9, {
        color: MUTED,
      });
      y += 16;
    }
    pdf.line(44, y, 551);
    y += 6;
  }

  y += 14;
  if (o.quote_window && typeof o.quote_window.tax === "number") {
    for (const [label, val] of [
      ["Freight", o.quote_window.freight || 0],
      ["Tax", o.quote_window.tax || 0],
      ["Discount", -(o.quote_window.discount || 0)],
    ] as Array<[string, number]>) {
      pdf.text(label, 350, y, 10, { color: MUTED });
      pdf.text(fmtINR(val), 539, y, 10, { color: INK, alignRight: true });
      y += 16;
    }
    y += 4;
  }

  pdf.rect(325, y, 226, 36, WINE);
  pdf.text(o.receipt ? "CASH RECORDED" : "ORDER TOTAL", 339, y + 11, 10, {
    bold: true,
    color: GOLD_TEXT,
  });
  pdf.text(fmtINR(o.receipt ? o.receipt.amount : o.price || 0), 539, y + 10, 12, {
    bold: true,
    color: WHITE,
    alignRight: true,
  });
  y += 52;

  if (o.quote_window?.expiry) {
    pdf.text(`Quote valid through: ${o.quote_window.expiry}`, 44, y, 9.5, { color: MUTED });
    y += 15;
  }
  if (o.quote_window?.from && o.quote_window?.to) {
    pdf.text(
      `Delivery window: ${o.quote_window.from} to ${o.quote_window.to}`,
      44,
      y,
      9.5,
      { color: MUTED },
    );
    y += 15;
  }
  if (o.receipt) {
    pdf.text(
      `Payment: ${o.receipt.kind} (${o.receipt.method})  Ref: ${o.receipt.reference || "-"}`,
      44,
      y,
      9.5,
      { color: INK },
    );
    y += 15;
  } else {
    pdf.text(
      "Terms: Cash on delivery. Pay in full in cash at handover.",
      44,
      y,
      9.5,
      { color: MUTED },
    );
  }

  return {
    filename: `${ref}${suffix}.pdf`,
    bytes: pdf.build(`${title} ${ref}`),
  };
}

function exportSections(
  report: ReportResponse,
): Array<Omit<ReportSection, "key">> {
  const s = report.stats;
  return [
    {
      title: "Summary",
      columns: ["Orders", "Delivered", "Buyers", "Gross", "Refunds", "Net sales"],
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

export function renderReportPdf(report: ReportResponse): {
  filename: string;
  bytes: Uint8Array;
} {
  const pdf = new MiniPdfBuilder();
  pdf.rect(0, 0, 595, 96, WINE);
  pdf.text("MAHARAJA MASALA - BUSINESS REPORT", 40, 28, 17, {
    bold: true,
    color: WHITE,
  });
  pdf.text(report.scope, 40, 58, 10, { color: GOLD_TEXT });

  let y = 116;
  const sections = exportSections(report);
  for (const sec of sections) {
    if (y > 690) {
      pdf.newPage();
      y = 44;
    }
    pdf.text(sec.title, 40, y, 12, { bold: true, color: WINE });
    y += 18;
    pdf.rect(40, y, 515, 20, CREAM);
    const colW = Math.floor(500 / sec.columns.length);
    sec.columns.forEach((col, i) => {
      pdf.text(col.slice(0, 14), 48 + i * colW, y + 5, 8.2, { bold: true });
    });
    y += 24;
    const rows = sec.rows.length > 0 ? sec.rows : [["No records"]];
    for (const r of rows.slice(0, 40)) {
      if (y > 760) {
        pdf.newPage();
        y = 44;
      }
      r.forEach((cell, i) => {
        const val =
          sec.money.includes(i) && typeof cell === "number"
            ? fmtINR(cell)
            : String(cell ?? "");
        pdf.text(val.slice(0, 18), 48 + i * colW, y + 2, 7.8, { color: INK });
      });
      y += 14;
      pdf.line(40, y, 555);
      y += 3;
    }
    pdf.text(sec.note.slice(0, 105), 40, y + 2, 7.5, { color: MUTED });
    y += 24;
  }

  return {
    filename: `maharaja-${report.from || "start"}-${report.to || "latest"}.pdf`,
    bytes: pdf.build(`Maharaja Masala Report ${report.scope}`),
  };
}

// ==================== Pure TypeScript Multi-Sheet OOXML (.xlsx) ZIP Builder ====================

function xmlEsc(v: unknown): string {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function safeSpreadsheetText(v: unknown): string {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function colLetters(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(sec: Omit<ReportSection, "key">, scope: string): string {
  const rowsXml: string[] = [];
  rowsXml.push(
    `<row r="1"><c r="A1" t="inlineStr" s="1"><is><t>${xmlEsc(safeSpreadsheetText(sec.title))}</t></is></c></row>`,
  );
  rowsXml.push(
    `<row r="2"><c r="A2" t="inlineStr"><is><t>${xmlEsc(safeSpreadsheetText(scope))}</t></is></c></row>`,
  );
  const headerCells = sec.columns
    .map(
      (c, ci) =>
        `<c r="${colLetters(ci)}4" t="inlineStr" s="1"><is><t>${xmlEsc(safeSpreadsheetText(c))}</t></is></c>`,
    )
    .join("");
  rowsXml.push(`<row r="4">${headerCells}</row>`);

  sec.rows.forEach((row, ri) => {
    const rNum = ri + 5;
    const cells = row
      .map((val, ci) => {
        const ref = `${colLetters(ci)}${rNum}`;
        if (typeof val === "number" && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(safeSpreadsheetText(val))}</t></is></c>`;
      })
      .join("");
    rowsXml.push(`<row r="${rNum}">${cells}</row>`);
  });

  const noteRow = sec.rows.length + 6;
  rowsXml.push(
    `<row r="${noteRow}"><c r="A${noteRow}" t="inlineStr"><is><t>${xmlEsc(safeSpreadsheetText(sec.note))}</t></is></c></row>`,
  );

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml.join("")}</sheetData>
</worksheet>`;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const len = f.data.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // store (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, len, true);
    lv.setUint32(22, len, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, len, true);
    cv.setUint32(24, len, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    locals.push(lfh, f.data);
    centrals.push(cdh);
    offset += lfh.length + len;
  }

  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const all = [...locals, ...centrals, eocd];
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
  let pos = 0;
  for (const a of all) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

export function buildReportXlsx(report: ReportResponse): {
  filename: string;
  bytes: Uint8Array;
} {
  const sections = exportSections(report);
  const sheetEntries = sections.map((s, i) => ({
    id: i + 1,
    name: s.title.slice(0, 31).replace(/[:\\/?*[\]]/g, " "),
    xml: buildWorksheetXml(s, report.scope),
  }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetEntries.map((s) => `<Override PartName="/xl/worksheets/sheet${s.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries.map((s) => `<sheet name="${xmlEsc(s.name)}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join("")}</sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetEntries.map((s) => `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join("")}
  <Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
</styleSheet>`;

  const files = [
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rootRels) },
    { name: "xl/workbook.xml", data: enc.encode(workbookXml) },
    { name: "xl/_rels/workbook.xml.rels", data: enc.encode(workbookRels) },
    { name: "xl/styles.xml", data: enc.encode(stylesXml) },
    ...sheetEntries.map((s) => ({
      name: `xl/worksheets/sheet${s.id}.xml`,
      data: enc.encode(s.xml),
    })),
  ];

  return {
    filename: `maharaja-${report.from || "start"}-${report.to || "latest"}.xlsx`,
    bytes: buildZip(files),
  };
}
