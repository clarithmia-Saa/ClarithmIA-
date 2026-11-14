import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportsCsv, buildReportsPrintHtml } from '../../src/lib/reports-export.ts';
import type { ReportsData } from '../../src/lib/reports.ts';

const fixture: ReportsData = {
  period: { from: '2026-11-01T00:00:00.000Z', to: '2026-11-14T23:59:59.000Z', timezone: 'UTC' },
  filters: { source: null, channel: 'support, email', sentiment: null, category: 'Billing' },
  kpis: { total_feedback: 2, high_urgency_count: 1, critical_count: 0 },
  sentiment_distribution: {
    positive: { count: 1, percent: 50 }, neutral: { count: 1, percent: 50 }, negative: { count: 0, percent: null },
  },
  channel_distribution: [{ channel: 'Support "VIP", email', count: 2, percent: 100 }],
  urgency_distribution: [{ level: 'high', count: 1, percent: 50 }, { level: 'low', count: 1, percent: 50 }],
  trend: [{ date: '2026-11-14', total: 2, positive: 1, neutral: 1, negative: 0 }],
  availability: { nps: 'blocked_unverified_rating_scale', problem_resolution: 'blocked_missing_resolution_lifecycle' },
};

test('CSV is a rectangular UTF-8 document with locale-aware delimiter and line endings', () => {
  const csv = buildReportsCsv(fixture);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('\r\n'));
  const records = csv.replace(/^\uFEFF/, '').split('\r\n').map(line => line.split(';'));
  assert.ok(records.every(record => record.length === 5));
  assert.match(csv, /2026-11-01/);
  assert.match(csv, /support, email/);
  assert.match(csv, /"Support ""VIP"", email"/);
  assert.match(csv, /"2"/);
  assert.match(csv, /"Indisponível"/);
  assert.match(csv, /"50%"/);
  assert.doesNotMatch(csv, /Tendência diária";"Data"/);
});

test('CSV neutralizes spreadsheet formula injection after whitespace', () => {
  const malicious = { ...fixture, filters: { ...fixture.filters, category: '  =HYPERLINK("https://bad.example")' } };
  const csv = buildReportsCsv(malicious);
  assert.match(csv, /"'  =HYPERLINK/);
});

test('CSV preserves null percentages as empty cells, not zero', () => {
  const csv = buildReportsCsv(fixture);
  assert.match(csv, /"Negativo";"0";""/);
  assert.doesNotMatch(csv, /"Negativo";"0";"0%"/);
});

test('English CSV uses comma delimiter and PDF is responsive on mobile and A4 on print', () => {
  const csv = buildReportsCsv(fixture, 'en-US');
  assert.match(csv, /"Section","Indicator","Count"/);
  const html = buildReportsPrintHtml(fixture, 'clarithmia-reports-2026-11-14', 'en-US');
  assert.match(html, /max-width:900px/);
  assert.match(html, /@media\(max-width:600px\)/);
  assert.match(html, /@page\{size:A4/);
  assert.match(html, /window\.print/);
});

test('PDF print document escapes untrusted values and includes report sections', () => {
  const html = buildReportsPrintHtml(fixture, 'clarithmia-reports-2026-11-14');
  assert.match(html, /Distribuição de sentimento/);
  assert.match(html, /Distribuição por canal/);
  assert.match(html, /Distribuição de urgência/);
  assert.match(html, /Support &quot;VIP&quot;, email/);
  assert.doesNotMatch(html, /<script>alert/);
});
