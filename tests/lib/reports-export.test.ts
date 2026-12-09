import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportsCsv, buildReportsPrintHtml } from '../../src/lib/reports-export.ts';
import type { ReportsData } from '../../src/lib/reports.ts';

const fixture: ReportsData = {
  period: { from: '2026-11-01T00:00:00.000Z', to: '2026-11-14T23:59:59.000Z', timezone: 'UTC' },
  filters: { source: null, channel: 'support, email', sentiment: null, category: 'Billing' },
  kpis: { total_feedback: 2, high_urgency_count: 1, critical_count: 0, rating_coverage_count: 1, structured_analysis_count: 2 },
  sentiment_distribution: { positive: { count: 1, percent: 50 }, neutral: { count: 1, percent: 50 }, negative: { count: 0, percent: null }, mixed: { count: 0, percent: 0 } },
  channel_distribution: [{ channel: 'Support "VIP", email; chat', count: 2, percent: 100 }],
  source_distribution: [{ source: 'support', count: 2, percent: 100 }],
  category_distribution: [{ category: 'Billing', count: 2, percent: 100 }],
  topic_distribution: [{ topic: 'invoice', count: 1, percent: 50 }],
  data_coverage: { rating_count: 1, rating_missing_count: 1, structured_analysis_count: 2, structured_analysis_missing_count: 0, rating_status: 'coverage_only_scale_unverified', structured_analysis_status: 'coverage_only_not_customer_satisfaction' },
  inbox_resolution: { tracked_feedback_count: 1, resolved_feedback_count: 1, unresolved_tracked_feedback_count: 0, resolution_rate_tracked_percent: 100, median_resolution_hours: 2.5 },
  tickets: { total: 1, open: 0, in_progress: 0, waiting: 0, resolved: 1, closed: 0 },
  urgency_distribution: [{ level: 'high', count: 1, percent: 50 }, { level: 'low', count: 1, percent: 50 }],
  trend: [{ date: '2026-11-14', total: 2, positive: 1, neutral: 1, negative: 0, mixed: 0 }],
  availability: { nps: 'blocked_unverified_rating_scale', problem_resolution: 'available_inbox_feedback_state' },
};

function parseCsv(text: string, delimiter: string): string[][] {
  const source = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(String.fromCharCode(13,10)).filter(Boolean);
  const rows: string[][] = [];
  for (const line of source) {
    const fields: string[] = [];
    let field = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) { fields.push(field); field = ''; }
      else field += char;
    }
    fields.push(field); rows.push(fields);
  }
  return rows;
}

test('PT-BR CSV has real UTF-8 BOM/CRLF, Excel delimiter directive and rectangular rows', () => {
  const csv = buildReportsCsv(fixture);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes(String.fromCharCode(13,10)));
  assert.ok(csv.startsWith(String.fromCharCode(0xfeff) + 'sep=;' + String.fromCharCode(13,10)));
  const records = parseCsv(csv, ';');
  assert.equal(records[0][0], 'sep=;');
  assert.ok(records.slice(1).every(record => record.length === 5));
  assert.equal(records[1][0], 'Seção');
  assert.ok(records.some(row => row[1] === 'support, email'));
  assert.ok(records.some(row => row[0] === 'Origens' && row[1] === 'support'));
  assert.ok(records.some(row => row[0] === 'Categorias' && row[1] === 'Billing'));
  assert.ok(records.some(row => row[0] === 'Tópicos' && row[1] === 'invoice'));
  assert.ok(records.some(row => row[0] === 'Cobertura de dados' && row[1] === 'Feedbacks com avaliação' && row[2] === '1'));
  assert.ok(records.some(row => row[1] === 'Support "VIP", email; chat'));
  assert.ok(records.some(row => row[1] === 'Total de feedbacks' && row[2] === '2'));
  assert.ok(records.some(row => row[1] === 'NPS / satisfação' && row[4] === 'Indisponível'));
  assert.ok(records.some(row => row[1] === 'Negativo' && row[2] === '0' && row[3] === ''));
});

test('CSV neutralizes spreadsheet formula injection after whitespace', () => {
  const malicious = { ...fixture, filters: { ...fixture.filters, category: '  =HYPERLINK("https://bad.example")' } };
  const records = parseCsv(buildReportsCsv(malicious), ';');
  assert.ok(records.some(row => row[1] === 'Categoria' && row[4].startsWith("'  =HYPERLINK")));
});

test('CSV adds explicit no-data status and does not fabricate breakdown rows', () => {
  const empty = { ...fixture, kpis: { ...fixture.kpis, total_feedback: 0 } };
  const records = parseCsv(buildReportsCsv(empty), ';');
  assert.ok(records.some(row => row[0] === 'Status dos dados' && row[4] === 'Nenhum feedback encontrado no período'));
  assert.ok(!records.some(row => row[0] === 'Distribuição de sentimento'));
});

test('English CSV declares comma delimiter; PDF remains responsive and A4', () => {
  const csv = buildReportsCsv(fixture, 'en-US');
  assert.ok(csv.startsWith(String.fromCharCode(0xfeff) + 'sep=,' + String.fromCharCode(13,10)));
  const records = parseCsv(csv, ',');
  assert.ok(records.slice(1).every(record => record.length === 5));
  assert.equal(records[1][0], 'Section');
  const html = buildReportsPrintHtml(fixture, 'clarithmia-reports-2026-11-14', 'en-US');
  assert.match(html, /max-width:900px/);
  assert.match(html, /@media\\(max-width:600px\\)/);
  assert.match(html, /@page\\{size:A4/);
  assert.match(html, /window\\.print/);
});

test('PDF print document escapes untrusted values and includes report sections', () => {
  const html = buildReportsPrintHtml(fixture, 'clarithmia-reports-2026-11-14');
  assert.match(html, /Distribuição de sentimento/);
  assert.match(html, /Distribuição por canal/);
  assert.match(html, /Distribuição por origem/);
  assert.match(html, /Tópicos recorrentes/);
  assert.match(html, /Feedbacks acompanhados no Inbox/);
  assert.match(html, /Distribuição de urgência/);
  assert.match(html, /Support &quot;VIP&quot;, email; chat/);
  assert.doesNotMatch(html, /<script>alert/);
});
