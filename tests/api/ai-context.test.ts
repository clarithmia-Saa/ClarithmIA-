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
    assert.deepEqual(result.deep, { a: { b: { c: { d: { e: {} } } } } });
  });
});
