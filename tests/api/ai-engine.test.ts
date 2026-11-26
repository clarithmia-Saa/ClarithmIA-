import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { analyzeFeedbackWithAI, getAIProviderStatus } from '../../server/lib/ai-engine.ts';
import type { NormalizedFeedback } from '../../server/lib/types.ts';
import { mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

const feedback: NormalizedFeedback = {
  id: '101', dedupeKey: 'support:ext-101', source: 'support', channel: 'email', externalId: 'ext-101',
  author: { name: 'Private Person', email: 'person@example.com' },
  subject: 'Help needed from person@example.com',
  text: 'The support was kind, but I waited three days. Call +1 555 123 4567. See https://private.example/ticket/1',
  rating: 2, createdAt: '2026-11-25T10:00:00.000Z', receivedAt: '2026-11-25T10:01:00.000Z', metadata: {},
};

const validAnalysis = {
  sentiment: { label: 'negative', score: -0.4 }, category: 'Support delay', topics: ['response time'],
  urgency: { score: 67, level: 'high', reasons: ['Three-day wait'] }, confidence: 0.91,
  summary: 'Customer appreciates the support but is dissatisfied with the delay.',
  details: { intent: { label: 'complaint', confidence: 0.95, evidence: ['waited three days'] }, confidenceNotes: [] },
};

describe('central AI provider engine', () => {
  it('uses Groq for real workspace data and redacts contact data before sending', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq,gemini', GROQ_API_KEY: 'groq-test-key', GEMINI_API_KEY: 'gemini-test-key',
      AI_GEMINI_REAL_DATA_ENABLED: 'false', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true', GROQ_MODEL: 'openai/gpt-oss-120b',
    });
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'api.groq.com');
      const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
      const serialized = JSON.stringify(request.messages);
      assert.ok(!serialized.includes('person@example.com'));
      assert.ok(!serialized.includes('+1 555 123 4567'));
      assert.ok(!serialized.includes('private.example'));
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validAnalysis) } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'negative');
    assert.equal(result.model, 'groq/openai/gpt-oss-120b');
    assert.equal(result.schemaVersion, 'clarithmia.feedback.v1');
    assert.equal(mock.calls.length, 1);
  });

  it('does not send real workspace data to Gemini unless explicitly enabled', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'gemini-test-key', AI_GEMINI_REAL_DATA_ENABLED: 'false',
    });
    const mock = mockFetch(() => { throw new Error('Gemini must not be called'); });
    restoreFetch = mock.restore;
    await assert.rejects(
      analyzeFeedbackWithAI(feedback, Date.now() + 7000),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AI_PROVIDER_NOT_CONFIGURED',
    );
    assert.equal(mock.calls.length, 0);
  });

  it('falls back from a rate-limited Groq provider to Gemini only when explicitly enabled', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq,gemini', GROQ_API_KEY: 'groq-test-key', GEMINI_API_KEY: 'gemini-test-key',
      AI_GEMINI_REAL_DATA_ENABLED: 'true', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((url) => {
      if (url.hostname === 'api.groq.com') return new Response('{}', { status: 429 });
      if (url.hostname === 'generativelanguage.googleapis.com') {
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(validAnalysis) }] } }] }), { status: 200 });
      }
      throw new Error('Unexpected AI provider');
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.model, 'gemini/gemini-3.8-flash');
    assert.equal(mock.calls.length, 2);
  });

  it('reports provider configuration without exposing API keys', () => {
    restoreEnv = setEnv({ GROQ_API_KEY: 'secret-groq-key', GEMINI_API_KEY: 'secret-gemini-key' });
    const status = getAIProviderStatus();
    assert.equal(status.groq.configured, true);
    assert.equal(status.gemini.configured, true);
    assert.equal(JSON.stringify(status).includes('secret-'), false);
  });
});
