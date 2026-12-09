import { renderPptx } from './ai-pptx-renderer.ts';
export type CsvColumn = { key: string; label: string };
export type CsvDocument = { columns: CsvColumn[]; rows: Array<Record<string, unknown>>; delimiter?: ',' | ';' | '\\t'; includeBom?: boolean; locale?: 'pt-BR' | 'en-US' | 'en-GB' };
export type ArtifactDocument = {
  title?: string;
  columns: CsvColumn[];
  rows: Array<Record<string, unknown>>;
  summary?: string;
  generatedAt?: string;
  narrative?: string;
  locale?: 'pt-BR' | 'en-US' | 'en-GB';
  sourceModule?: 'chat' | 'reports';
};

const MAX_COLUMNS = 250;
const MAX_ROWS = 50_000;
const MAX_CELL_LENGTH = 32_000;

function validateDocument(document: ArtifactDocument, format: 'csv' | 'xlsx' | 'pdf' = 'xlsx'): void {
  if (!document || !Array.isArray(document.columns) || !Array.isArray(document.rows)) {
    throw new TypeError("Document must contain columns and rows arrays.");
  }
  const columnLimit = format === 'pdf' ? 10 : format === 'xlsx' ? 250 : MAX_COLUMNS;
  const rowLimit = format === 'xlsx' || format === 'csv' ? MAX_ROWS : 20_000;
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
    if (value.length > MAX_CELL_LENGTH) throw new RangeError(`CSV cell exceeds the ${MAX_CELL_LENGTH} character safety limit.`);
    const normalized = value;
    return /^[\s]*[=+@\-\t\r]/.test(normalized) ? "'" + normalized : normalized;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== "string") return "";
    if (serialized.length > MAX_CELL_LENGTH) throw new RangeError(`CSV cell exceeds the ${MAX_CELL_LENGTH} character safety limit.`);
    return serialized;
  } catch (error) {
    if (error instanceof RangeError) throw error;
    return "";
  }
}

function escapeCell(value: unknown, delimiter: string): string {
  const text = csvValue(value);
  return (text.includes(delimiter) || text.includes(';') || text.includes('"') || text.includes('\r') || text.includes('\n')) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** UTF-8 CSV with BOM, RFC 4180-compatible comma delimiter by default and formula-injection protection. */
export function renderCsv(document: CsvDocument): Uint8Array {
  validateDocument(document, 'csv');
  const delimiter = document.delimiter ?? ',';
  const normalizeDate = (column: CsvColumn, value: unknown): unknown => {
    if (typeof value !== 'string' || !/(?:date|data|timestamp|created_at|received_at|period|per[ií]odo)/i.test(column.key + ' ' + column.label)) return value;
    const trimmed = value.trim();
    if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(trimmed)) return value;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  };
  const lines = [
    document.columns.map((column) => escapeCell(column.label, delimiter)).join(delimiter),
    ...document.rows.map((row) => document.columns.map((column) => escapeCell(normalizeDate(column, row?.[column.key]), delimiter)).join(delimiter)),
  ];
  return new TextEncoder().encode((document.includeBom === false ? '' : '\uFEFF') + lines.join("\r\n") + "\r\n");
}

function xmlEscape(value: string): string {
  const safe = Array.from(value).filter((character) => { const cp = character.codePointAt(0) ?? 0; return cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff); }).join("");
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
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return `<c r="${reference}" t="inlineStr"${styleAttr}><is><t></t></is></c>`;
    const excelSerial = value.getTime() / 86_400_000 + 25569;
    return `<c r="${reference}" s="${style || 8}"><v>${excelSerial}</v></c>`;
  }
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${reference}"${styleAttr}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${reference}" t="b"${styleAttr}><v>${value ? 1 : 0}</v></c>`;
  const serialized = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  const text = typeof serialized === "string" ? serialized : "";
  if (text.length > MAX_CELL_LENGTH) throw new RangeError(`XLSX cell exceeds the ${MAX_CELL_LENGTH} character safety limit.`);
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
/** Multi-sheet business workbook. Uses native XLSX structures and no paid service dependency. */
export function renderXlsx(document: ArtifactDocument): Uint8Array {
  validateDocument(document, 'xlsx');
  const makeSheet = (rows: unknown[][], widths: number[], options: { header?: boolean; autoFilter?: boolean; freeze?: boolean; percentColumns?: number[]; percentRowIndices?: number[]; sectionRows?: number[] } = {}) => {
    const { header = false, autoFilter = false, freeze = header, percentColumns = [], percentRowIndices = [], sectionRows = [] } = options;
    const sheetRows = rows.map((row, rowIndex) => {
      const section = (typeof row[0] === "string" && /^(CLARITHMIA|DISTRIBUIÇÃO DE |INDICADORES|METODOLOGIA|LEITURA EXECUTIVA)/i.test(row[0])) || sectionRows.includes(rowIndex);
      const cells = row.map((value, columnIndex) => {
        let style = (header && rowIndex === 0) || section ? 1 : (rowIndex > 0 && rowIndex % 2 === 0 ? 2 : 3);
        if (!(header && rowIndex === 0) && !section && value instanceof Date) style = 8;
        else if (!(header && rowIndex === 0) && !section && percentColumns.includes(columnIndex) && (percentRowIndices.length === 0 || percentRowIndices.includes(rowIndex)) && typeof value === "number") style = 5;
        else if (!(header && rowIndex === 0) && !section && typeof value === "number") style = 7;
        return excelCell(value, excelColumn(columnIndex) + (rowIndex + 1), style);
      }).join("");
      const estimatedLines = row.reduce<number>((max, value, index) => {
        const text = value == null ? "" : String(value);
        const width = Math.max(10, widths[index] ?? 18);
        return Math.max(max, text.split(/\r?\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / Math.max(8, width - 3))), 0));
      }, 1);
      const height = (header && rowIndex === 0) || section ? 30 : Math.max(24, estimatedLines * 16 + 8);
      // Excel caps row height at roughly 409 points. Never silently clip wrapped content.
      if (height > 400) throw new RangeError("XLSX row content exceeds the maximum readable row height; split the content into multiple rows or shorten it.");
      return `<row r="${rowIndex + 1}" ht="${height}" customHeight="1">${cells}</row>`;
    }).join("");
    const cols = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.min(60, Math.max(10, width))}" customWidth="1"/>`).join("");
    const filter = autoFilter && rows.length > 1 ? `<autoFilter ref="A1:${excelColumn(widths.length - 1)}${rows.length}"/>` : "";
    const freezeXml = '<sheetViews><sheetView workbookViewId="0" showGridLines="0">' + (freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '') + '</sheetView></sheetViews>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${freezeXml}<sheetFormatPr defaultRowHeight="22"/><cols>${cols}</cols><sheetData>${sheetRows}</sheetData>${filter}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/></worksheet>`;
  };

  const findColumn = (terms: RegExp) => document.columns.find((column) => terms.test((column.key + " " + column.label).toLowerCase()));
  const sentimentColumn = findColumn(/sentiment|sentimento/);
  const categoryColumn = findColumn(/category|categoria|topic|tema/);
  const urgencyColumn = findColumn(/urgency|urg[eê]ncia/);
  const sourceColumn = findColumn(/source|origem|channel|canal/);
  // QA rows remain visible in the raw-data sheet, but synthetic records must not
  // contaminate customer-feedback metrics. Require both an explicit QA source
  // and a textual synthetic/test marker to avoid excluding legitimate sources.
  const isSyntheticQaRow = (row: Record<string, unknown>) => {
    if (!sourceColumn || !/^qa$/i.test(String(row?.[sourceColumn.key] ?? "").trim())) return false;
    return document.columns.some((column) =>
      /summary|resumo|feedback|comment|coment|detail|detalh|description|descri|message|mensagem/i.test(column.key + " " + column.label)
      && /sint[eé]tico|synthetic|fixture|test record|registro de teste/i.test(String(row?.[column.key] ?? ""))
    );
  };
  const qaRows = document.rows.filter(isSyntheticQaRow);
  const analyticalRows = document.rows.filter((row) => !isSyntheticQaRow(row));
  const distribution = (column: CsvColumn | undefined) => {
    if (!column) return [] as Array<[string, number, number]>;
    const counts = new Map<string, number>();
    for (const row of analyticalRows) {
      const label = String(row?.[column.key] ?? "Não classificado").trim() || "Não classificado";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, count]): [string, number, number] => [label, count, analyticalRows.length ? count / analyticalRows.length : 0]);
  };
  const countLabel = (column: CsvColumn | undefined, expected: RegExp) => column
    ? analyticalRows.filter((row) => expected.test(String(row?.[column.key] ?? ""))).length : null;
  const negativeCount = countLabel(sentimentColumn, /negative|negativo/i);
  const positiveCount = countLabel(sentimentColumn, /positive|positivo/i);
  const highUrgency = countLabel(urgencyColumn, /high|critical|alta|cr[ií]tica/i);
  const chatProfile = document.sourceModule === "chat";
  // ReportsView sends an aggregate snapshot, not one row per feedback.
  const reportSnapshotProfile = document.sourceModule === "reports"
    && ["section", "indicator", "count", "percent", "details"].every((key) => document.columns.some((column) => column.key === key));
  const reportMetricRows = reportSnapshotProfile ? document.rows.map((row) => ({
    section: String(row.section ?? ""), indicator: String(row.indicator ?? ""),
    count: row.count, percent: row.percent, details: row.details,
  })) : [];
  const reportMetricValue = (section: RegExp, indicator: RegExp): number | null => {
    const match = reportMetricRows.find((row) => section.test(row.section) && indicator.test(row.indicator));
    if (!match) return null;
    const value = Number(match.count);
    return Number.isFinite(value) ? value : null;
  };
  const reportTotal = reportMetricValue(/^(?:indicadores|metrics)$/i, /^(?:total de feedbacks|total feedback)$/i);
  const reportDistribution = (section: RegExp): Array<[string, number, number]> => reportMetricRows
    .filter((row) => section.test(row.section))
    .map((row): [string, number, number] => {
      const count = Number(row.count);
      const safeCount = Number.isFinite(count) ? count : 0;
      const percentMatch = /^(-?\d+(?:[.,]\d+)?)\s*%$/.exec(String(row.percent ?? "").trim());
      const fraction = percentMatch ? Number((percentMatch[1] ?? "0").replace(",", ".")) / 100
        : reportTotal ? safeCount / reportTotal : 0;
      return [row.indicator || "Não classificado", safeCount, Number.isFinite(fraction) ? fraction : 0];
    })
    .filter((row: [string, number, number]) => row[1] > 0 || reportTotal === 0)
    .sort((a: [string, number, number], b: [string, number, number]) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const reportPositive = reportMetricValue(/^(?:sentimento|sentiment)$/i, /^(?:positivo|positive)$/i);
  const reportNegative = reportMetricValue(/^(?:sentimento|sentiment)$/i, /^(?:negativo|negative)$/i);
  const reportHighUrgency = reportMetricValue(/^(?:indicadores|metrics)$/i, /^(?:alta urgência|high urgency)$/i);
  const reportCritical = reportMetricValue(/^(?:indicadores|metrics)$/i, /^(?:críticos|critical)$/i);
  const overviewName = chatProfile ? "Síntese" : "Painel executivo";
  const analysisName = chatProfile ? "Resposta e evidências" : "Análise";
  const dataName = chatProfile ? "Dados de suporte" : "Dados";
  const methodologyName = "Metodologia";
  const generatedAt = document.generatedAt || new Date().toISOString();
  const generatedAtDate = new Date(generatedAt);
  const generatedAtValue: unknown = Number.isNaN(generatedAtDate.getTime()) ? generatedAt : generatedAtDate;
  const safeSummary = (document.summary || "Consulte a aba Análise para a interpretação completa.")
    .replace(/amostra completa.{0,80}workspace|100% dos dados|escopo completo foi confirmado/gi,
      "cobertura total do workspace não comprovada; consulte a metodologia");
  const overviewRows: unknown[][] = chatProfile ? [
    ["CLARITHMIA | SÍNTESE DA CONVERSA", "", "", "", ""],
    ["Material", document.title || "Entrega do Chat IA", "Gerado em", generatedAtValue, ""],
    ["RESUMO", safeSummary, "", "", ""],
    ["CONTEXTO DO MATERIAL", "Conteúdo estruturado conforme a solicitação do Chat IA. Consulte Resposta e evidências para a narrativa e Dados de suporte para os registros efetivamente utilizados.", "", "", ""],
    ["NAVEGAÇÃO", "Resposta e evidências: análise contextual | Dados de suporte: registros utilizados | Metodologia: escopo e limitações", "", "", ""],
  ] : reportSnapshotProfile ? [
    ["CLARITHMIA | PAINEL EXECUTIVO", "", "", "", ""],
    ["Relatório", document.title || "Relatório ClarithmIA", "Gerado em", generatedAtValue, ""],
    ["INDICADORES-CHAVE", "", "", "", ""],
    ["Feedbacks no período", reportTotal ?? "Não disponível", "Sentimento negativo", reportNegative ?? "Não disponível", "Urgência alta/crítica: " + (reportHighUrgency ?? "Não disponível")],
    ["Sentimento positivo", reportPositive ?? "Não disponível", "Casos críticos", reportCritical ?? "Não disponível", ""],
    ["Linhas de métricas exportadas", document.rows.length, "Registros individuais", "Não incluídos neste snapshot", ""],
    ["LEITURA EXECUTIVA", safeSummary, "", "", ""],
    ["DISTRIBUIÇÃO DE SENTIMENTO", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:sentimento|sentiment)$/i),
    ["DISTRIBUIÇÃO POR CANAL", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:canais|channels)$/i),
    ["DISTRIBUIÇÃO POR ORIGEM", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:origens|sources)$/i),
    ["DISTRIBUIÇÃO POR CATEGORIA", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:categorias|categories)$/i),
    ["TÓPICOS RECORRENTES", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:tópicos|topics)$/i),
    ["DISTRIBUIÇÃO DE URGÊNCIA", "Quantidade", "% da amostra", "", ""],
    ...reportDistribution(/^(?:urgência|urgency)$/i),
    ["NAVEGAÇÃO", "Análise: leitura do snapshot | Dados: indicadores agregados e filtros | Metodologia: escopo e limitações", "", "", ""],
  ] : [
    ["CLARITHMIA | PAINEL EXECUTIVO", "", "", "", ""],
    ["Relatório", document.title || "Análise de feedbacks", "Gerado em", generatedAtValue, ""],
    ["INDICADORES-CHAVE", "", "", "", ""],
    ["Feedbacks legítimos analisados", analyticalRows.length, "Sentimento negativo", negativeCount ?? "Não disponível", "Urgência alta/crítica: " + (highUrgency ?? "Não disponível")],
    ["Registros QA sintéticos excluídos das métricas", qaRows.length, "Sentimento positivo", positiveCount ?? "Não disponível", ""],
    ["Campos exportados", document.columns.length, "Registros preservados na aba Dados", document.rows.length, ""],
    ["LEITURA EXECUTIVA", safeSummary, "", "", ""],
    ["DISTRIBUIÇÃO DE SENTIMENTO", "Quantidade", "% da amostra", "", ""],
    ...distribution(sentimentColumn),
    ["DISTRIBUIÇÃO DE TEMAS/CATEGORIAS", "Quantidade", "% da amostra", "", ""],
    ...distribution(categoryColumn),
    ["DISTRIBUIÇÃO DE URGÊNCIA", "Quantidade", "% da amostra", "", ""],
    ...distribution(urgencyColumn),
    ["DISTRIBUIÇÃO POR ORIGEM", "Quantidade", "% da amostra", "", ""],
    ...distribution(sourceColumn),
    ["NAVEGAÇÃO", "Análise: conclusões e recomendações | Dados: registros filtráveis | Metodologia: escopo e limitações", "", "", ""],
  ];
  // Keep the full executive dashboard (including the four native charts) on one
  // printed page; Excel remains fully zoomable/editable on screen.
  const overviewPercentRows = new Set<number>();
  if (!chatProfile) {
    for (const heading of ["DISTRIBUIÇÃO DE SENTIMENTO", "DISTRIBUIÇÃO DE TEMAS/CATEGORIAS", "DISTRIBUIÇÃO POR CANAL", "DISTRIBUIÇÃO DE URGÊNCIA", "DISTRIBUIÇÃO POR ORIGEM"]) {
      const headingIndex = overviewRows.findIndex((row) => row[0] === heading);
      if (headingIndex < 0) continue;
      for (let rowIndex = headingIndex + 1; rowIndex < overviewRows.length; rowIndex++) {
        const row = overviewRows[rowIndex] ?? [];
        if (typeof row[0] === "string" && /^(?:DISTRIBUIÇÃO|NAVEGAÇÃO|LEITURA EXECUTIVA)/i.test(row[0])) break;
        if (typeof row[1] === "number" && typeof row[2] === "number") overviewPercentRows.add(rowIndex);
      }
    }
  }
  const overviewSheet = makeSheet(overviewRows, [34, 64, 24, 30, 34], {
    freeze: false, percentColumns: [2], percentRowIndices: [...overviewPercentRows],
  }).replace('fitToHeight="0"', 'fitToHeight="1"');

  const idColumn = document.columns.find((column) => /(^|[_. -])id($|[_. -])|identificador/i.test(column.key + " " + column.label));
  const recordById = new Map<string, Record<string, unknown>>();
  if (idColumn) {
    for (const row of document.rows) {
      const id = row?.[idColumn.key];
      if (id !== null && id !== undefined && String(id).trim()) recordById.set(String(id).trim(), row);
    }
  }
  const normalizeNarrativeDateRanges = (value: string) => value.replace(/(\d{2}\/\d{2}\/\d{4})\s*[–—-]\s*(\d{2}\/\d{2}\/\d{4})/g, (match, first: string, second: string) => {
    const parse = (date: string) => { const parts = date.split("/").map(Number); const day = parts[0] ?? 1; const month = parts[1] ?? 1; const year = parts[2] ?? 1970; return Date.UTC(year, month - 1, day); };
    return parse(first) > parse(second) ? second + " – " + first : first + " – " + second;
  });
  const rawNarrative = normalizeNarrativeDateRanges(document.narrative || document.summary || "Análise narrativa não fornecida.").replace(/\r/g, "");
  const narrativeLines = rawNarrative.split("\n");
  const filteredNarrativeLines: string[] = [];
  let skippingAuditNotes = false;
  for (const narrativeLine of narrativeLines) {
    const trimmedLine = narrativeLine.trim();
    if (/^(?:#{1,6}\s*)?(?:Auditoria Técnica e Visual do Arquivo Excel|Checklist rápido)\b/i.test(trimmedLine)) {
      skippingAuditNotes = true;
      continue;
    }
    if (skippingAuditNotes) {
      // Ignore audit/checklist commentary, but resume at real report structure.
      if (trimmedLine.startsWith("|") || /^#{1,6}\s+/.test(trimmedLine)) skippingAuditNotes = false;
      else continue;
    }
    filteredNarrativeLines.push(narrativeLine);
  }
  const narrative = filteredNarrativeLines.join("\n").trim()
    .split("\n")
    .map((line) => /amostra completa.{0,80}workspace|100% dos dados|escopo completo foi confirmado/i.test(line)
      ? "A amostra exportada contém " + analyticalRows.length + " feedbacks legítimos e " + qaRows.length + " registros QA sintéticos excluídos das métricas. A cobertura total do workspace não foi comprovada por este arquivo."
      : line)
    .join("\n")
    .replace(/^.*Apenas duas observa[cç][oõ]es positivas.*$/gim,
      "A narrativa informa duas observações positivas, mas a referência dos IDs está incompleta; consulte a aba Dados para validar os registros.")
    .replace(/\bR0?\d{1,4}\b/g, (reference) => recordById.has(reference) ? reference : "ID não identificado (referência " + reference + " não validada)");
  const analysisRows: unknown[][] = [];
  const analysisSectionRows = new Set<number>();
  const analysisPercentColumns = new Set<number>();
  const lines = narrative.split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = (lines[index] ?? "").trim();
    if (!line) { index++; continue; }
    if (line.startsWith("|")) {
      const table: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").trim().startsWith("|")) {
        const cells = (lines[index] ?? "").trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map((cell) => cell.trim().replace(/\*\*/g,"").replace(/^\s*`|`\s*$/g,""));
        if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) table.push(cells);
        index++;
      }
      if (table.length) {
        const width = Math.max(...table.map((row) => row.length));
        (table[0] ?? []).forEach((heading, columnIndex) => {
          if (/%|percent|porcentagem|\btaxa\b/i.test(heading)) analysisPercentColumns.add(columnIndex);
        });
        let skippedPlaceholder = false;
        const dateColumns = (table[0] ?? []).map((cell, columnIndex) =>
          /\b(data|date|timestamp|hor[aá]rio|criado em)\b/i.test(cell) ? columnIndex : -1
        ).filter((columnIndex) => columnIndex >= 0);
        const parseNarrativeDate = (value: string): Date | null => {
          const iso = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(value);
          if (iso) {
            const parsed = new Date(value);
            return Number.isNaN(parsed.getTime()) ? null : parsed;
          }
          const br = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
          if (!br) return null;
          const day = Number(br[1]), month = Number(br[2]), year = Number(br[3]);
          const hour = Number(br[4] ?? 0), minute = Number(br[5] ?? 0), second = Number(br[6] ?? 0);
          const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
          return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? parsed : null;
        };
        const bodyRows = table.slice(1).filter((row) => {
          const placeholder = row.every((cell) => /^(?:…|\.{3,}|\s*)$/.test(cell));
          if (placeholder) skippedPlaceholder = true;
          return !placeholder;
        });
        if (dateColumns.length && bodyRows.length > 1) {
          const dateColumn = dateColumns[0] ?? -1;
          const sortable = bodyRows.map((row) => ({ row, date: parseNarrativeDate(row[dateColumn] ?? "") }));
          if (sortable.every((item) => item.date !== null)) {
            sortable.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
            bodyRows.splice(0, bodyRows.length, ...sortable.map((item) => item.row));
          }
        }
        const orderedTable = [table[0] ?? [], ...bodyRows];
        orderedTable.forEach((row, rowIndex) => {
          const normalized = [...row, ...Array(Math.max(0, width - row.length)).fill("")].map((cell, columnIndex) => {
            if (rowIndex === 0) return cell;
            const heading = String(table[0]?.[columnIndex] ?? "").toLowerCase();
            // Parse percentages before evidence-field substitution to preserve numeric Excel cells.
            const percentage = /^(-?\d+(?:[.,]\d+)?)\s*%$/.exec(cell.trim());
            if (percentage) return Number((percentage[1] ?? "0").replace(",", ".")) / 100;
            const rowIdIndex = (table[0] ?? []).findIndex((value) => /\b(id|identificador)\b/i.test(value));
            const evidenceId = rowIdIndex >= 0 ? String(row[rowIdIndex] ?? "").trim() : "";
            const sourceRecord = evidenceId ? recordById.get(evidenceId) : undefined;
            const sourceField = /sentiment|sentimento/.test(heading) ? document.columns.find((column) => /sentiment|sentimento/i.test(column.key + " " + column.label))
              : /category|categoria/.test(heading) ? document.columns.find((column) => /category|categoria/i.test(column.key + " " + column.label))
                : /urgency|urg[eê]ncia/.test(heading) ? document.columns.find((column) => /urgency|urg[eê]ncia/i.test(column.key + " " + column.label)) : undefined;
            if (sourceRecord && sourceField) return String(sourceRecord[sourceField.key] ?? cell);
            if (/\b(id|identificador)\b/.test(heading)) return cell;
            if (dateColumns.includes(columnIndex)) return parseNarrativeDate(cell) ?? cell;
            if (/^-?\d+(?:[.,]\d+)?$/.test(cell)) return Number(cell.replace(",", "."));
            return cell;
          });
          analysisRows.push(normalized);
        });
        if (skippedPlaceholder) analysisRows.push(["Registros não detalhados nesta tabela permanecem disponíveis na aba Dados."]);
        analysisRows.push([]);
      }
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const boldHeading = /^\*\*(.{2,100})\*\*:?$/.exec(line);
    if (heading || boldHeading) {
      analysisSectionRows.add(analysisRows.length);
      analysisRows.push([((heading?.[2] ?? boldHeading?.[1]) || "").replace(/\*\*/g,"")]);
    }
    else {
      const bullet = /^[-*•]\s+(.+)$/.exec(line);
      const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
      const text = (bullet?.[1] ?? numbered?.[1] ?? line).replace(/\*\*/g,"").replace(/\*/g,"");
      analysisRows.push([bullet ? "• " + text : numbered ? line : text]);
    }
    index++;
  }
  if (reportSnapshotProfile) {
    analysisRows.splice(0, analysisRows.length);
    analysisSectionRows.clear();
    analysisPercentColumns.clear();
    const addAnalysisSection = (label: string) => {
      analysisSectionRows.add(analysisRows.length);
      analysisRows.push([label]);
    };
    addAnalysisSection("RESUMO EXECUTIVO");
    analysisRows.push([safeSummary]);
    addAnalysisSection("PERÍODO E FILTROS");
    for (const row of reportMetricRows.filter((item) => /^(?:período|period|filtros|filters)$/i.test(item.section))) {
      analysisRows.push([row.section, row.indicator, row.details ?? ""]);
    }
    addAnalysisSection("INDICADORES E DISTRIBUIÇÕES");
    for (const row of reportMetricRows.filter((item) => /^(?:indicadores|metrics|sentimento|sentiment|canais|channels|urgência|urgency)$/i.test(item.section))) {
      analysisRows.push([row.section, row.indicator, row.count ?? "", row.percent ?? "", row.details ?? ""]);
    }
    analysisPercentColumns.add(3);
    addAnalysisSection("INTERPRETAÇÃO E LIMITAÇÕES");
    analysisRows.push(["A aba Dados contém um snapshot agregado de indicadores do Reports, não registros individuais de feedback."]);
    analysisRows.push(["As métricas refletem o período e os filtros exibidos no relatório; não representam cobertura além da consulta carregada."]);
  }
  if (!analysisRows.length) analysisRows.push(["Análise narrativa não fornecida."]);
  for (const row of analysisRows) {
    row.forEach((cell, columnIndex) => {
      if (typeof cell === "string" && /%|percent|porcentagem/i.test(cell)) analysisPercentColumns.add(columnIndex);
    });
  }
  const analysisWidth = Math.min(8, Math.max(1, ...analysisRows.map((row) => row.length)));
  const analysisSheet = makeSheet(analysisRows, Array.from({ length: analysisWidth }, (_, columnIndex) => columnIndex === 0 ? 64 : 28), { header: false, freeze: false, percentColumns: [...analysisPercentColumns], sectionRows: [...analysisSectionRows] });
  // Native Excel charts are embedded in the executive dashboard and read the same
  // distribution cells shown to the user (no external BI service required).
  const chartSpecs = (reportSnapshotProfile ? [
    { title: "Distribuição de sentimento", heading: "DISTRIBUIÇÃO DE SENTIMENTO", anchor: "" },
    { title: "Distribuição por canal", heading: "DISTRIBUIÇÃO POR CANAL", anchor: "" },
    { title: "Distribuição por origem", heading: "DISTRIBUIÇÃO POR ORIGEM", anchor: "" },
    { title: "Distribuição por categoria", heading: "DISTRIBUIÇÃO POR CATEGORIA", anchor: "" },
    { title: "Tópicos recorrentes", heading: "TÓPICOS RECORRENTES", anchor: "" },
    { title: "Distribuição de urgência", heading: "DISTRIBUIÇÃO DE URGÊNCIA", anchor: "" },
  ] : [
    { title: "Distribuição de sentimento", heading: "DISTRIBUIÇÃO DE SENTIMENTO", anchor: "" },
    { title: "Distribuição por categoria", heading: "DISTRIBUIÇÃO DE TEMAS/CATEGORIAS", anchor: "" },
    { title: "Distribuição de urgência", heading: "DISTRIBUIÇÃO DE URGÊNCIA", anchor: "" },
    { title: "Distribuição por origem", heading: "DISTRIBUIÇÃO POR ORIGEM", anchor: "" },
  ]).map((spec, index) => {
    const chartStartRow = overviewRows.length + 2;
    const headingIndex = overviewRows.findIndex((row) => row[0] === spec.heading);
    const firstDataRow = headingIndex + 3;
    const distributionColumn = spec.heading.includes("SENTIMENTO") ? sentimentColumn
      : spec.heading.includes("CATEGORIA") || spec.heading.includes("TÓPICOS") ? categoryColumn
        : spec.heading.includes("CANAL") ? sourceColumn
          : spec.heading.includes("ORIGEM") ? sourceColumn : urgencyColumn;
    let distributionRows: Array<[string, number, number]> = [];
    if (headingIndex >= 0) {
      if (!reportSnapshotProfile) {
        distributionRows = distribution(distributionColumn);
      } else if (spec.heading.includes("SENTIMENTO")) {
        distributionRows = reportDistribution(/^(?:sentimento|sentiment)$/i);
      } else if (spec.heading.includes("CANAL")) {
        distributionRows = reportDistribution(/^(?:canais|channels)$/i);
      } else if (spec.heading.includes("ORIGEM")) {
        distributionRows = reportDistribution(/^(?:origens|sources)$/i);
      } else if (spec.heading.includes("CATEGORIA")) {
        distributionRows = reportDistribution(/^(?:categorias|categories)$/i);
      } else if (spec.heading.includes("TÓPICOS")) {
        distributionRows = reportDistribution(/^(?:tópicos|topics)$/i);
      } else {
        distributionRows = reportDistribution(/^(?:urgência|urgency)$/i);
      }
    }
    if (!distributionRows.length) return null;
    const lastDataRow = firstDataRow + distributionRows.length - 1;
    const barChart = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:lang val="pt-BR"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr/><a:r><a:rPr lang="pt-BR" sz="1400" b="1"/><a:t>${spec.title}</a:t></a:r><a:endParaRPr lang="pt-BR"/></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:plotArea><c:layout/><c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Quantidade</c:v></c:tx><c:cat><c:strRef><c:f>'${overviewName}'!$A${firstDataRow}:$A${lastDataRow}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'${overviewName}'!$B${firstDataRow}:$B${lastDataRow}</c:f></c:numRef></c:val></c:ser><c:dLbls><c:showVal val="1"/></c:dLbls><c:gapWidth val="65"/><c:axId val="123456"/><c:axId val="123457"/></c:barChart><c:catAx><c:axId val="123456"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:tickLblPos val="nextTo"/><c:crossAx val="123457"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="123457"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorGridlines/><c:numFmt formatCode="0" sourceLinked="1"/><c:tickLblPos val="nextTo"/><c:crossAx val="123456"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:printSettings><c:headerFooter/><c:pageMargins b="0.75" l="0.7" r="0.7" t="0.75" header="0.3" footer="0.3"/><c:pageSetup/></c:printSettings></c:chartSpace>`;
    const chart = spec.heading.includes("SENTIMENTO")
      ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:lang val="pt-BR"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr/><a:r><a:rPr lang="pt-BR" sz="1400" b="1"/><a:t>${spec.title}</a:t></a:r><a:endParaRPr lang="pt-BR"/></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:plotArea><c:layout/><c:doughnutChart><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:strRef><c:f>'${overviewName}'!$A${firstDataRow}:$A${lastDataRow}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'${overviewName}'!$B${firstDataRow}:$B${lastDataRow}</c:f></c:numRef></c:val></c:ser><c:dLbls><c:showPercent val="1"/><c:showVal val="1"/><c:showCatName val="1"/></c:dLbls><c:firstSliceAng val="270"/><c:holeSize val="64"/></c:doughnutChart></c:plotArea><c:legend><c:legendPos val="r"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
      : barChart;
    const columnStart = index % 2 === 1 ? 8 : 0;
    const rowStart = chartStartRow + Math.floor(index / 2) * 9;
    const anchor = `<xdr:from><xdr:col>${columnStart}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${rowStart}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${columnStart + 7}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${rowStart + 8}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`;
    return { ...spec, anchor, chart };
  }).filter((item): item is { title: string; heading: string; anchor: string; chart: string } => item !== null);
  const dashboardDrawing = chartSpecs.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${chartSpecs.map((spec, index) => `<xdr:twoCellAnchor>${spec.anchor}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${index + 2}" name="Chart ${index + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${index + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("")}</xdr:wsDr>` : "";
  const drawingRels = chartSpecs.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${chartSpecs.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${index + 1}.xml"/>`).join("")}</Relationships>` : "";
  const dashboardWithDrawing = chartSpecs.length ? overviewSheet.replace('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">').replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>') : overviewSheet;


  const headerCounts = new Map<string, number>();
  const headers = reportSnapshotProfile ? document.columns.map((column) => column.label.trim() || column.key) : [
    ...document.columns.map((column) => {
      const base = column.label.trim() || column.key;
      const count = (headerCounts.get(base) ?? 0) + 1;
      headerCounts.set(base, count);
      return count === 1 ? base : base + " (" + count + ")";
    }),
    "Classificação do registro",
  ];
  const dataRows = document.rows.map((row) => {
    const values = document.columns.map((column) => {
      const value = row?.[column.key] ?? "";
      const isDateColumn = /date|data|created_at|received_at|timestamp|per[ií]odo/i.test(column.key + " " + column.label);
      if (isDateColumn && typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) {
        const parsed = new Date(value);
        if (!Number.isNaN(parsed.getTime())) return parsed;
      }
      return value;
    });
    return reportSnapshotProfile ? values : [...values, isSyntheticQaRow(row) ? "QA sintético — fora das métricas" : "Feedback incluído nas métricas"];
  });
  const widths = document.columns.map((column) => {
    const key = (column.key + " " + column.label).toLowerCase();
    if (/summary|resumo|feedback|comment|coment|detail|detalh|text|texto/.test(key)) return 48;
    if (/date|data|period|per[ií]odo/.test(key)) return 22;
    if (/category|categoria|source|origem|channel|canal|topic|tema/.test(key)) return 20;
    if (/sentiment|sentimento|urgency|urg[eê]ncia|status/.test(key)) return 17;
    if (/id$/.test(key)) return 12;
    return Math.min(34, Math.max(16, column.label.length + 5));
  });
  const dataSheetBase = makeSheet([headers, ...dataRows], reportSnapshotProfile ? widths : [...widths, 34], { header: true });
  const dataLastRow = Math.max(1, dataRows.length + 1);
  const dataLastColumn = excelColumn(headers.length - 1);
  const sentimentDataIndex = document.columns.findIndex((column) => /sentiment|sentimento/i.test(column.key + ' ' + column.label));
  const sentimentRange = sentimentDataIndex >= 0 && dataRows.length ? excelColumn(sentimentDataIndex) + '2:' + excelColumn(sentimentDataIndex) + dataLastRow : '';
  const sentimentFormatting = sentimentRange ? '<conditionalFormatting sqref="' + sentimentRange + '">' + [
    { text: 'Positivo', dxf: 0 }, { text: 'Positive', dxf: 0 }, { text: 'Neutro', dxf: 1 }, { text: 'Neutral', dxf: 1 }, { text: 'Negativo', dxf: 2 }, { text: 'Negative', dxf: 2 }, { text: 'Misto', dxf: 3 }, { text: 'Mixed', dxf: 3 },
  ].map((rule, index) => '<cfRule type="containsText" dxfId="' + rule.dxf + '" priority="' + (index + 1) + '" operator="containsText" text="' + rule.text + '"><formula>NOT(ISERROR(SEARCH("' + rule.text + '",' + excelColumn(sentimentDataIndex) + '2)))</formula></cfRule>').join('') + '</conditionalFormatting>' : '';
  const dataSheet = dataSheetBase
    .replace('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">')
    // OOXML worksheet children are ordered: conditionalFormatting must precede
    // pageMargins/pageSetup; tableParts belongs near the end, after page setup.
    .replace('<pageMargins', sentimentFormatting + '<pageMargins')
    .replace('</worksheet>', '<tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>');
  const dataTableName = reportSnapshotProfile ? "ReportSnapshot" : "FeedbackData";
  const dataTable = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="${dataTableName}" displayName="${dataTableName}" ref="A1:${dataLastColumn}${dataLastRow}" totalsRowShown="0"><autoFilter ref="A1:${dataLastColumn}${dataLastRow}"/><tableColumns count="${headers.length}">${headers.map((header, index) => `<tableColumn id="${index + 1}" name="${xmlEscape(header)}"/>`).join("")}</tableColumns><tableStyleInfo name="TableStyleLight1" showFirstColumn="0" showLastColumn="0" showRowStripes="0" showColumnStripes="0"/></table>`;
  const dataSheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>`;

  const methodologyRows: unknown[][] = reportSnapshotProfile ? [
    ["METODOLOGIA E CONFIABILIDADE"],
    ["Feedbacks no período", reportTotal ?? "Não disponível"],
    ["Linhas do snapshot na aba Dados", document.rows.length],
    ["Tipo de conteúdo", "Indicadores agregados do módulo Reports; não são registros individuais de feedback."],
    ["Data de geração", generatedAtValue],
    ["Escopo", safeSummary],
    ["Interpretação", "Cards, distribuições e tendências representam o snapshot de métricas retornado pela mesma consulta do Reports."],
    ["Limitação", "Este arquivo não contém os textos nem os registros individuais de feedback. A aba Dados preserva somente os indicadores agregados exportados."],
    ["Filtros", "Período, fuso horário, origem, canal, sentimento e categoria são preservados na aba Dados quando disponíveis."],
    ["Atualização", "O arquivo é uma fotografia dos dados no momento da geração; não possui atualização automática do workspace."],
  ] : [
    ["METODOLOGIA E CONFIABILIDADE"],
    ["Registros preservados na aba Dados", document.rows.length],
    ["Feedbacks legítimos nas métricas", analyticalRows.length],
    ["Registros QA sintéticos fora das métricas", qaRows.length],
    ["Colunas originais exportadas", document.columns.length],
    ["Data de geração", generatedAtValue],
    ["Escopo", safeSummary],
    ["Interpretação", "Indicadores e distribuições são calculados diretamente sobre as linhas exportadas."],
    ["Limitação", "A quantidade exportada representa somente os registros incluídos nesta consulta; não comprova o total do workspace nem cobertura de 100%."],
    ["Tratamento de QA", "Registros com origem QA e marcador textual explícito de conteúdo sintético/teste permanecem na aba Dados, identificados como QA, mas são excluídos dos indicadores e distribuições de feedback legítimo."],
    ["Power BI", "Estrutura inspirada em práticas de BI: indicadores, dimensões, distribuições e exploração da base. Não requer Power BI Service, licença ou conexão externa."],
    ["Atualização", "O arquivo é uma fotografia dos dados no momento da geração; não possui atualização automática do workspace."],
  ];
  const methodologySheet = makeSheet(methodologyRows, [30, 110], { freeze: false });

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${overviewName}" sheetId="1" r:id="rId1"/><sheet name="${analysisName}" sheetId="2" r:id="rId2"/><sheet name="${dataName}" sheetId="3" r:id="rId3"/><sheet name="${methodologyName}" sheetId="4" r:id="rId4"/></sheets><calcPr calcId="191029"/></workbook>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts><fonts count="2"><font><name val="Aptos"/><sz val="10"/><color rgb="FF263238"/></font><font><name val="Aptos Display"/><b/><color rgb="FFFFFFFF"/><sz val="11"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF173B46"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF1F3"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCEBE8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD7E1E2"/></left><right style="thin"><color rgb="FFD7E1E2"/></right><top style="thin"><color rgb="FFD7E1E2"/></top><bottom style="thin"><color rgb="FFD7E1E2"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="14" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf><xf numFmtId="10" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="4"><dxf><font><color rgb="FF176B45"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFE4F3EC"/></patternFill></fill></dxf><dxf><font><color rgb="FF52616A"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFF0F2F3"/></patternFill></fill></dxf><dxf><font><color rgb="FFB33A32"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFBE9E7"/></patternFill></fill></dxf><dxf><font><color rgb="FF8A5A12"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2D9"/></patternFill></fill></dxf></dxfs></styleSheet>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${chartSpecs.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ""}<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>${[1,2,3,4].map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}${chartSpecs.map((_, index) => `<Override PartName="/xl/charts/chart${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join("")}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1,2,3,4].map((n) => `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const sheet1Rels = chartSpecs.length ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>` : "";
  return zipStored([
    { name: "[Content_Types].xml", content: contentTypes }, { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbook }, { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: styles },
    { name: "xl/worksheets/sheet1.xml", content: dashboardWithDrawing },
    { name: "xl/worksheets/sheet2.xml", content: analysisSheet },
    { name: "xl/worksheets/sheet3.xml", content: dataSheet },
    { name: "xl/worksheets/_rels/sheet3.xml.rels", content: dataSheetRels },
    { name: "xl/tables/table1.xml", content: dataTable },
    { name: "xl/worksheets/sheet4.xml", content: methodologySheet },
    ...(chartSpecs.length ? [
      { name: "xl/worksheets/_rels/sheet1.xml.rels", content: sheet1Rels },
      { name: "xl/drawings/drawing1.xml", content: dashboardDrawing },
      { name: "xl/drawings/_rels/drawing1.xml.rels", content: drawingRels },
      ...chartSpecs.map((spec, index) => ({ name: `xl/charts/chart${index + 1}.xml`, content: spec.chart })),
    ] : []),
  ]);
}

function pdfText(value: unknown): string {
  const raw = value == null ? "" : typeof value === "string" ? value : String(value);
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
  return value
    // Reports are formal documents: remove pictograms and emoticons instead of
    // replacing them with text that can leak into metrics or break WinAnsi fonts.
    .replace(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\u{1F3FB}-\u{1F3FF})*/gu, "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/(?:^|\s)(?:[:;=8xX][-^']?[)(/\\DPp]|<3)(?=\s|$)/g, " ")
    .replace(/\(\s*[?¿≈~]\s*(\d+(?:[.,]\d+)?)\s*%\s*\)/g, "($1%)")
    .replace(/(?<![\w\d])≈\s*(\d+(?:[.,]\d+)?)\s*%/g, "$1%")
    .replace(/(?<![\w\d])\?\s+(\d+(?:[.,]\d+)?)\s*%(?!\w)/g, "$1%")
    .replace(/(?<!\d)\s+(\d+(?:[.,]\d+)?)\s+%/g, " $1%")
    .replace(/\u200B|\u200C|\u200D|\uFE0E|\uFE0F/g, "")
    .replace(/[\u202F\u00A0]/g, " ")
    // Normalize Unicode hyphens that Helvetica/WinAnsi cannot encode.
    .replace(/[\u2010-\u2014\u2212\u2011]/g, "-")
    .replace(/\u00AD/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

function wrapPdfText(value: unknown, maxChars: number): string[] {
  // Wrap Unicode source text first. WinAnsi encoding happens only when writing the PDF operator.
  const text = normalizePdfGlyphs(value == null ? "" : typeof value === "string" ? value : String(value))
    .replace(/\s+/g, " ").trim();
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

/** Multi-page A4 PDF report with Markdown-aware narrative layout and readable typography. */
export function renderPdf(document: ArtifactDocument): Uint8Array {
  validateDocument(document, 'pdf');
  const pageWidth=595,pageHeight=842,left=42,right=42,tableWidth=pageWidth-left-right;
  const weights=document.columns.map((column)=>{
    const label=(column.label+" "+column.key).toLowerCase();
    if(/resumo|feedback|coment|detalh|descri|exemplo|texto/.test(label)) return 3.4;
    if(/data|date|per[ií]odo|hor[aá]rio/.test(label)) return 1.8;
    if(/categoria|category|origem|source|canal|channel/.test(label)) return 1.35;
    if(/sentimento|sentiment/.test(label)) return 1.45;
    if(/urg[eê]ncia|urgency|status|prioridade/.test(label)) return 1.25;
    if(/quantidade|percent|count|total|id/.test(label)) return 0.9;
    return 1.2;
  });
  const totalWeight=weights.reduce((sum,value)=>sum+value,0);
  const columnWidths=weights.map(value=>tableWidth*value/totalWeight);
  const columnOffsets=columnWidths.map((_,index)=>columnWidths.slice(0,index).reduce((sum,value)=>sum+value,0));
  const pages:string[][]=[]; let commands:string[]=[]; let y=0;
  const writeText=(x:number,baseline:number,value:unknown,size=11.5,color="0.14 0.19 0.23 rg",bold=false)=>{
    commands.push("BT",color,bold?"/F2 "+size+" Tf":"/F1 "+size+" Tf","1 0 0 1 "+x+" "+baseline+" Tm ("+pdfText(value)+") Tj","ET");
  };
  const rect=(x:number,top:number,width:number,height:number,color:string)=>commands.push(color,x+" "+(top-height)+" "+width+" "+height+" re f");
  const newPage=(continuation=false)=>{
    commands=[];const top=pageHeight-24;
    if(!continuation){
      rect(left,top,tableWidth,58,"0.10 0.17 0.22 rg");
      const titleLines=wrapPdfText(document.title||"ClarithmIA | Relatório de feedback",Math.floor((tableWidth-28)/13));
      if (titleLines.length > 2) throw new RangeError("PDF title is too long to fit safely in the title area.");
      titleLines.forEach((line,index)=>writeText(left+14,top-25-index*27,line,25,"1 1 1 rg",true));
      writeText(left,top-78,"CLARITHMIA  |  INTELIGÊNCIA DE FEEDBACK",10,"0.15 0.22 0.27 rg",true);
      y=top-101;
    }else{
      writeText(left,top-9,"CLARITHMIA  |  INTELIGÊNCIA DE FEEDBACK",9.5,"0.15 0.22 0.27 rg",true);
      writeText(left,top-25,"Continuação do relatório",9,"0.38 0.45 0.50 rg");
      y=top-48;
    }
    pages.push(commands);
  };
  const ensure=(height:number)=>{if(y-height<66)newPage(true);};
  const paragraph=(value:string,opt:{size?:number;color?:string;bold?:boolean;indent?:number;gap?:number;leading?:number}={})=>{
    const size=opt.size??13,leading=opt.leading??size*1.45,indent=opt.indent??0;
    const lines=wrapPdfText(value,Math.max(18,Math.floor((tableWidth-indent)/(size*0.50))));
    for (const line of lines) {
      ensure(leading);
      writeText(left+indent,y,line,size,opt.color??"0.20 0.25 0.29 rg",opt.bold??false);
      y-=leading;
    }
    y-=opt.gap??5;
  };
  const heading=(value:string,level:number)=>{
    const size=level<=2?18:15.5,leading=size*1.35;
    const wrapped=wrapPdfText(value,Math.max(18,Math.floor((tableWidth-20)/(size*0.52))));
    const keepWithNext = 100;
    const headingHeight = wrapped.length * leading + 19;
    if (headingHeight + keepWithNext > pageHeight - 130) {
      throw new RangeError("PDF heading is too long to fit safely on a page; shorten it or convert it to paragraph text.");
    }
    ensure(headingHeight+keepWithNext);y-=level===1?5:2;
    rect(left,y+8,3,Math.max(size+4,wrapped.length*leading),"0.12 0.43 0.48 rg");
    wrapped.forEach((line,index)=>{writeText(left+10,y-index*leading,line,size,"0.10 0.22 0.27 rg",true);});
    y-=wrapped.length*leading+9;
  };
  const clean=(value:string)=>normalizePdfGlyphs(value.replace(/<br\s*\/?>/gi," ")
    .replace(/<\/?(?:strong|b|em|i|u|code|span)[^>]*>/gi,"")
    .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">")
    .replace(/&quot;/gi,'"').replace(/&#39;/g,"'")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g,"$1").replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,"$1 ($2)")
    .replace(/\*\*(.*?)\*\*/g,"$1").replace(/__(.*?)__/g,"$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g,"$1").replace(/_([^_]+)_/g,"$1")
    .replace(/\x60/g,"").replace(/<[^>]+>/g,"").trim());
  const tableRow=(line:string)=>line.trim().replace(/^\|/,"").replace(/\|$/,"").split(/(?<!\\)\|/).map(cell=>clean(cell.trim()));
  const markdownTable=(input:string[][])=>{
    const rows=input.filter(row=>!row.every(cell=>/^:?-{3,}:?$/.test(cell)));if(rows.length>60)throw new RangeError("PDF Markdown tables cannot exceed 60 rows per table; split the table into sections before export.");if(!rows.length)return;
    const cols=Math.max(1,...rows.map(row=>row.length)),widths=Array.from({length:cols},()=>tableWidth/cols);
    const measureRow=(cells:string[])=>{
      const wrapped=Array.from({length:cols},(_,i)=>wrapPdfText(cells[i]??"",Math.max(4,Math.floor(((widths[i] ?? tableWidth/cols)-10)/5.8))));
      const height=Math.max(32,Math.max(...wrapped.map(lines=>lines.length))*15+14);
      if(height>pageHeight-130)throw new RangeError("A PDF Markdown table row is too tall to fit on one page; split or shorten the source row before export.");
      return {wrapped,height};
    };
    const draw=(cells:string[],isHeader:boolean)=>{
      const {wrapped,height}=measureRow(cells);
      ensure(height+2);
      rect(left,y+5,tableWidth,height,isHeader?"0.10 0.25 0.30 rg":"0.94 0.96 0.97 rg");
      let x=left;wrapped.forEach((lines,i)=>{lines.forEach((line,j)=>writeText(x+5,y-10-j*15,line,10.5,isHeader?"1 1 1 rg":"0.17 0.22 0.25 rg",isHeader));
        if(i>0)commands.push("0.78 0.83 0.85 RG",x+" "+(y-height+5)+" m "+x+" "+(y+5)+" l S");x+=(widths[i] ?? tableWidth/cols);});
      y-=height+2;
    };
    const tableHeader=rows[0] ?? [];
    const headerHeight=measureRow(tableHeader).height;
    draw(tableHeader,true);
    rows.slice(1).forEach(row=>{
      const rowHeight=measureRow(row).height;
      if(y-rowHeight-2<66){
        if(headerHeight+rowHeight+4>pageHeight-138)throw new RangeError("A PDF Markdown table header and row cannot fit together on a page; split or shorten the source content.");
        newPage(true);
        draw(tableHeader,true);
      }
      draw(row,false);
    });
    y-=7;
  };
  newPage();
  const narrativeSource=(document.narrative||document.summary||"").replace(/\r/g,"");
  if (narrativeSource.length > MAX_CELL_LENGTH) throw new RangeError(`PDF narrative exceeds the ${MAX_CELL_LENGTH} character safety limit.`);
  const narrative=narrativeSource.replace(/<br\s*\/?>/gi,"\n");
  if(narrative.trim()){
    const lines=narrative.split("\n");
    for(let i=0;i<lines.length;){
      const raw=(lines[i] ?? "").trim();
      if(!raw||/^---+$/.test(raw)||/^\*\*\*+$/.test(raw)){y-=5;i++;continue;}
      const h=raw.match(/^(#{1,6})\s+(.+)$/);
      if(h){heading(clean(h[2] ?? ""),(h[1] ?? "#").length);i++;continue;}
      if(raw.startsWith("|")&&i+1<lines.length&&/^\s*\|?[\s:|-]+\|?\s*$/.test((lines[i+1] ?? ""))){
        const rows=[tableRow(raw)];i+=2;while(i<lines.length&&(lines[i] ?? "").trim().startsWith("|"))rows.push(tableRow((lines[i++] ?? "")));markdownTable(rows);continue;
      }
      if(/^>\s?/.test(raw)){
        const q:string[]=[];while(i<lines.length&&/^>\s?/.test((lines[i] ?? "").trim()))q.push(clean((lines[i++] ?? "").trim().replace(/^>\s?/,"")));
        const wrapped=wrapPdfText(q.join(" "),Math.floor((tableWidth-34)/5.5));
        const leading=16;
        for(const line of wrapped){
          ensure(leading+14);
          rect(left+5,y+6,tableWidth-10,leading+14,"0.93 0.96 0.96 rg");rect(left+5,y+6,3,leading+14,"0.12 0.43 0.48 rg");
          writeText(left+17,y-8,line,10.5,"0.25 0.34 0.37 rg");y-=leading+14;
        }
        y-=8;continue;
      }
      const bullet=raw.match(/^(\s*)([-*+]|\d+[.)])\s+(.+)$/);
      if(bullet){paragraph((/^\d/.test((bullet[2] ?? ""))?(bullet[2] ?? ""):"•")+"  "+clean(bullet[3] ?? ""),{indent:12,size:11.5,gap:3});i++;continue;}
      paragraph(clean(raw),{size:14,gap:7,leading:20});i++;
    }
    y-=5;
  }
  // Compact vector donut chart: only verified categorical counts are plotted.
  // No inferred values or decorative chart when the source lacks a usable dimension.
  const pdfSentimentColumn = document.columns.find(column => /sentiment|sentimento/i.test(column.key + " " + column.label));
  const pdfSnapshotProfile = document.sourceModule === "reports"
    && ["section", "indicator", "count"].every(key => document.columns.some(column => column.key === key));
  const pdfSentimentCounts = new Map<string, number>();
  if (pdfSnapshotProfile) {
    for (const row of document.rows) {
      if (!/^(sentimento|sentiment)$/i.test(String(row.section ?? ""))) continue;
      const value = Number(row.count);
      if (Number.isFinite(value) && value > 0) pdfSentimentCounts.set(String(row.indicator ?? "Não classificado"), value);
    }
  } else if (pdfSentimentColumn) {
    for (const row of document.rows) {
      const label = String(row?.[pdfSentimentColumn.key] ?? "Não classificado").trim() || "Não classificado";
      pdfSentimentCounts.set(label, (pdfSentimentCounts.get(label) ?? 0) + 1);
    }
  }
  if (pdfSentimentCounts.size) {
    const counts = pdfSentimentCounts;
    const sortedCounts = [...counts.entries()].sort((a,b) => b[1]-a[1]);
    const entries = sortedCounts.length > 6
      ? [...sortedCounts.slice(0, 5), ["Outros", sortedCounts.slice(5).reduce((sum,item) => sum + item[1], 0)] as [string, number]]
      : sortedCounts;
    const total = entries.reduce((sum,item) => sum + item[1], 0);
    if (total > 0 && entries.length) {
      // Dedicated A4 page for the executive sentiment infographic.
      newPage(true);
      writeText(left, pageHeight-112, "DISTRIBUIÇÃO DE SENTIMENTO", 18, "0.10 0.22 0.27 rg", true);
      writeText(left, pageHeight-137, "Composição da amostra analisada", 10.5, "0.38 0.45 0.50 rg");
      const cx = 215, cy = 420, radius = 142;
      const palette = ["0.14 0.66 0.48", "0.82 0.30 0.29", "0.52 0.59 0.63", "0.91 0.62 0.25", "0.12 0.49 0.51", "0.45 0.43 0.68"];
      let angle = -Math.PI / 2;
      entries.forEach(([, value], index) => {
        const next = angle + (value / total) * Math.PI * 2;
        const steps = Math.max(3, Math.ceil((next-angle) / (Math.PI/24)));
        const path = [cx + " " + cy + " m"];
        for (let step=0; step<=steps; step++) {
          const a = angle + (next-angle) * step / steps;
          path.push((cx + Math.cos(a)*radius).toFixed(2) + " " + (cy + Math.sin(a)*radius).toFixed(2) + " l");
        }
        path.push("h f");
        commands.push((palette[index] ?? "0.50 0.55 0.58") + " rg", path.join(" "));
        angle = next;
      });
      // White center turns the pie into a restrained doughnut chart.
      const innerRadius = 82;
      const k = innerRadius * 0.55228475;
      commands.push("1 1 1 rg",
        (cx+innerRadius)+" "+cy+" m",
        (cx+innerRadius)+" "+(cy+k)+" "+(cx+k)+" "+(cy+innerRadius)+" "+cx+" "+(cy+innerRadius)+" c",
        (cx-k)+" "+(cy+innerRadius)+" "+(cx-innerRadius)+" "+(cy+k)+" "+(cx-innerRadius)+" "+cy+" c",
        (cx-innerRadius)+" "+(cy-k)+" "+(cx-k)+" "+(cy-innerRadius)+" "+cx+" "+(cy-innerRadius)+" c",
        (cx+k)+" "+(cy-innerRadius)+" "+(cx+innerRadius)+" "+(cy-k)+" "+(cx+innerRadius)+" "+cy+" c h f");
      const totalText = String(total);
      writeText(cx-totalText.length*7,cy+4,totalText,22,"0.10 0.22 0.27 rg",true);
      writeText(cx-36,cy-18,"FEEDBACKS",8.5,"0.38 0.45 0.50 rg",true);
      entries.forEach(([label,value],index) => {
        const legendY = 540 - index*48;
        rect(390, legendY+2, 14, 14, palette[index] ?? "0.50 0.55 0.58");
        const pct = (value/total*100).toFixed(1).replace(".", ",");
        writeText(414,legendY+5,String(label).slice(0,26),11,"0.20 0.25 0.29 rg",true);
        writeText(414,legendY-12,value.toLocaleString("pt-BR") + " feedbacks · " + pct + "%",9.5,"0.38 0.45 0.50 rg");
      });
      writeText(left,pageHeight-740,"Distribuição calculada somente com as classificações de sentimento presentes no arquivo.",8.5,"0.38 0.45 0.50 rg");
      newPage(true);
    }
  }
  if (pdfSnapshotProfile) {
    const reportGroups = [
      { title: "Distribuição por canal", section: /^(?:canais|channels)$/i },
      { title: "Distribuição por origem", section: /^(?:origens|sources)$/i },
      { title: "Distribuição por categoria", section: /^(?:categorias|categories)$/i },
      { title: "Tópicos recorrentes", section: /^(?:tópicos|topics)$/i },
      { title: "Distribuição de urgência", section: /^(?:urgência|urgency)$/i },
    ];
    for (const group of reportGroups) {
      const items = document.rows.filter(row => group.section.test(String(row.section ?? "")))
        .map(row => {
          const count = Number(row.count);
          const parsedPercent = /^(-?\\d+(?:[.,]\\d+)?)\\s*%$/.exec(String(row.percent ?? "").trim());
          const percent = parsedPercent ? Number((parsedPercent[1] ?? "0").replace(",", ".")) : null;
          return { label: String(row.indicator ?? "Não classificado"), count, percent };
        }).filter(item => Number.isFinite(item.count) && item.count > 0)
        .sort((a,b) => b.count-a.count).slice(0, 6);
      if (!items.length) continue;
      ensure(70 + items.length * 25);
      heading(group.title, 2);
      const max = Math.max(1, ...items.map(item => item.count));
      for (const item of items) {
        ensure(25);
        const barY = y - 2;
        const width = Math.max(2, 190 * item.count / max);
        writeText(left, y, item.label.slice(0, 34), 9.5, "0.20 0.25 0.29 rg");
        rect(left + 190, barY + 7, 190, 7, "0.90 0.93 0.94 rg");
        rect(left + 190, barY + 7, width, 7, "0.12 0.49 0.51 rg");
        const percentLabel = item.percent === null ? "" : " · " + item.percent.toFixed(1).replace(".", ",") + "%";
        writeText(left + 390, y, item.count + percentLabel, 9, "0.25 0.34 0.37 rg", true);
        y -= 24;
      }
      y -= 5;
    }
  }
  ensure(30);heading("Evidências e registros",2);
  const evidenceHeader=()=>{
    const wrappedHeaders=document.columns.map((column,index)=>{
      const width=columnWidths[index]??tableWidth/document.columns.length;
      return wrapPdfText(column.label,Math.max(8,Math.floor((width-9)/5.3)));
    });
    const headerHeight=Math.max(31,Math.max(...wrappedHeaders.map(lines=>lines.length))*11+14);
    ensure(headerHeight+5);rect(left,y+5,tableWidth,headerHeight,"0.82 0.89 0.92 rg");
    wrappedHeaders.forEach((lines,index)=>{
      lines.forEach((line,j)=>writeText(left+(columnOffsets[index]??0)+4,y-8-j*11,line,10.5,"0.10 0.18 0.22 rg",true));
    });y-=headerHeight;
  };
  evidenceHeader();
  document.rows.forEach((row,rowIndex)=>{
    const cells=document.columns.map((column,index)=>wrapPdfText(row?.[column.key],Math.max(8,Math.floor(((columnWidths[index]??tableWidth/document.columns.length)-9)/5.8))));
    const height=Math.max(38,Math.max(1,...cells.map(lines=>lines.length))*16+16);
    const availableHeight=pageHeight-130;
    if(height>availableHeight)throw new RangeError("A PDF evidence row is too tall to fit on one page; shorten or split the source cell before export.");
    if(y-height<66){newPage(true);evidenceHeader();}
    rect(left,y+4,tableWidth,height,rowIndex%2===0?"0.96 0.97 0.98 rg":"1 1 1 rg");
    cells.forEach((lines,col)=>lines.forEach((line,j)=>writeText(left+(columnOffsets[col]??0)+4,y-11-j*16,line,10.5)));
    y-=height;
  });
  pages.forEach((page,index)=>{
    commands=page;page.push("0.45 0.54 0.60 RG",left+" 48 m "+(pageWidth-right)+" 48 l S");
    writeText(left,33,"ClarithmIA | Relatório baseado nas evidências disponíveis",7.5,"0.35 0.42 0.47 rg");
    writeText(pageWidth-right-42,33,(index+1)+" / "+pages.length,7.5,"0.35 0.42 0.47 rg");
  });
  const encoder=new TextEncoder(),objects:string[]=["<< /Type /Catalog /Pages 2 0 R >>"];
  const pageIds=pages.map((_,index)=>5+index*2);
  objects.push("<< /Type /Pages /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] /Count "+pages.length+" >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  pages.forEach((page,index)=>{
    const pageId=5+index*2,contentId=pageId+1,stream=page.join("\n");
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+pageWidth+" "+pageHeight+"] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents "+contentId+" 0 R >>");
    objects.push("<< /Length "+encoder.encode(stream).length+" >>\nstream\n"+stream+"\nendstream");
  });
  let pdf="%PDF-1.4\n";const offsets=[0];
  objects.forEach((object,index)=>{offsets.push(encoder.encode(pdf).length);pdf+=(index+1)+" 0 obj\n"+object+"\nendobj\n";});
  const xref=encoder.encode(pdf).length;pdf+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
  offsets.slice(1).forEach(offset=>{pdf+=String(offset).padStart(10,"0")+" 00000 n \n";});
  pdf+="trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF";
  return encoder.encode(pdf);
}

export function renderArtifact(format: "csv" | "xlsx" | "pdf" | "pptx", document: ArtifactDocument): Uint8Array {
  if (format === "csv") return renderCsv(document);
  if (format === "xlsx") return renderXlsx(document);
  if (format === "pptx") return renderPptx(document);
  return renderPdf(document);
}
