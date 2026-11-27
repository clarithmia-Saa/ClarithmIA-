export type CsvColumn = { key: string; label: string };
export type CsvDocument = { columns: CsvColumn[]; rows: Array<Record<string, unknown>> };

const MAX_COLUMNS = 100;
const MAX_ROWS = 10_000;
const MAX_CELL_LENGTH = 32_000;

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const normalized = value.slice(0, MAX_CELL_LENGTH);
    // Prefix formula-like text so spreadsheet applications do not execute it.
    return /^[\\s]*[=+@\\-]/.test(normalized) ? "'" + normalized : normalized;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  try {
    return JSON.stringify(value).slice(0, MAX_CELL_LENGTH);
  } catch {
    return "";
  }
}

function escapeCell(value: unknown): string {
  const text = csvValue(value);
  return /[;"\\r\\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/**
 * Deterministic UTF-8 CSV for Excel-friendly locales (semicolon delimiter).
 * Includes a BOM and neutralizes formula injection in untrusted string cells.
 */
export function renderCsv(document: CsvDocument): Uint8Array {
  if (!document || !Array.isArray(document.columns) || !Array.isArray(document.rows)) {
    throw new TypeError("CSV document must contain columns and rows arrays.");
  }
  if (document.columns.length === 0 || document.columns.length > MAX_COLUMNS) {
    throw new RangeError("CSV must contain between 1 and 100 columns.");
  }
  if (document.rows.length > MAX_ROWS) {
    throw new RangeError("CSV cannot contain more than 10000 rows.");
  }

  const keys = new Set<string>();
  for (const column of document.columns) {
    if (!column || typeof column.key !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(column.key)) {
      throw new TypeError("CSV column keys must be valid identifiers.");
    }
    if (keys.has(column.key)) throw new TypeError("CSV column keys must be unique.");
    keys.add(column.key);
    if (typeof column.label !== "string" || !column.label.trim() || column.label.length > 160) {
      throw new TypeError("CSV column labels must be non-empty and at most 160 characters.");
    }
  }

  const lines = [
    document.columns.map((column) => escapeCell(column.label)).join(";"),
    ...document.rows.map((row) => document.columns.map((column) => escapeCell(row?.[column.key])).join(";")),
  ];
  return new TextEncoder().encode("\\uFEFF" + lines.join("\\r\\n") + "\\r\\n");
}
