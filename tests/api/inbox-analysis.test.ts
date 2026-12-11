import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { restorePersistedAnalysis } from '../../server/lib/inbox-analysis.ts';

const validRow = {
  sentiment_label: 'negative' as const,
  sentiment_score: -0.7,
  category: 'Support delay',
  topics: ['response time'],
  urgency_score: 72,
  urgency_level: 'high' as const,
  urgency_reasons: ['The deadline is today'],
  confidence: 0.91,
  summary: 'The customer reports an unresolved delay.',
  analysis_model: 'gemini/gemini-test-model',
  analysis_schema_version: 'clarithmia.feedback.v1',
  analysis_details: { intent: { label: 'complaint' } },
  synced_at: '2026-12-11T12:00:00.000Z',
  received_at: '2026-12-11T11:00:00.000Z',
};

describe('restorePersistedAnalysis', () => {
  it('restores a complete analysis from the current schema without requiring another provider call', () => {
    const result = restorePersistedAnalysis(validRow);
    assert.ok(result);
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.equal(result.sentiment.label, 'negative');
    assert.equal(result.urgency.inboxLevel, 'high');
    assert.equal(result.schemaVersion, 'clarithmia.feedback.v1');
    assert.deepEqual(result.details, validRow.analysis_details);
    assert.equal(result.processingMs, 0);
  });

  it('rejects stale schema versions so the worker can safely re-analyze', () => {
    assert.equal(restorePersistedAnalysis({ ...validRow, analysis_schema_version: 'clarithmia.feedback.v0' }), null);
  });

  it('rejects partial or malformed analysis rather than treating it as completed', () => {
    assert.equal(restorePersistedAnalysis({ ...validRow, summary: null }), null);
    assert.equal(restorePersistedAnalysis({ ...validRow, urgency_reasons: null }), null);
    assert.equal(restorePersistedAnalysis({ ...validRow, sentiment_score: Number.NaN }), null);
    assert.equal(restorePersistedAnalysis({ ...validRow, topics: ['valid', 42] as unknown as string[] }), null);
  });
});
