import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import aiHandler from '../../server/functions/ai.ts';
import { BASE_ENV, INTERNAL_KEY, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

afterEach(() => {
  restoreEnv();
  restoreFetch();
  restoreFetch = () => {};
});

const ORG_ID = 'org_test_default';
const FEEDBACK_TEXT = 'A nova área de relatórios demora muito para carregar. Contato: customer@example.com https://private.example/case/42';

function setupAI() {
  restoreEnv = setEnv({
    ...BASE_ENV,
    SUPABASE_URL: 'https://test-project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    SUPABASE_ANON_KEY: 'test-anon-key',
    AI_PROVIDER_ORDER: 'groq',
    GROQ_API_KEY: 'synthetic-groq-test-key',
    GROQ_MODEL: 'test-chat-model',
    AI_GROQ_REAL_DATA_ENABLED: 'true',
    AI_GROQ_ZDR_CONFIRMED: 'true',
    AI_GROQ_SHARED_LIMITER_ENABLED: 'false',
    GEMINI_API_KEY: undefined,
    GEMINI_MODEL: undefined,
  });
}

function chatRequest(message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return new Request('https://clarithmia.test/api/ai', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + INTERNAL_KEY,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ action: 'chat', message, ...extra }),
  });
}

describe('Chat IA API integration (deterministic provider)', () => {
  it('authenticates the workspace, loads only its feedback, redacts PII and returns the model answer', async () => {
    setupAI();
    let providerPrompt = '';
    const feedbackQueries: URL[] = [];
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/search_knowledge_evidence')) return jsonResponse([]);
      if (url.pathname === '/rest/v1/feedback' && (init.method ?? 'GET') === 'GET') {
        feedbackQueries.push(url);
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        assert.equal(url.searchParams.get('limit'), '250');
        assert.equal(url.searchParams.get('order'), 'created_at.desc');
        return jsonResponse([{
          id: 42,
          organization_id: ORG_ID,
          source: 'support',
          channel: 'email',
          external_id: 'synthetic-42',
          author_name: 'Synthetic user',
          author_handle: null,
          subject: 'Relatórios lentos',
          text: FEEDBACK_TEXT,
          rating: 2,
          url: 'https://private.example/case/42',
          language: 'pt',
          metadata: {},
          created_at: '2026-12-01T10:00:00.000Z',
          received_at: '2026-12-01T10:01:00.000Z',
          sentiment_label: 'negative',
          sentiment_score: -0.7,
          category: 'Performance',
          urgency_level: 'medium',
          summary: 'O usuário relata lentidão.',
          analysis_details: { intent: { label: 'complaint', evidence: ['demora muito para carregar'] } },
        }], 200, { 'content-range': '0-0/1' });
      }
      if (url.hostname === 'api.groq.com') {
        const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
        providerPrompt = body.messages.find((item) => item.role === 'user')?.content ?? '';
        return jsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'O feedback disponível relata lentidão na área de relatórios. A evidência é: “demora muito para carregar”.' } }],
        });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('Analise os principais problemas relatados pelos usuários.'));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(payload.ok, true);
    assert.match(payload.answer, /relata lentidão/i);
    assert.equal(payload.evidenceCount, 1);
    assert.equal(payload.evidenceScope, 'recent_sample');
    assert.equal(payload.evidenceMeta.totalFeedbackCount, 1);
    assert.equal(feedbackQueries[0]?.searchParams.get('organization_id'), 'eq.' + ORG_ID);
    assert.match(providerPrompt, /demora muito para carregar/);
    assert.match(providerPrompt, /recent_sample/);
    assert.match(providerPrompt, /\[email redacted\]/);
    assert.doesNotMatch(providerPrompt, /customer@example\.com/);
    assert.doesNotMatch(providerPrompt, /private\.example/);
    assert.equal(mock.calls.filter((call) => call.url.includes('/rest/v1/feedback')).length, 1);
    assert.equal(mock.calls.filter((call) => call.url.includes('api.groq.com')).length, 1);
  });

  it('does not load tenant feedback for an unrelated general question', async () => {
    setupAI();
    let providerPrompt = '';
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/search_knowledge_evidence')) return jsonResponse([]);
      if (url.pathname === '/rest/v1/feedback') {
        throw new Error('General chat must not query workspace feedback.');
      }
      if (url.hostname === 'api.groq.com') {
        const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
        providerPrompt = body.messages.find((item) => item.role === 'user')?.content ?? '';
        return jsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'TypeScript é uma linguagem tipada construída sobre JavaScript.' } }],
        });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('Explique a diferença entre TypeScript e JavaScript.'));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 200);
    assert.match(payload.answer, /linguagem tipada/i);
    assert.equal(payload.evidenceCount, 0);
    assert.equal(payload.evidenceScope, 'none');
    assert.match(providerPrompt, /No workspace feedback was loaded/i);
    assert.equal(mock.calls.filter((call) => call.url.includes('/rest/v1/feedback')).length, 0);
    assert.equal(mock.calls.filter((call) => call.url.includes('api.groq.com')).length, 1);
  });

  it('rejects a request that attempts to switch the internal credential to another tenant', async () => {
    setupAI();
    const mock = mockFetch(() => {
      throw new Error('A cross-tenant internal request must be rejected before outbound calls.');
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest(
      'Analise os feedbacks.',
      {},
      { 'x-organization-id': 'org_attacker_selected' },
    ));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 401);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, 'UNAUTHORIZED');
    assert.equal(mock.calls.length, 0);
  });

  it('rejects missing credentials before reading workspace data or contacting a provider', async () => {
    setupAI();
    const mock = mockFetch(() => {
      throw new Error('Unauthenticated requests must not make outbound calls.');
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(new Request('https://clarithmia.test/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'chat', message: 'Olá' }),
    }));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 401);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, 'UNAUTHORIZED');
    assert.equal(mock.calls.length, 0);
  });

  it('rejects invalid chat payloads before any provider or database request', async () => {
    setupAI();
    const mock = mockFetch(() => {
      throw new Error('Invalid chat payloads must not make outbound calls.');
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('   '));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 400);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, 'INVALID_MESSAGE');
    assert.equal(mock.calls.length, 0);
  });

  it('handles an empty workspace sample without inventing feedback evidence', async () => {
    setupAI();
    let providerPrompt = '';
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/search_knowledge_evidence')) return jsonResponse([]);
      if (url.pathname === '/rest/v1/feedback') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        return jsonResponse([], 200, { 'content-range': '*/0' });
      }
      if (url.hostname === 'api.groq.com') {
        const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
        providerPrompt = body.messages.find((item) => item.role === 'user')?.content ?? '';
        return jsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'Ainda não há feedbacks disponíveis neste workspace para identificar problemas ou tendências.' } }],
        });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('Quais são os principais problemas relatados pelos usuários?'));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(payload.evidenceCount, 0);
    assert.equal(payload.evidenceScope, 'recent_sample');
    assert.equal(payload.evidenceMeta.totalFeedbackCount, 0);
    assert.match(providerPrompt, /feedbacks.*0|feedbackCountInPrompt.*0/i);
    assert.match(payload.answer, /não há feedbacks disponíveis/i);
    assert.equal(mock.calls.filter((call) => call.url.includes('/rest/v1/feedback')).length, 1);
    assert.equal(mock.calls.filter((call) => call.url.includes('api.groq.com')).length, 1);
  });

  it('surfaces Groq rate limiting and never falls back to Gemini for workspace data', async () => {
    setupAI();
    restoreEnv = setEnv({
      ...BASE_ENV,
      SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      SUPABASE_ANON_KEY: 'test-anon-key',
      AI_PROVIDER_ORDER: 'groq,gemini',
      GROQ_API_KEY: 'synthetic-groq-test-key',
      GROQ_MODEL: 'test-chat-model',
      AI_GROQ_REAL_DATA_ENABLED: 'true',
      AI_GROQ_ZDR_CONFIRMED: 'true',
      AI_GROQ_SHARED_LIMITER_ENABLED: 'false',
      GEMINI_API_KEY: 'synthetic-gemini-test-key',
      GEMINI_MODEL: 'test-gemini-model',
    });
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/search_knowledge_evidence')) return jsonResponse([]);
      if (url.pathname === '/rest/v1/feedback') {
        return jsonResponse([{
          id: 42, organization_id: ORG_ID, source: 'support', channel: 'email',
          external_id: 'synthetic-42', author_name: 'Synthetic user', author_handle: null,
          subject: 'Relatórios lentos', text: 'O relatório demora para carregar.',
          rating: 2, url: null, language: 'pt', metadata: {}, created_at: '2026-12-01T10:00:00.000Z',
          received_at: '2026-12-01T10:01:00.000Z',
        }], 200, { 'content-range': '0-0/1' });
      }
      if (url.hostname === 'api.groq.com') {
        return jsonResponse({ error: { message: 'synthetic rate limit' } }, 429, { 'retry-after': '2' });
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        throw new Error('Real workspace data must never fall back to Gemini.');
      }
      throw new Error('Unexpected outbound request: ' + url.href + ' ' + String(init.method));
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('Analise os principais problemas relatados pelos usuários.'));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 429);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, 'AI_RATE_LIMITED');
    assert.equal(mock.calls.filter((call) => call.url.includes('api.groq.com')).length, 1);
    assert.equal(mock.calls.filter((call) => call.url.includes('generativelanguage.googleapis.com')).length, 0);
  });

});
