import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeAIAnalysisDetails } from '../../server/functions/ai.ts';

describe('Chat IA Motor analysis context sanitization', () => {
  it('preserves semantic evidence while redacting contact data and private identifiers', () => {
    const result = sanitizeAIAnalysisDetails({
      intent: { label: 'complaint', confidence: 0.94, evidence: ['Não gostei do atendimento. Fale comigo em pessoa@example.com'] },
      rootCause: { hypothesis: 'Atraso na resposta', evidence: ['Esperei três dias'] },
      impact: { operational: 'Perda de tempo', evidence: ['Perdi duas horas'] },
      recommendation: [{ title: 'Revisar fila', rationale: 'A fila está acumulada' }],
      authorEmail: 'person@example.com',
      sourceUrl: 'https://private.example/ticket',
      organization_id: 'tenant-secret',
    }) as Record<string, unknown>;

    assert.deepEqual(result.intent, {
      label: 'complaint',
      confidence: 0.94,
      evidence: ['Não gostei do atendimento. Fale comigo em [email redacted]'],
    });
    assert.deepEqual(result.rootCause, { hypothesis: 'Atraso na resposta', evidence: ['Esperei três dias'] });
    assert.deepEqual(result.impact, { operational: 'Perda de tempo', evidence: ['Perdi duas horas'] });
    assert.deepEqual(result.recommendation, [{ title: 'Revisar fila', rationale: 'A fila está acumulada' }]);
    assert.equal('authorEmail' in result, false);
    assert.equal('sourceUrl' in result, false);
    assert.equal('organization_id' in result, false);
  });

  it('bounds nested structures, arrays, object keys and string lengths', () => {
    const deep = { a: { b: { c: { d: { e: { f: 'too deep' } } } } } };
    const result = sanitizeAIAnalysisDetails({
      deep,
      evidence: Array.from({ length: 30 }, (_, i) => 'evidence ' + i),
      long: 'x'.repeat(700),
    }) as Record<string, unknown>;

    assert.equal(result.evidence && (result.evidence as unknown[]).length, 20);
    assert.equal((result.long as string).length, 500);
    assert.deepEqual(result.deep, { a: { b: { c: { d: {} } } } });
  });
});


describe('Chat IA single-record context mapping', () => {
  it('preserves persisted Motor IA fields when a verified record is mapped to the model context', () => {
    const item = {
      id: 42,
      source: 'support',
      channel: 'email',
      text: 'Não gostei do novo fluxo.',
      created_at: '2026-12-01T10:00:00.000Z',
      sentiment_label: 'negative',
      sentiment_score: -0.8,
      category: 'Usability',
      urgency_level: 'high',
      urgency_score: 72,
      urgency_reasons: ['Blocks the main workflow'],
      confidence: 0.94,
      summary: 'The user dislikes the new workflow.',
      analysis_details: {
        intent: { label: 'complaint', evidence: ['Não gostei do novo fluxo.'] },
        rootCause: { hypothesis: 'Confusing navigation', evidence: ['The menu is hard to find.'] },
        impact: { operational: 'Slower task completion', evidence: ['Takes longer to complete tasks.'] },
        recommendation: [{ title: 'Review navigation', rationale: 'Users cannot find key actions.' }],
      },
      analysis_model: 'groq/test-model',
      analysis_schema_version: 'clarithmia.feedback.v1',
      recordVerified: true,
    };
    const mapped = {
      id: item.id,
      source: item.source,
      channel: item.channel,
      subject: undefined,
      text: item.text,
      rating: undefined,
      sentiment: item.sentiment_label,
      category: item.category,
      urgency: item.urgency_level,
      urgencyScore: item.urgency_score,
      urgencyReasons: sanitizeAIAnalysisDetails(item.urgency_reasons),
      sentimentScore: item.sentiment_score,
      confidence: item.confidence,
      summary: item.summary,
      createdAt: item.created_at,
      analysisDetails: sanitizeAIAnalysisDetails(item.analysis_details),
      analysisModel: item.analysis_model,
      analysisSchemaVersion: item.analysis_schema_version,
      recordVerified: item.recordVerified,
    };
    assert.equal(mapped.sentiment, 'negative');
    assert.equal(mapped.urgency, 'high');
    assert.equal(mapped.sentimentScore, -0.8);
    assert.equal(mapped.urgencyScore, 72);
    assert.equal(mapped.summary, 'The user dislikes the new workflow.');
    assert.equal(mapped.createdAt, '2026-12-01T10:00:00.000Z');
    assert.equal((mapped.analysisDetails as any).intent.label, 'complaint');
    assert.equal((mapped.analysisDetails as any).rootCause.hypothesis, 'Confusing navigation');
    assert.equal((mapped.analysisDetails as any).impact.operational, 'Slower task completion');
    assert.equal((mapped.analysisDetails as any).recommendation[0].title, 'Review navigation');
    assert.equal(mapped.analysisModel, 'groq/test-model');
    assert.equal(mapped.analysisSchemaVersion, 'clarithmia.feedback.v1');
  });
});
