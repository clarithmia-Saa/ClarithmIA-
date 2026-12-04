import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapFeedbackContext, sanitizeAIAnalysisDetails } from '../../server/functions/ai.ts';
import { answerWorkspaceQuestion } from '../../server/lib/ai-engine.ts';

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
    const mapped = mapFeedbackContext({
      id: 42, source: 'support', channel: 'email', text: 'Não gostei do novo fluxo.',
      created_at: '2026-12-01T10:00:00.000Z', sentiment_label: 'negative', sentiment_score: -0.8,
      category: 'Usability', urgency_level: 'high', urgency_score: 72,
      urgency_reasons: ['Blocks the main workflow'], confidence: 0.94,
      summary: 'The user dislikes the new workflow.',
      analysis_details: {
        intent: { label: 'complaint', evidence: ['Não gostei do novo fluxo.'] },
        rootCause: { hypothesis: 'Confusing navigation', evidence: ['The menu is hard to find.'] },
        impact: { operational: 'Slower task completion', evidence: ['Takes longer to complete tasks.'] },
        recommendation: [{ title: 'Review navigation', rationale: 'Users cannot find key actions.' }],
      },
      analysis_model: 'groq/test-model', analysis_schema_version: 'clarithmia.feedback.v1',
      recordVerified: true,
    });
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
    assert.equal(mapped.recordVerified, true);
  });
});


describe('Chat IA end-to-end Motor IA context handoff', () => {
  it('sends persisted Motor IA evidence through the real Chat prompt to the configured provider', async () => {
    const envNames = [
      'AI_PROVIDER_ORDER', 'GROQ_API_KEY', 'GROQ_MODEL',
      'AI_GROQ_REAL_DATA_ENABLED', 'AI_GROQ_ZDR_CONFIRMED',
    ] as const;
    const previousEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
    const originalFetch = globalThis.fetch;
    const expectedAnswer = 'A análise aponta uma reclamação sobre navegação; a hipótese e os impactos devem ser tratados conforme as evidências citadas.';
    let capturedPrompt = '';

    try {
      process.env.AI_PROVIDER_ORDER = 'groq';
      process.env.GROQ_API_KEY = 'test-provider-key';
      process.env.GROQ_MODEL = 'test-context-model';
      process.env.AI_GROQ_REAL_DATA_ENABLED = 'true';
      process.env.AI_GROQ_ZDR_CONFIRMED = 'true';

      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        assert.match(String(input), /api\.groq\.com\/openai\/v1\/chat\/completions$/);
        const requestBody = JSON.parse(String(init?.body)) as {
          messages?: Array<{ role: string; content: string }>;
        };
        capturedPrompt = requestBody.messages?.find((message) => message.role === 'user')?.content ?? '';
        return new Response(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: expectedAnswer } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as typeof fetch;

      const mapped = mapFeedbackContext({
        id: 842, source: 'support', channel: 'email',
        text: 'Não gostei da nova navegação. O menu fica escondido. Contato: cliente@example.com',
        created_at: '2026-12-01T10:00:00.000Z',
        sentiment_label: 'negative', sentiment_score: -0.82,
        category: 'Usability', urgency_level: 'high', urgency_score: 71,
        urgency_reasons: ['The main workflow is blocked'],
        confidence: 0.91, summary: 'O usuário relata insatisfação com a navegação.',
        analysis_details: {
          intent: { label: 'complaint', confidence: 0.96, evidence: ['Não gostei da nova navegação.'] },
          rootCause: { hypothesis: 'Menu com baixa visibilidade', evidence: ['O menu fica escondido.'], needsInvestigation: true },
          impact: { experience: 'Dificuldade para localizar ações', evidence: ['O menu fica escondido.'] },
          recommendations: [{
            action: 'investigate', title: 'Revisar visibilidade do menu',
            rationale: 'A navegação dificulta localizar ações.',
            evidence: ['O menu fica escondido.'],
          }],
        },
        analysis_model: 'groq/motor-test', analysis_schema_version: 'clarithmia.feedback.v1',
        recordVerified: true,
      });

      const response = await answerWorkspaceQuestion(
        'Analise este feedback e explique a intenção, a possível causa, o impacto e a recomendação.',
        {
          workspaceId: 'workspace-test',
          scope: 'single_verified_record',
          feedbackCountInContext: 1,
          totalFeedbackCount: null,
          sampleIsComplete: false,
          note: 'Exactly one verified record was retrieved from this organization.',
          feedbacks: [mapped],
        },
        Date.now() + 10_000,
      );

      assert.equal(response.answer, expectedAnswer);
      assert.equal(response.model, 'groq/test-context-model');
      assert.ok(capturedPrompt.includes('"feedbackCountInPrompt":1'));
      assert.ok(capturedPrompt.includes('"scope":"single_verified_record"'));
      assert.ok(capturedPrompt.includes('"analysisDetails"'));
      assert.ok(capturedPrompt.includes('"label":"complaint"'));
      assert.ok(capturedPrompt.includes('"hypothesis":"Menu com baixa visibilidade"'));
      assert.ok(capturedPrompt.includes('"experience":"Dificuldade para localizar ações"'));
      assert.ok(capturedPrompt.includes('"title":"Revisar visibilidade do menu"'));
      assert.ok(capturedPrompt.includes('Não gostei da nova navegação.'));
      assert.ok(capturedPrompt.includes('[email redacted]'));
      assert.equal(capturedPrompt.includes('cliente@example.com'), false);
    } finally {
      globalThis.fetch = originalFetch;
      for (const name of envNames) {
        const previous = previousEnv[name];
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      }
    }
  });
});
