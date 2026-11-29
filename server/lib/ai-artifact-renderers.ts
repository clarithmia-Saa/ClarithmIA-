export type CsvColumn = { key: string; label: string };
export type CsvDocument = { columns: CsvColumn[]; rows: Array<Record<string, unknown>>; delimiter?: ',' | ';' | '\\t'; includeBom?: boolean };
export type ArtifactDocument = {
  title?: string;
  columns: CsvColumn[];
  rows: Array<Record<string, unknown>>;
  summary?: string;
  generatedAt?: string;
  narrative?: string;
};

const MAX_COLUMNS = 250;
const MAX_ROWS = 50_000;
const MAX_CELL_LENGTH = 32_000;

function validateDocument(document: ArtifactDocument, format: 'csv' | 'xlsx' | 'pdf' = 'xlsx'): void {
  if (!document || !Array.isArray(document.columns) || !Array.isArray(document.rows)) {
    throw new TypeError("Document must contain columns and rows arrays.");
  }
  const columnLimit = format === 'pdf' ? 10 : format === 'xlsx' ? 250 : MAX_COLUMNS;
  const rowLimit = format === 'xlsx' ? 50_000 : format === 'csv' ? 50_000 : 20_000;
  if (document.columns.length === 0 || document.columns.length > columnLimit) {
    throw new RangeError(`Document must contain between 1 and ${columnLimit} columns for ${format.toUpperCase()}.`);
  }
  if (document.rows.length > rowLimit) throw new RangeError(`Document cannot contain more than ${rowLimit} rows for ${format.toUpperCase()}.`);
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

function escapeCell(value: unknown, delimiter: string): string {
  const text = csvValue(value);
  return (text.includes(delimiter) || /[;"\\r\\n]/.test(text)) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** UTF-8 CSV with BOM, semicolon delimiter and spreadsheet formula-injection protection. */
export function renderCsv(document: CsvDocument): Uint8Array {
  validateDocument(document, 'csv');
  const delimiter = document.delimiter ?? ';';
  const lines = [
    document.columns.map((column) => escapeCell(column.label, delimiter)).join(delimiter),
    ...document.rows.map((row) => document.columns.map((column) => escapeCell(row?.[column.key], delimiter)).join(delimiter)),
  ];
  return new TextEncoder().encode((document.includeBom === false ? '' : '\uFEFF') + lines.join("\r\n") + "\r\n");
}

function xmlEscape(value: string): string {
  const safe = value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
  return safe.replace(/[&<>"']/g, (character) => ({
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

function excelCell(value: unknown, reference: string, style = 0): string {
  const styleAttr = style ? ' s="' + style + '"' : '';
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${reference}"${styleAttr}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${reference}" t="b"${styleAttr}><v>${value ? 1 : 0}</v></c>`;
  const text = value instanceof Date ? (Number.isNaN(value.getTime()) ? "" : value.toISOString())
    : value == null ? "" : typeof value === "string" ? value.slice(0, MAX_CELL_LENGTH) : JSON.stringify(value).slice(0, MAX_CELL_LENGTH);
  return `<c r="${reference}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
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

/** Multi-sheet XLSX workbook with a styled overview, filterable data and frozen headers. */
export function renderXlsx(document: ArtifactDocument): Uint8Array {
  validateDocument(document, 'xlsx');
  const makeSheet = (rows: unknown[][], widths: number[], options: { header?: boolean; autoFilter?: boolean; wrap?: boolean } = {}) => {
    const { header = false, autoFilter = false, wrap = true } = options;
    const sheetRows = rows.map((row, rowIndex) => {
      const sectionHeading = typeof row[0] === "string" && /^(CLARITHMIA|DISTRIBUIÇÃO DE )/i.test(row[0]);
      const cells = row.map((value, columnIndex) => {
        const style = (header && rowIndex === 0) || sectionHeading ? 1 : (rowIndex > 0 && rowIndex % 2 === 0 ? 2 : (wrap ? 3 : 0));
        return excelCell(value, excelColumn(columnIndex) + (rowIndex + 1), style);
      }).join("");
      const estimatedLines = row.reduce<number>((max, value, index) => {
        const text = value == null ? "" : String(value);
        const width = Math.max(10, widths[index] ?? 18);
        return Math.max(max, text.split(/\\r?\\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / Math.max(8, width - 3))), 0));
      }, 1);
      const height = header && rowIndex === 0 ? 30 : Math.min(180, Math.max(22, estimatedLines * 15 + 8));
      return `<row r="${rowIndex + 1}" ht="${height}" customHeight="1">${cells}</row>`;
    }).join("");
    const cols = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.min(60, Math.max(10, width))}" customWidth="1"/>`).join("");
    const filter = autoFilter && rows.length > 1 ? `<autoFilter ref="A1:${excelColumn(widths.length - 1)}${rows.length}"/>` : "";
    const freeze = header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${freeze}<sheetFormatPr defaultRowHeight="22"/><cols>${cols}</cols><sheetData>${sheetRows}</sheetData>${filter}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/></worksheet>`;
  };

  const headers = document.columns.map((column) => column.label);
  const dataRows = document.rows.map((row) => document.columns.map((column) => row?.[column.key] ?? ""));
  const widths = document.columns.map((column) => {
    const key = (column.key + " " + column.label).toLowerCase();
    if (/summary|resumo|feedback|comment|coment|detail|detalh|text|texto/.test(key)) return 48;
    if (/date|data|period|per[ií]odo/.test(key)) return 24;
    if (/category|categoria|source|origem|channel|canal/.test(key)) return 19;
    if (/sentiment|sentimento|urgency|urg[eê]ncia|status/.test(key)) return 16;
    if (/id$/.test(key)) return 12;
    return Math.min(34, Math.max(16, column.label.length + 5));
  });
  const dataSheet = makeSheet([headers, ...dataRows], widths, { header: true, autoFilter: true });

  const findColumn = (terms: RegExp) => document.columns.find((column) => terms.test((column.key + " " + column.label).toLowerCase()));
  const sentimentColumn = findColumn(/sentiment|sentimento/);
  const categoryColumn = findColumn(/category|categoria/);
  const urgencyColumn = findColumn(/urgency|urg[eê]ncia/);
  const distribution = (column: CsvColumn | undefined) => {
    if (!column) return [] as Array<[string, number, string]>;
    const counts = new Map<string, number>();
    for (const row of document.rows) {
      const label = String(row?.[column.key] ?? "Não classificado").trim() || "Não classificado";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]) => [label, count, document.rows.length ? (count / document.rows.length * 100).toFixed(1) + "%" : "0%"]);
  };
  const overviewRows: unknown[][] = [
    ["CLARITHMIA | RELATÓRIO DE INTELIGÊNCIA", "", "", ""],
    ["Relatório", document.title || "Análise de feedbacks", "Gerado em", document.generatedAt || new Date().toISOString()],
    ["Registros exportados", document.rows.length, "Colunas de evidência", document.columns.length],
    ["Resumo executivo", document.summary || "Consulte a aba Análise para a interpretação completa."],
    ["DISTRIBUIÇÃO DE SENTIMENTO", "Quantidade", "% da amostra", ""],
    ...distribution(sentimentColumn),
    ["DISTRIBUIÇÃO DE CATEGORIAS", "Quantidade", "% da amostra", ""],
    ...distribution(categoryColumn),
    ["DISTRIBUIÇÃO DE URGÊNCIA", "Quantidade", "% da amostra", ""],
    ...distribution(urgencyColumn),
    ["Como usar", "A aba Dados contém todos os registros; a aba Análise preserva a interpretação e as recomendações da IA."]
  ];
  const overviewSheet = makeSheet(overviewRows, [30, 64, 22, 30], { wrap: true });

  const narrativeLines = (document.narrative || document.summary || "Análise narrativa não fornecida.")
    .replace(/\\r/g, "").split("\\n").map((line) => line.trim()).filter(Boolean)
    .map((line) => line.replace(/^#{1,6}\\s*/, "").replace(/^[-*]\\s+/, "• ").replace(/\\*\\*/g, "").replace(/\\*/g, ""));
  const analysisRows: unknown[][] = [["ANÁLISE E RECOMENDAÇÕES", ""]];
  narrativeLines.forEach((line) => analysisRows.push([line, ""]));
  const analysisSheet = makeSheet(analysisRows, [100, 12], { header: true, wrap: true });

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Visão geral" sheetId="1" r:id="rId1"/><sheet name="Análise" sheetId="2" r:id="rId2"/><sheet name="Dados" sheetId="3" r:id="rId3"/></sheets><calcPr calcId="191029"/></workbook>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><name val="Aptos"/><sz val="10"/></font><font><name val="Aptos Display"/><b/><color rgb="FFFFFFFF"/><sz val="11"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF173B46"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF1F3"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEBE8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD7E1E2"/></left><right style="thin"><color rgb="FFD7E1E2"/></right><top style="thin"><color rgb="FFD7E1E2"/></top><bottom style="thin"><color rgb="FFD7E1E2"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return zipStored([
    { name: "[Content_Types].xml", content: contentTypes }, { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbook }, { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: styles }, { name: "xl/worksheets/sheet1.xml", content: overviewSheet },
    { name: "xl/worksheets/sheet2.xml", content: analysisSheet }, { name: "xl/worksheets/sheet3.xml", content: dataSheet },
  ]);
}

function pdfText(value: unknown): string {
  const raw = (value == null ? "" : typeof value === "string" ? value : String(value)).slice(0, 1200);
  const cp1252: Record<string, number> = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
  let output = '';
  for (const character of raw) {
    const code = cp1252[character] ?? character.codePointAt(0)!;
    // CP1252 punctuation occupies byte values 0x80-0x9F; allow those only
    // when the character was explicitly mapped above. Reject actual controls.
    if (code < 32 || code > 255 || (code > 127 && code < 160 && cp1252[character] === undefined)) {
      output += '?';
      continue;
    }
    if (code === 40 || code === 41 || code === 92) output += '\\' + String.fromCharCode(code);
    else if (code > 126) output += '\\' + code.toString(8).padStart(3, '0');
    else output += String.fromCharCode(code);
  }
  return output;
}
function normalizePdfGlyphs(value: string): string {
  const replacements: Record<string, string> = {
    "😊": ":)", "😀": ":)", "😃": ":)", "😄": ":)", "😁": ":)", "🙂": ":)",
    "😉": ";)", "😍": "<3", "❤️": "<3", "❤": "<3", "👍": "[positivo]",
    "👎": "[negativo]", "👏": "[aplausos]", "🔥": "[destaque]", "🚀": "[avanço]",
    "📊": "[relatório]", "📈": "[crescimento]", "📉": "[queda]", "⚠️": "[atenção]",
    "⚠": "[atenção]", "✅": "[ok]", "❌": "[erro]", "💡": "[ideia]",
    "➡️": "->", "➡": "->", "→": "->", "←": "<-"
  };
  let output = value;
  for (const [glyph, replacement] of Object.entries(replacements)) output = output.split(glyph).join(replacement);
  return output.replace(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu, "[símbolo]")
    .replace(/[\u200B-\u200D\uFE0E\uFE0F]/g, "")
    .replace(/[\u202F\u00A0]/g, " ");
}

function wrapPdfText(value: unknown, maxChars: number): string[] {
  // Wrap Unicode source text first. WinAnsi encoding happens only when writing the PDF operator.
  const text = normalizePdfGlyphs(value == null ? "" : typeof value === "string" ? value : String(value))
    .replace(/\s+/g, " ").trim().slice(0, 1200);
  if (!text) return [""];
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const chunks = word.match(new RegExp(".{1," + Math.max(8, maxChars) + "}", "gu")) ?? [word];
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

/** Multi-page PDF report with valid byte offsets, WinAnsi text and a readable narrative section. */
export function renderPdf(document: ArtifactDocument): Uint8Array {
  validateDocument(document, 'pdf');
  // Always use A4 portrait. Wide datasets are fitted with semantic column widths
  // and wrapped cells instead of silently switching the report to landscape.
  const pageWidth = 595;
  const pageHeight = 842;
  const left = 38;
  const tableWidth = pageWidth - left * 2;
  const weights = document.columns.map((column) => {
    const label = (column.label + " " + column.key).toLowerCase();
    if (/resumo|feedback|coment|detalh|descri|exemplo|texto/.test(label)) return 3.4;
    if (/data|date|per[ií]odo|hor[aá]rio/.test(label)) return 1.75;
    if (/categoria|category|origem|source|canal|channel/.test(label)) return 1.25;
    if (/sentimento|sentiment|urg[eê]ncia|urgency|status|prioridade/.test(label)) return 1.05;
    if (/quantidade|percent|count|total|id/.test(label)) return 0.9;
    return 1.2;
  });
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  const columnWidths = weights.map((value) => tableWidth * value / totalWeight);
  const columnOffsets = columnWidths.map((_, index) => columnWidths.slice(0, index).reduce((sum, value) => sum + value, 0));
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = 0;
  let pageIndex = 0;

  const writeText = (x: number, baseline: number, value: unknown, size = 8, color = "0.14 0.19 0.23 rg") => {
    commands.push("BT", color, "/F1 " + size + " Tf", "1 0 0 1 " + x + " " + baseline + " Tm (" + pdfText(value) + ") Tj", "ET");
  };
  const newPage = (continuation = false) => {
    commands = [];
    const headerTop = pageHeight - 18;
    commands.push("0.10 0.17 0.22 rg", left + " " + (headerTop - 34) + " " + tableWidth + " 34 re f");
    writeText(left + 12, headerTop - 23, document.title || "ClarithmIA - Relatorio de feedback", 16, "1 1 1 rg");
    writeText(left, headerTop - 51, "CLARITHMIA | INTELIGENCIA DE FEEDBACK", 8.5, "0.15 0.22 0.27 rg");
    if (continuation) writeText(left, headerTop - 67, "Continuação do relatório", 8, "0.38 0.45 0.50 rg");
    y = continuation ? headerTop - 83 : headerTop - 67;
    pages.push(commands);
    pageIndex += 1;
  };
  const ensureSpace = (height: number) => {
    if (y - height < 66) newPage(true);
  };
  newPage();

  // Narrative is kept separate from the evidence table, so the PDF preserves the actual AI answer.
  const narrative = (document.narrative || "").replace(/\r/g, "").slice(0, 14000);
  if (narrative) {
    const narrativeLines = narrative.split("\n").flatMap((raw) => {
      const line = raw.trim().replace(/^#{1,4}\s*/, "").replace(/^\s*[-*]\s+/, "• ").replace(/\*\*/g, "").replace(/\*/g, "");
      return line ? wrapPdfText(line, Math.floor(tableWidth / 5.3)) : [""];
    });
    for (const line of narrativeLines) {
      if (!line) { y -= 5; continue; }
      ensureSpace(13);
      writeText(left, y, line, 10, "0.20 0.25 0.29 rg");
      y -= 13;
    }
    y -= 8;
  } else if (document.summary) {
    for (const line of wrapPdfText(document.summary, Math.floor(tableWidth / 5.3)).slice(0, 8)) {
      ensureSpace(15); writeText(left, y, line, 10, "0.34 0.40 0.45 rg"); y -= 13;
    }
    y -= 8;
  }

  writeText(left, y, "EVIDÊNCIAS E REGISTROS", 9, "0.10 0.18 0.22 rg");
  y -= 15;
  const headerHeight = 29;
  const drawHeader = () => {
    ensureSpace(headerHeight + 10);
    commands.push("0.82 0.89 0.92 rg", left + " " + (y - headerHeight + 5) + " " + tableWidth + " " + headerHeight + " re f");
    document.columns.forEach((column, index) => {
      const headerLines = wrapPdfText(column.label, Math.max(7, Math.floor(((columnWidths[index] ?? tableWidth / document.columns.length) - 8) / 4.2))).slice(0, 2);
      headerLines.forEach((line, lineIndex) => writeText(left + (columnOffsets[index] ?? 0) + 4, y - 7 - lineIndex * 9, line, 7, "0.10 0.18 0.22 rg"));
    });
    y -= headerHeight;
  };
  drawHeader();
  document.rows.forEach((row, rowIndex) => {
    const cells = document.columns.map((column, index) => wrapPdfText(row?.[column.key], Math.max(7, Math.floor(((columnWidths[index] ?? tableWidth / document.columns.length) - 9) / 4.15))));
    const lineCount = Math.max(1, ...cells.map((lines) => lines.length));
    const rowHeight = Math.max(29, lineCount * 11 + 13);
    if (y - rowHeight < 66) { newPage(true); drawHeader(); }
    commands.push(rowIndex % 2 === 0 ? "0.96 0.97 0.98 rg" : "1 1 1 rg",
      left + " " + (y - rowHeight + 4) + " " + tableWidth + " " + rowHeight + " re f");
    cells.forEach((cellLines, columnIndex) => cellLines.forEach((line, lineIndex) => {
      writeText(left + (columnOffsets[columnIndex] ?? 0) + 4, y - 9 - lineIndex * 11, line, 7);
    }));
    y -= rowHeight;
  });

  pages.forEach((page, index) => {
    // writeText appends to the active command buffer; point it at each page
    // before adding its footer (otherwise every footer lands on the last page).
    commands = page;
    page.push("0.45 0.54 0.60 RG", left + " 48 m " + (pageWidth - left) + " 48 l S");
    writeText(left, 33, "ClarithmIA | Relatório baseado nas evidências disponíveis", 7, "0.35 0.42 0.47 rg");
    writeText(pageWidth - left - 38, 33, (index + 1) + " / " + pages.length, 7, "0.35 0.42 0.47 rg");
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
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] /Resources << /Font << /F1 3 0 R >> >> /Contents " + contentId + " 0 R >>");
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
