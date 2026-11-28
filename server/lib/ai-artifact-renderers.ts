export type CsvColumn = { key: string; label: string };
export type CsvDocument = { columns: CsvColumn[]; rows: Array<Record<string, unknown>> };
export type ArtifactDocument = {
  title?: string;
  columns: CsvColumn[];
  rows: Array<Record<string, unknown>>;
};

const MAX_COLUMNS = 100;
const MAX_ROWS = 10_000;
const MAX_CELL_LENGTH = 32_000;

function validateDocument(document: ArtifactDocument): void {
  if (!document || !Array.isArray(document.columns) || !Array.isArray(document.rows)) {
    throw new TypeError("Document must contain columns and rows arrays.");
  }
  if (document.columns.length === 0 || document.columns.length > MAX_COLUMNS) {
    throw new RangeError("Document must contain between 1 and 100 columns.");
  }
  if (document.rows.length > MAX_ROWS) throw new RangeError("Document cannot contain more than 10000 rows.");
  const keys = new Set<string>();
  for (const column of document.columns) {
    if (!column || typeof column.key !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(column.key)) {
      throw new TypeError("Column keys must be valid identifiers.");
    }
    if (keys.has(column.key)) throw new TypeError("Column keys must be unique.");
    keys.add(column.key);
    if (typeof column.label !== "string" || !column.label.trim() || column.label.length > 160) {
      throw new TypeError("Column labels must be non-empty and at most 160 characters.");
    }
  }
}

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const normalized = value.slice(0, MAX_CELL_LENGTH);
    return /^[\s]*[=+@\-\t\r]/.test(normalized) ? "'" + normalized : normalized;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  try { return JSON.stringify(value).slice(0, MAX_CELL_LENGTH); } catch { return ""; }
}

function escapeCell(value: unknown): string {
  const text = csvValue(value);
  return /[;"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** UTF-8 CSV with BOM, semicolon delimiter and spreadsheet formula-injection protection. */
export function renderCsv(document: CsvDocument): Uint8Array {
  validateDocument(document);
  const lines = [
    document.columns.map((column) => escapeCell(column.label)).join(";"),
    ...document.rows.map((row) => document.columns.map((column) => escapeCell(row?.[column.key])).join(";")),
  ];
  return new TextEncoder().encode("\uFEFF" + lines.join("\r\n") + "\r\n");
}

function xmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[character] ?? character);
}

function excelColumn(index: number): string {
  let result = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function excelCell(value: unknown, reference: string): string {
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${reference}"><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`;
  const text = value instanceof Date ? (Number.isNaN(value.getTime()) ? "" : value.toISOString())
    : value == null ? "" : typeof value === "string" ? value.slice(0, MAX_CELL_LENGTH) : JSON.stringify(value).slice(0, MAX_CELL_LENGTH);
  // Inline strings avoid shared-string tables and preserve literal text without formula execution.
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStored(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true); view.setUint16(8, 0, true);
    view.setUint32(14, crc, true); view.setUint32(18, data.length, true); view.setUint32(22, data.length, true);
    view.setUint16(26, name.length, true); header.set(name, 30);
    local.push(header, data);

    const directory = new Uint8Array(46 + name.length);
    const directoryView = new DataView(directory.buffer);
    directoryView.setUint32(0, 0x02014b50, true); directoryView.setUint16(4, 20, true);
    directoryView.setUint16(6, 20, true); directoryView.setUint16(8, 0x0800, true);
    directoryView.setUint16(10, 0, true); directoryView.setUint32(16, crc, true);
    directoryView.setUint32(20, data.length, true); directoryView.setUint32(24, data.length, true);
    directoryView.setUint16(28, name.length, true); directoryView.setUint32(42, offset, true);
    directory.set(name, 46); central.push(directory);
    offset += header.length + data.length;
  }
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true); endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const parts = [...local, ...central, end];
  const output = new Uint8Array(parts.reduce((sum, item) => sum + item.length, 0));
  let cursor = 0;
  for (const part of parts) { output.set(part, cursor); cursor += part.length; }
  return output;
}

/** Minimal standards-compliant XLSX workbook using inline strings and a stored ZIP container. */
export function renderXlsx(document: ArtifactDocument): Uint8Array {
  validateDocument(document);
  const rows = [document.columns.map((column) => column.label), ...document.rows.map((row) => document.columns.map((column) => row?.[column.key]))];
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => excelCell(value, excelColumn(columnIndex) + (rowIndex + 1))).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Relatório" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return zipStored([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbook },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/worksheets/sheet1.xml", content: sheet },
  ]);
}

function pdfText(value: unknown): string {
  const raw = value == null ? "" : typeof value === "string" ? value : String(value);
  return raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "?")
    .split(String.fromCharCode(92)).join(" ").split("(").join(" ").split(")").join(" ").slice(0, 1200);
}

function wrapPdfText(value: unknown, maxChars: number): string[] {
  const text = pdfText(value).trim();
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const chunks = word.match(new RegExp(".{1," + Math.max(8, maxChars) + "}", "g")) ?? [word];
    for (const chunk of chunks) {
      if (line && (line.length + chunk.length + 1) > maxChars) {
        lines.push(line);
        line = chunk;
      } else {
        line = line ? line + " " + chunk : chunk;
      }
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** Multi-page ClarithmIA report with wrapped analytical cells and repeating page headers. */
export function renderPdf(document: ArtifactDocument): Uint8Array {
  validateDocument(document);
  if (document.columns.length > 6) throw new RangeError("PDF export supports up to 6 columns.");
  const pageWidth = 595;
  const left = 48;
  const tableWidth = 499;
  const colWidth = tableWidth / document.columns.length;
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = 0;
  const startPage = () => {
    commands = ["0.10 0.17 0.22 rg", left + " 790 499 30 re f", "BT",
      "1 1 1 rg", "/F1 15 Tf", "1 0 0 1 60 800 Tm (" + pdfText(document.title || "ClarithmIA - Relatorio de feedback") + ") Tj",
      "0.15 0.22 0.27 rg", "/F1 8 Tf", "1 0 0 1 48 770 Tm (CLARITHMIA | INTELIGENCIA DE FEEDBACK) Tj",
      "0.38 0.45 0.50 rg", "/F1 7 Tf", "1 0 0 1 48 756 Tm (" +
        pdfText("Amostra recente | " + document.rows.length + " registros apresentados") + ") Tj",
      "0.08 0.13 0.17 rg"];
    y = 735;
    const headerHeight = 24;
    commands.push("ET", "0.82 0.89 0.92 rg", left + " " + (y - headerHeight + 5) + " " + tableWidth + " " + headerHeight + " re f", "BT",
      "0.10 0.18 0.22 rg", "/F1 8 Tf");
    document.columns.forEach((column, index) => {
      commands.push("1 0 0 1 " + (left + index * colWidth + 4) + " " + (y - 5) + " Tm (" + pdfText(column.label) + ") Tj");
    });
    y -= headerHeight;
    pages.push(commands);
  };
  startPage();
  document.rows.forEach((row, rowIndex) => {
    const cells = document.columns.map((column) => wrapPdfText(row?.[column.key], Math.floor((colWidth - 10) / 4.1)));
    const lineCount = Math.max(1, ...cells.map((lines) => lines.length));
    const rowHeight = Math.max(24, lineCount * 10 + 10);
    if (y - rowHeight < 72) {
      commands.push("ET");
      startPage();
    }
    const background = rowIndex % 2 === 0 ? "0.96 0.97 0.98 rg" : "1 1 1 rg";
    commands.push("ET", background, left + " " + (y - rowHeight + 5) + " " + tableWidth + " " + rowHeight + " re f", "BT",
      "0.14 0.19 0.23 rg", "/F1 7 Tf");
    cells.forEach((cellLines, columnIndex) => {
      cellLines.forEach((line, lineIndex) => {
        commands.push("1 0 0 1 " + (left + columnIndex * colWidth + 4) + " " + (y - 7 - lineIndex * 10) + " Tm (" + pdfText(line) + ") Tj");
      });
    });
    y -= rowHeight;
  });
  pages.forEach((page, index) => {
    page.push("ET", "0.45 0.54 0.60 RG", "48 52 m 547 52 l S", "BT", "0.35 0.42 0.47 rg", "/F1 7 Tf",
      "1 0 0 1 48 38 Tm (ClarithmIA | Relatorio baseado nas evidencias disponiveis) Tj",
      "1 0 0 1 500 38 Tm (" + (index + 1) + " / " + pages.length + ") Tj", "ET");
  });
  const encoder = new TextEncoder();
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects.push("<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pages.length + " >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  pages.forEach((page, index) => {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    const stream = page.join("\n");
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageWidth + " 842] /Resources << /Font << /F1 3 0 R >> >> /Contents " + contentId + " 0 R >>");
    objects.push("<< /Length " + encoder.encode(stream).length + " >>\nstream\n" + stream + "\nendstream");
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(encoder.encode(pdf).length);
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  });
  const xrefOffset = encoder.encode(pdf).length;
  pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach((offset) => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
  pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
  return encoder.encode(pdf);
}

export function renderArtifact(format: "csv" | "xlsx" | "pdf", document: ArtifactDocument): Uint8Array {
  if (format === "csv") return renderCsv(document);
  if (format === "xlsx") return renderXlsx(document);
  return renderPdf(document);
}
