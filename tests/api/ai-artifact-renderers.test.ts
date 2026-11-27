import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderCsv } from "../../server/lib/ai-artifact-renderers.ts";

describe("AI Studio CSV renderer", () => {
  it("renders UTF-8 BOM, semicolon-delimited escaped cells and stable line endings", () => {
    const bytes = renderCsv({
      columns: [{ key: "name", label: "Nome" }, { key: "note", label: "Observação" }],
      rows: [{ name: "Ana", note: 'Disse "ótimo"; revisar' }],
    });
    const csv = new TextDecoder().decode(bytes);
    assert.ok(csv.startsWith("\\uFEFF"));
    assert.equal(csv, '\\uFEFFNome;Observação\\r\\nAna;"Disse ""ótimo""; revisar"\\r\\n');
  });

  it("neutralizes spreadsheet formula injection in string cells", () => {
    const csv = new TextDecoder().decode(renderCsv({
      columns: [{ key: "value", label: "Valor" }],
      rows: [{ value: "=HYPERLINK(\"https://evil.test\")" }, { value: "-1+2" }, { value: 12 }],
    }));
    assert.match(csv, /'=HYPERLINK/);
    assert.match(csv, /'-1\\+2/);
    assert.match(csv, /\\r\\n12\\r\\n/);
  });

  it("rejects invalid and duplicate column keys", () => {
    assert.throws(() => renderCsv({ columns: [{ key: "x", label: "X" }, { key: "x", label: "Again" }], rows: [] }));
    assert.throws(() => renderCsv({ columns: [{ key: "bad key", label: "Bad" }], rows: [] }));
  });

  it("rejects excessive row counts", () => {
    assert.throws(() => renderCsv({
      columns: [{ key: "id", label: "ID" }],
      rows: Array.from({ length: 10001 }, (_, id) => ({ id })),
    }));
  });
});
