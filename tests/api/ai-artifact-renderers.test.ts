import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderCsv, renderPdf, renderXlsx } from "../../server/lib/ai-artifact-renderers.ts";

const document = {
  title: "Relatório ClarithmIA",
  columns: [{ key: "name", label: "Nome" }, { key: "note", label: "Observação" }, { key: "sentiment", label: "Sentimento" }],
  rows: [{ name: "Ana", note: 'Disse "ótimo"; revisar', sentiment: "Positivo" }, { name: "=1+1", note: "texto", sentiment: "Negativo" }],
  delimiter: ";" as const,
};

describe("AI Studio deterministic renderers", () => {
  it("renders UTF-8 CSV with a real BOM, explicit regional semicolon delimiters and CRLF", () => {
    const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(renderCsv(document));
    assert.ok(csv.startsWith("\uFEFF"));
    assert.equal(csv, '\uFEFFNome;Observação;Sentimento\r\nAna;"Disse ""ótimo""; revisar";Positivo\r\n\'=1+1;texto;Negativo\r\n');
  });

  it("neutralizes formula-like values while preserving numeric cells", () => {
    const csv = new TextDecoder().decode(renderCsv({
      columns: [{ key: "value", label: "Valor" }],
      rows: [{ value: "=HYPERLINK(\"https://evil.test\")" }, { value: "-1+2" }, { value: 12 }],
    }));
    assert.match(csv, /'=HYPERLINK/);
    assert.match(csv, /'-1\+2/);
    assert.match(csv, /\r\n12\r\n/);
  });

  it("rejects invalid and duplicate column keys and excessive rows", () => {
    assert.throws(() => renderCsv({ columns: [{ key: "x", label: "X" }, { key: "x", label: "Again" }], rows: [] }));
    assert.throws(() => renderCsv({ columns: [{ key: "bad key", label: "Bad" }], rows: [] }));
    assert.throws(() => renderCsv({ columns: [{ key: "id", label: "ID" }], rows: Array.from({ length: 50001 }, (_, id) => ({ id })) }));
  });

  it("creates a ZIP-based XLSX package with workbook and worksheet parts", () => {
    const bytes = renderXlsx(document);
    assert.equal(new TextDecoder().decode(bytes.slice(0, 2)), "PK");
    const raw = new TextDecoder().decode(bytes);
    assert.ok(raw.includes("xl/workbook.xml"));
    assert.match(raw, /<bookViews><workbookView\/><\/bookViews><sheets>/);
    assert.ok(raw.includes("xl/worksheets/sheet1.xml"));
    assert.ok(raw.includes("xl/worksheets/sheet2.xml"));
    assert.ok(raw.includes("xl/worksheets/sheet3.xml"));
    assert.ok(raw.includes('name="Análise"'));
    assert.ok(raw.includes("wrapText=\"1\""));
    assert.ok(raw.includes("customHeight=\"1\""));
    assert.ok(raw.includes("xl/styles.xml"));
    // General presentation cells are intentionally neutral; the section/title style keeps its original dark fill.
    assert.match(raw, /<xf numFmtId="0" fontId="1" fillId="2" borderId="1"[^>]*applyFill="1"/);
    assert.match(raw, /<xf numFmtId="0" fontId="0" fillId="0" borderId="1"[^>]*applyBorder="1"[^>]*applyAlignment="1"><alignment vertical="top" wrapText="1"\/><\/xf>/);
    assert.match(raw, /<xf numFmtId="10" fontId="0" fillId="0" borderId="1"[^>]*applyNumberFormat="1" applyBorder="1"/);
    assert.doesNotMatch(raw, /<xf numFmtId="0" fontId="0" fillId="3"[^>]*applyFill="1"/);

    assert.ok(raw.includes("autoFilter"));
    assert.ok(raw.includes('showGridLines="0"'));
    assert.ok(raw.includes("conditionalFormatting"));
    assert.ok(raw.includes("containsText"));
    assert.ok(raw.includes('name="TableStyleLight1"'));
    assert.ok(!raw.includes('name="TableStyleMedium2"'));
    assert.ok(raw.includes("xl/tables/table1.xml"));
    assert.ok(raw.includes('displayName="FeedbackData"'));
    assert.ok(raw.includes('<tableParts count="1">'));
    assert.ok(raw.includes('name="Painel executivo"'));
    assert.ok(raw.includes("inlineStr"));
    assert.ok(raw.includes("&amp;") === false);
  });

  it("uses a contextual Chat workbook profile without generic KPI charts", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "Resposta contextual",
      sourceModule: "chat",
      locale: "pt-BR",
      summary: "Síntese baseada em evidências fornecidas.",
      narrative: "## Principais achados\\nA análise identifica um ponto de atenção.",
      columns: [{ key: "sentiment", label: "Sentimento" }, { key: "summary", label: "Resumo" }],
      rows: [{ sentiment: "Negativo", summary: "O fluxo falhou." }],
    }));
    assert.ok(raw.includes('name="Síntese"'));
    assert.ok(raw.includes('name="Resposta e evidências"'));
    assert.ok(raw.includes('name="Dados de suporte"'));
    assert.ok(!raw.includes("xl/charts/chart1.xml"));
    assert.ok(!raw.includes("DISTRIBUIÇÃO DE SENTIMENTO"));
    assert.ok(raw.includes("Resposta contextual"));
  });

  it("writes differential styles in OOXML schema order for Excel compatibility", () => {
    const raw = new TextDecoder().decode(renderXlsx(document));
    const dxfs = raw.split("<dxf>").slice(1).map((part) => part.split("</dxf>", 1)[0] ?? "");
    assert.equal(dxfs.length, 4);
    for (const dxf of dxfs) assert.ok(dxf.indexOf("<font>") >= 0 && dxf.indexOf("<font>") < dxf.indexOf("<fill>"));
  });

  it("renders Reports aggregate snapshots without counting metric rows as feedbacks", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "Relatório ClarithmIA",
      sourceModule: "reports",
      summary: "Relatório de 2026-12-01 — 2026-12-08 · 8 feedbacks",
      columns: [
        { key: "section", label: "Seção" }, { key: "indicator", label: "Indicador" },
        { key: "count", label: "Quantidade" }, { key: "percent", label: "Percentual" },
        { key: "details", label: "Detalhes" },
      ],
      rows: [
        { section: "Período", indicator: "Intervalo", details: "2026-12-01 — 2026-12-08" },
        { section: "Indicadores", indicator: "Total de feedbacks", count: 8 },
        { section: "Indicadores", indicator: "Alta urgência", count: 2 },
        { section: "Indicadores", indicator: "Críticos", count: 1 },
        { section: "Sentimento", indicator: "Positivo", count: 3, percent: "37,5%" },
        { section: "Sentimento", indicator: "Neutro", count: 3, percent: "37,5%" },
        { section: "Sentimento", indicator: "Negativo", count: 2, percent: "25%" },
        { section: "Canais", indicator: "YouTube", count: 8, percent: "100%" },
        { section: "Origens", indicator: "YouTube", count: 8, percent: "100%" },
        { section: "Categorias", indicator: "Suporte", count: 5, percent: "62,5%" },
        { section: "Tópicos", indicator: "Login", count: 4, percent: "50%" },
        { section: "Urgência", indicator: "low", count: 7, percent: "87,5%" },
      ],
    }));
    assert.ok(raw.includes('name="Painel executivo"'));
    assert.ok(raw.includes('name="Análise"'));
    assert.ok(raw.includes('name="Dados"'));
    assert.ok(raw.includes('name="Metodologia"'));
    assert.ok(raw.includes("Feedbacks no período"));
    assert.ok(raw.includes("Linhas de métricas exportadas"));
    assert.ok(raw.includes("Distribuição por canal"));
    assert.ok(raw.includes("DISTRIBUIÇÃO POR ORIGEM"));
    assert.ok(raw.includes("DISTRIBUIÇÃO POR CATEGORIA"));
    assert.ok(raw.includes("TÓPICOS RECORRENTES"));
    assert.ok(raw.includes("xl/charts/chart3.xml"));
    assert.ok(raw.includes("ReportSnapshot"));
    assert.ok(!raw.includes("Feedbacks legítimos analisados"));
    assert.ok(!raw.includes("Classificação do registro"));
    assert.ok(raw.includes("não são registros individuais de feedback"));
    assert.ok(raw.includes("<v>8</v>"));
  });

  it("omits drawing content types when no native charts are generated", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "Exportação sem dimensões analíticas",
      columns: [{ key: "message", label: "Mensagem" }],
      rows: [{ message: "Feedback sem classificação" }],
    }));
    assert.ok(!raw.includes("/xl/drawings/drawing1.xml"));
    assert.ok(!raw.includes("xl/drawings/drawing1.xml"));
    assert.ok(!raw.includes("xl/charts/chart1.xml"));
    assert.ok(raw.includes("xl/worksheets/sheet1.xml"));
    assert.ok(raw.includes("xl/worksheets/sheet3.xml"));
  });

  it("adds a PDF sentiment doughnut chart only from verified sentiment counts", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório de sentimento",
      sourceModule: "reports",
      columns: [
        { key: "section", label: "Seção" }, { key: "indicator", label: "Indicador" },
        { key: "count", label: "Quantidade" }, { key: "percent", label: "Percentual" },
      ],
      rows: [
        { section: "Sentimento", indicator: "Positivo", count: 3, percent: "37,5%" },
        { section: "Sentimento", indicator: "Neutro", count: 3, percent: "37,5%" },
        { section: "Sentimento", indicator: "Negativo", count: 2, percent: "25%" },
      ],
    }));
    assert.match(pdf, /DISTRIBUI\\307\\303O DE SENTIMENTO/);
    assert.ok(pdf.includes("0.14 0.66 0.48 rg"));
    assert.ok(pdf.includes("FEEDBACKS"));
    assert.ok(pdf.includes("DISTRIBUI\\307\\303O DE SENTIMENTO"));
    // PDF page content streams are compressed; assert structure and visible labels above, not raw stream text.
  });

  it("creates a valid PDF header and cross-reference trailer", () => {
    const pdf = new TextDecoder().decode(renderPdf(document));
    assert.ok(pdf.startsWith("%PDF-1.4"));
    assert.ok(pdf.includes("/Type /Catalog"));
    assert.ok(pdf.includes("startxref"));
    assert.ok(pdf.includes(String.raw`Relat\363rio`) || pdf.includes("Relatório"));
    assert.ok(pdf.endsWith("%%EOF"));
  });

  it("paginates long PDF reports instead of dropping details", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatorio detalhado",
      columns: [{ key: "id", label: "ID" }, { key: "detail", label: "Detalhes do feedback" }],
      rows: Array.from({ length: 43 }, (_, id) => ({ id, detail: "Analise detalhada do feedback " + id + " com contexto, impacto e recomendacao para acompanhamento." })),
    }));
    assert.match(pdf, /\/Count [2-9]\d*/, "PDF should contain at least two pages");
    assert.ok(pdf.includes("recomendacao"));
  });
  it("uses comma as the interoperable default and normalizes date columns to ISO 8601", () => {
    const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(renderCsv({
      columns: [{ key: "created_at", label: "Review date" }, { key: "note", label: "Comment" }],
      rows: [{ created_at: "2026-12-08T10:30:00-03:00", note: "Olá, mundo" }],
    }));
    assert.equal(csv, "\uFEFFReview date,Comment\r\n2026-12-08T13:30:00.000Z,\"Olá, mundo\"\r\n");
  });

  it("supports comma-delimited UTF-8 CSV and quotes delimiter-containing values", () => {
    const csv = new TextDecoder().decode(renderCsv({
      columns: [{ key: "city", label: "Cidade" }, { key: "note", label: "Nota" }],
      rows: [{ city: "Salvador, BA", note: "ação útil" }],
      delimiter: ",",
      includeBom: false,
    }));
    assert.ok(!csv.startsWith("\uFEFF"));
    assert.equal(csv, 'Cidade,Nota\r\n"Salvador, BA",ação útil\r\n');
  });

  it("uses standard A4 page dimensions and readable typography for narrow and wide reports", () => {
    const portrait = new TextDecoder().decode(renderPdf({
      title: "Relatório A4", columns: [{ key: "note", label: "Observação" }],
      narrative: "Texto principal para leitura confortável.", rows: [{ note: "Conteúdo da tabela" }],
    }));
    assert.ok(portrait.includes("/MediaBox [0 0 595 842]"));
    assert.ok(portrait.includes("/F2 25 Tf"));
    assert.ok(portrait.includes("/F1 14 Tf"));
    assert.ok(portrait.includes("/F1 10.5 Tf"));
    const wide = new TextDecoder().decode(renderPdf({
      title: "Relatório amplo",
      columns: Array.from({ length: 6 }, (_, i) => ({ key: "c" + i, label: "Coluna " + i })),
      rows: [{ c0: "A", c1: "B", c2: "C", c3: "D", c4: "E", c5: "F" }],
    }));
    assert.ok(wide.includes("/MediaBox [0 0 595 842]"));
    assert.ok(!wide.includes("/MediaBox [0 0 842 595]"));
    assert.ok(wide.includes("/F1 10.5 Tf"));
  });

  it("removes unsupported emoji and emoticons without inserting placeholder text", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório", narrative: "Resultado 😊 👍 📊 :)",
      columns: [{ key: "note", label: "Observação" }], rows: [],
    }));
    assert.ok(pdf.includes("(Resultado) Tj"));
    assert.ok(!pdf.includes("[positivo]"));
    assert.ok(!pdf.includes("😊"));
    assert.ok(!pdf.includes("👍"));
    assert.ok(!pdf.includes("📊"));
    assert.ok(!pdf.includes(":)"));
  });

  it("preserves Portuguese accents with single WinAnsi octal escapes", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório de satisfação",
      columns: [{ key: "note", label: "Observação" }],
      rows: [{ note: "Ação e experiência do usuário" }],
    }));
    // PDF literal strings must contain one escape slash before each WinAnsi byte.
    assert.ok(pdf.includes(String.raw`Relat\363rio de satisfa\347\343o`));
    assert.ok(pdf.includes(String.raw`Observa\347\343o`));
    assert.ok(pdf.includes(String.raw`A\347\343o e experi\352ncia do usu\341rio`));
    assert.ok(!pdf.includes(String.raw`\\347`));
  });

});



describe("PDF file integrity and narrative", () => {
  it("uses real PDF line breaks and correct xref offsets", () => {
    const bytes = renderPdf({ title: "Relatório", columns: [{ key: "x", label: "Nome" }], rows: [{ x: "ação" }] });
    const pdf = new TextDecoder().decode(bytes);
    assert.ok(pdf.startsWith("%PDF-1.4\n"));
    assert.ok(pdf.includes("\nstream\n"));
    assert.ok(!pdf.includes("\\nstream"));
    const xref = Number(pdf.match(/startxref\n(\d+)\n%%EOF$/)?.[1]);
    assert.equal(pdf.slice(xref, xref + 4), "xref");
  });

  it("includes the full narrative before the evidence table", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório completo",
      narrative: "Visão geral\nAção recomendada: revisar a experiência do usuário.\nPróximos passos: acompanhar os feedbacks.",
      columns: [{ key: "topic", label: "Tema" }],
      rows: [{ topic: "Performance" }],
    }));
    assert.ok(pdf.includes(String.raw`Vis\343o geral`));
    assert.ok(pdf.includes(String.raw`A\347\343o recomendada`));
    assert.ok(pdf.includes(String.raw`Pr\363ximos passos`));
    assert.ok(pdf.includes("Performance"));
  });
});



  it("excludes explicitly synthetic QA rows from metrics but preserves and labels them in raw data", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "QA isolation",
      columns: [
        { key: "id", label: "ID" },
        { key: "sentiment", label: "Sentimento" },
        { key: "category", label: "Categoria" },
        { key: "urgency", label: "Urgência" },
        { key: "source", label: "Origem" },
        { key: "summary", label: "Resumo do feedback" },
      ],
      rows: [
        { id: 1, sentiment: "Negativo", category: "Geral", urgency: "Alta", source: "YouTube", summary: "Feedback legítimo" },
        { id: 2, sentiment: "Positivo", category: "Atendimento", urgency: "Baixa", source: "qa", summary: "Feedback sintético positivo de teste" },
      ],
    }));
    assert.ok(raw.includes("Feedbacks legítimos analisados"));
    assert.ok(raw.includes("<v>1</v>"));
    assert.ok(raw.includes("Registros QA sintéticos excluídos das métricas"));
    assert.ok(raw.includes("QA sintético — fora das métricas"));
    assert.ok(raw.includes("Feedback incluído nas métricas"));
    assert.ok(raw.includes("Feedback sintético positivo de teste"));
    assert.ok(raw.includes("A quantidade exportada representa somente os registros incluídos nesta consulta"));
    assert.ok(raw.includes("Classificação do registro"));
    assert.ok(raw.includes('fitToHeight="1"'));
  });

describe("Excel business workbook structure", () => {
  it("exports native percentages, date serials, real IDs and parsed analysis tables", () => {
    const bytes = renderXlsx({
      title: "Análise de feedbacks",
      narrative: [
        "## Principais achados",
        "O registro 1040 exige investigação.",
        "Período: 08/11/2025 – 02/12/2025",
        "Referência R01 sem correspondência confiável.",
        "Auditoria Técnica e Visual do Arquivo Excel",
        "Checklist rápido",
        "| ID | Sentimento | Categoria | Quantidade |",
        "|---|---|---|---:|",
        "| 1040 | Positivo | Performance | 1 |",
        "| 1041 | Negativo | Geral | 1 |",
        "",
        "| ID | Data | Quantidade | Percentual |",
        "|---|---|---:|---:|",
        "| 1041 | 09/11/2025 | 2 | 50% |",
        "| 1040 | 08/11/2025 | 1 | 25% |",
      ].join("\n"),
      columns: [
        { key: "id", label: "ID" },
        { key: "created_at", label: "Data de criação" },
        { key: "sentiment", label: "Sentimento" },
        { key: "category", label: "Categoria" },
        { key: "urgency", label: "Urgência" },
        { key: "source", label: "Origem" },
      ],
      rows: [
        { id: 1040, created_at: "2025-11-08T10:30:00Z", sentiment: "Negativo", category: "Geral", urgency: "Alta", source: "X" },
        { id: 1041, created_at: "2025-11-09T10:30:00Z", sentiment: "Neutro", category: "Desempenho", urgency: "Baixa", source: "Zendesk" },
      ],
    });
    const raw = new TextDecoder().decode(bytes);
    assert.ok(raw.includes('<c r="C9" s="5"><v>0.5</v></c>'));
    assert.ok(raw.includes('<c r="B2" s="8"><v>'));
    assert.ok(raw.includes("1040"));
    assert.ok(raw.includes("O registro 1040 exige investigação."));
    assert.ok(raw.includes("ID não identificado (referência R01 não validada)"));
    assert.ok(raw.includes("dd/mm/yyyy hh:mm"));
    assert.ok(raw.includes('showVal val="1"'));
    assert.ok(raw.includes("1041"));
    assert.ok(raw.includes("Neutro"));
    assert.ok(raw.includes("Geral"));
    assert.ok(!raw.includes("Auditoria Técnica e Visual do Arquivo Excel"));
    assert.ok(!raw.includes("Checklist rápido"));
    assert.ok(raw.includes("08/11/2025 – 02/12/2025"));
    assert.ok(raw.includes("Sentimento"));
    assert.match(raw, /<v>45969(?:\.\d+)?<\/v>/);
    assert.match(raw, /<v>45970(?:\.\d+)?<\/v>/);
    assert.ok(raw.indexOf("<v>45969") < raw.indexOf("<v>45970"));
    assert.ok(raw.includes("<v>0.5</v>"));
    assert.ok(raw.includes("<v>0.25</v>"));
    assert.ok(raw.includes("autoFilter"));
    assert.ok(raw.includes('horizontal="left"'));
    assert.ok(raw.includes('horizontal="right"'));
    assert.ok(raw.includes("xl/tables/table1.xml"));
    assert.ok(raw.includes("xl/charts/chart4.xml"));
    assert.ok(raw.includes("Distribuição por origem"));
  });
});



  it("repeats Markdown table headers after PDF page breaks", () => {
    const table = [
      "| Categoria | Evidência |",
      "|---|---|",
      ...Array.from({ length: 24 }, (_, index) => `| Tema ${index + 1} | ${"Contexto relevante para análise e decisão ".repeat(5)}${index} |`),
    ].join("\n");
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Tabela extensa",
      narrative: table,
      columns: [{ key: "id", label: "ID" }],
      rows: [],
    }));
    const headerMatches = pdf.match(/Categoria/g) ?? [];
    assert.ok(headerMatches.length >= 2, "table header should repeat on continuation pages");
    assert.match(pdf, /\/Count [2-9]\d*/, "PDF should contain at least two pages");
  });

  it("does not silently cap wrapped XLSX row heights", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "Conteúdo extenso",
      columns: [{ key: "note", label: "Observação" }],
      rows: [{ note: "linha longa ".repeat(25) }],
    }));
    assert.match(raw, /ht="(?:2[0-9]{2}|3[0-9]{2}|400)"/);
    assert.throws(() => renderXlsx({
      title: "Conteúdo acima do limite",
      columns: [{ key: "note", label: "Observação" }],
      rows: [{ note: "linha longa ".repeat(2_000) }],
    }), /maximum readable row height/);
  });
describe("AI Studio content-preservation safeguards", () => {
  it("rejects oversized CSV and XLSX cells instead of silently truncating content", () => {
    const oversized = "x".repeat(32_001);
    assert.throws(() => renderCsv({
      columns: [{ key: "note", label: "Nota" }],
      rows: [{ note: oversized }],
    }), /CSV cell exceeds/);
    assert.throws(() => renderXlsx({
      title: "Limite",
      columns: [{ key: "note", label: "Nota" }],
      rows: [{ note: oversized }],
    }), /XLSX cell exceeds/);
  });

  it("preserves the end of long PDF narrative and evidence cells", () => {
    const narrative = "Contexto ".repeat(1_700) + "NARRATIVEENDMARKER";
    const evidence = "Detalhe ".repeat(300) + "EVIDENCEENDMARKER";
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório longo",
      narrative,
      columns: [{ key: "detail", label: "Detalhes" }],
      rows: [{ detail: evidence }],
    }));
    assert.ok(pdf.includes("NARRATIVEENDMARKER"));
    assert.ok(pdf.includes("EVIDENCEENDMARKER"));
    assert.ok(pdf.includes("/Count "));
  });
});


describe("Executive chart defaults for generated artifacts", () => {
  it("embeds an editable native doughnut chart for sentiment in Reports workbooks", () => {
    const raw = new TextDecoder().decode(renderXlsx({
      title: "Relatório executivo",
      sourceModule: "reports",
      columns: [
        { key: "section", label: "Seção" }, { key: "indicator", label: "Indicador" },
        { key: "count", label: "Quantidade" }, { key: "percent", label: "Percentual" },
        { key: "details", label: "Detalhes" },
      ],
      rows: [
        { section: "Indicadores", indicator: "Total de feedbacks", count: 10 },
        { section: "Sentimento", indicator: "Positivo", count: 5, percent: "50%" },
        { section: "Sentimento", indicator: "Neutro", count: 3, percent: "30%" },
        { section: "Sentimento", indicator: "Negativo", count: 2, percent: "20%" },
      ],
    }));
    assert.ok(raw.includes("xl/charts/chart1.xml"));
    assert.ok(raw.includes("<c:doughnutChart>"));
    assert.ok(raw.includes("<c:holeSize val=\"64\"/>"));
    assert.ok(raw.includes("<c:showPercent val=\"1\"/>"));
  });

  it("allocates a dedicated PDF page for the large sentiment doughnut", () => {
    const pdf = new TextDecoder().decode(renderPdf({
      title: "Relatório executivo",
      sourceModule: "reports",
      columns: [
        { key: "section", label: "Seção" }, { key: "indicator", label: "Indicador" },
        { key: "count", label: "Quantidade" }, { key: "percent", label: "Percentual" },
      ],
      rows: [
        { section: "Sentimento", indicator: "Positivo", count: 5, percent: "50%" },
        { section: "Sentimento", indicator: "Neutro", count: 3, percent: "30%" },
        { section: "Sentimento", indicator: "Negativo", count: 2, percent: "20%" },
      ],
    }));
    assert.ok(pdf.includes("DISTRIBUI\\307\\303O DE SENTIMENTO"));
    assert.ok(pdf.includes("FEEDBACKS"));
    assert.ok(pdf.includes("/Count 3"));
  });
});
