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
    AI_PROVIDER_ORDER: 'gemini',
    GEMINI_API_KEY: 'synthetic-gemini-test-key',
    GEMINI_MODEL: 'test-gemini-model',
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
        assert.equal(url.searchParams.get('limit'), '50');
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
      if (url.hostname === 'generativelanguage.googleapis.com') {
        const body = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
        providerPrompt = body.contents.flatMap((item) => item.parts).map((part) => part.text).join(' ');
        return jsonResponse({ candidates: [{ content: { parts: [{ text: 'O feedback disponível relata lentidão na área de relatórios. A evidência é: “demora muito para carregar”.' }] } }] });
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
    assert.equal(mock.calls.filter((call) => call.url.includes('generativelanguage.googleapis.com')).length, 1);
  });

  it('does not load tenant feedback for an unrelated general question', async () => {
    setupAI();
    let providerPrompt = '';
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/search_knowledge_evidence')) return jsonResponse([]);
      if (url.pathname === '/rest/v1/feedback') {
        throw new Error('General chat must not query workspace feedback.');
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        const body = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
        providerPrompt = body.contents.flatMap((item) => item.parts).map((part) => part.text).join(' ');
        return jsonResponse({ candidates: [{ content: { parts: [{ text: 'TypeScript é uma linguagem tipada construída sobre JavaScript.' }] } }] });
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
    assert.equal(mock.calls.filter((call) => call.url.includes('generativelanguage.googleapis.com')).length, 1);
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
      if (url.hostname === 'generativelanguage.googleapis.com') {
        const body = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
        providerPrompt = body.contents.flatMap((item) => item.parts).map((part) => part.text).join(' ');
        return jsonResponse({ candidates: [{ content: { parts: [{ text: 'Ainda não há feedbacks disponíveis neste workspace para identificar problemas ou tendências.' }] } }] });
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
    assert.equal(mock.calls.filter((call) => call.url.includes('generativelanguage.googleapis.com')).length, 1);
  });

  it('surfaces Gemini rate limiting without retrying or switching providers', async () => {
    restoreEnv = setEnv({
      ...BASE_ENV,
      SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      SUPABASE_ANON_KEY: 'test-anon-key',
      AI_PROVIDER_ORDER: 'gemini',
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
      if (url.hostname === 'generativelanguage.googleapis.com') {
        return jsonResponse({ error: { message: 'synthetic rate limit' } }, 429, { 'retry-after': '2' });
      }
      throw new Error('Unexpected outbound request: ' + url.href + ' ' + String(init.method));
    });
    restoreFetch = mock.restore;

    const response = await aiHandler(chatRequest('Analise os principais problemas relatados pelos usuários.'));
    const payload = await response.json() as Record<string, any>;

    assert.equal(response.status, 429);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, 'AI_RATE_LIMITED');
    assert.equal(mock.calls.filter((call) => call.url.includes('generativelanguage.googleapis.com')).length, 1);
  });

});


const ANALYSIS_FEEDBACK_ID = 901;
const ANALYSIS_VALID_RESPONSE = {
  sentiment: { label: 'negative', score: -0.6 }, category: 'Performance', topics: ['loading time'],
  urgency: { score: 58, level: 'medium', reasons: ['The report loads slowly.'] }, confidence: 0.91,
  summary: 'The user reports slow report loading.',
  sentimentAspects: [{ aspect: 'Loading time', sentiment: 'negative', evidence: ['takes too long'] }],
  details: { intent: { label: 'complaint', confidence: 0.9, evidence: ['takes too long'] }, confidenceNotes: [] },
};
function analyzeRequest(extra: Record<string, unknown> = {}) {
  return new Request('https://clarithmia.test/api/ai', {
    method: 'POST', headers: { authorization: 'Bearer ' + INTERNAL_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'analyze', feedbackId: ANALYSIS_FEEDBACK_ID, ...extra }),
  });
}
function analysisFeedbackRow(overrides: Record<string, unknown> = {}): Record<string, any> {
  return {
    id: ANALYSIS_FEEDBACK_ID, organization_id: ORG_ID, source: 'support', channel: 'email',
    external_id: 'synthetic-analysis-901', author_name: 'Synthetic user', author_handle: null,
    subject: 'Relatórios lentos', text: 'O relatório demora muito para carregar.', rating: 2,
    url: null, language: 'pt', metadata: {}, created_at: '2026-12-01T10:00:00.000Z',
    received_at: '2026-12-01T10:01:00.000Z', synced_at: null, topics: null,
    sentiment_label: null, sentiment_score: null, category: null, urgency_level: null, summary: null,
    urgency_score: null, urgency_reasons: null, confidence: null, analysis_details: null,
    analysis_model: null, analysis_schema_version: null, ...overrides,
  };
}
describe('Feedback analysis persistent cache integration', () => {
  function setupAnalysis() {
    restoreEnv = setEnv({
      ...BASE_ENV, SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key', SUPABASE_ANON_KEY: 'test-anon-key',
      AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'synthetic-gemini-test-key', GEMINI_MODEL: 'test-gemini-model',
    });
  }
  it('persists a cache after analysis and serves a cache hit without a second provider call', async () => {
    setupAnalysis();
    let row = analysisFeedbackRow();
    let providerCalls = 0;
    let patchCalls = 0;
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/rest/v1/feedback' && (init.method ?? 'GET') === 'GET') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        assert.equal(url.searchParams.get('id'), 'eq.' + ANALYSIS_FEEDBACK_ID);
        return jsonResponse([row]);
      }
      if (url.pathname === '/rest/v1/feedback' && init.method === 'PATCH') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        patchCalls += 1;
        row = { ...row, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
        return jsonResponse([row]);
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        providerCalls += 1;
        return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(ANALYSIS_VALID_RESPONSE) }] } }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 120, totalTokenCount: 620 } });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;
    const first = await aiHandler(analyzeRequest());
    const firstPayload = await first.json() as Record<string, any>;
    assert.equal(first.status, 200);
    assert.equal(firstPayload.persisted, true);
    assert.equal(firstPayload.cache.hit, false);
    assert.equal(providerCalls, 1);
    assert.equal(patchCalls, 1);
    assert.equal(typeof (row.analysis_details as Record<string, any>).processingCache.fingerprint, 'string');
    const second = await aiHandler(analyzeRequest());
    const secondPayload = await second.json() as Record<string, any>;
    assert.equal(second.status, 200);
    assert.equal(secondPayload.cache.hit, true);
    assert.equal(secondPayload.analysis.summary, firstPayload.analysis.summary);
    assert.equal(secondPayload.analysis.telemetry.totalTokens, 620);
    assert.equal(providerCalls, 1);
    assert.equal(patchCalls, 1);
  });
  it('invalidates cache after feedback content changes and honors forced reanalysis', async () => {
    setupAnalysis();
    let row = analysisFeedbackRow();
    let providerCalls = 0;
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/rest/v1/feedback' && (init.method ?? 'GET') === 'GET') return jsonResponse([row]);
      if (url.pathname === '/rest/v1/feedback' && init.method === 'PATCH') {
        row = { ...row, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
        return jsonResponse([row]);
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        providerCalls += 1;
        return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(ANALYSIS_VALID_RESPONSE) }] } }] });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;
    const initial = await aiHandler(analyzeRequest());
    assert.equal(initial.status, 200);
    assert.equal(providerCalls, 1);
    row = { ...row, text: 'O relatório agora demora ainda mais para carregar.' };
    const changed = await aiHandler(analyzeRequest());
    assert.equal(changed.status, 200);
    assert.equal(providerCalls, 2);
    const forced = await aiHandler(analyzeRequest({ forceReanalysis: true }));
    assert.equal(forced.status, 200);
    assert.equal(providerCalls, 3);
  });
  it('ignores expired cache entries and keeps the workspace filter on every read/write', async () => {
    setupAnalysis();
    let row = analysisFeedbackRow();
    let providerCalls = 0;
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/rest/v1/feedback' && (init.method ?? 'GET') === 'GET') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        return jsonResponse([row]);
      }
      if (url.pathname === '/rest/v1/feedback' && init.method === 'PATCH') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        row = { ...row, ...(JSON.parse(String(init.body)) as Record<string, unknown>) };
        return jsonResponse([row]);
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        providerCalls += 1;
        return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(ANALYSIS_VALID_RESPONSE) }] } }] });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;
    const first = await aiHandler(analyzeRequest());
    assert.equal(first.status, 200);
    const details = row.analysis_details as Record<string, any>;
    row = { ...row, analysis_details: { ...details, processingCache: { ...details.processingCache, cachedAt: '2020-01-01T00:00:00.000Z' } } };
    const expired = await aiHandler(analyzeRequest());
    assert.equal(expired.status, 200);
    assert.equal(providerCalls, 2);
  });
  it('does not overwrite a feedback edited while the model is processing', async () => {
    setupAnalysis();
    const row = analysisFeedbackRow();
    let providerCalls = 0;
    let patchQuery = '';
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/rest/v1/feedback' && (init.method ?? 'GET') === 'GET') return jsonResponse([row]);
      if (url.pathname === '/rest/v1/feedback' && init.method === 'PATCH') {
        patchQuery = url.search;
        return jsonResponse([]);
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        providerCalls += 1;
        return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(ANALYSIS_VALID_RESPONSE) }] } }] });
      }
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;
    const response = await aiHandler(analyzeRequest());
    const payload = await response.json() as Record<string, any>;
    assert.equal(response.status, 409);
    assert.equal(payload.error.code, 'FEEDBACK_CHANGED_DURING_ANALYSIS');
    assert.equal(providerCalls, 1);
    assert.equal(new URLSearchParams(patchQuery).get('text'), 'eq.\"O relatório demora muito para carregar.\"');
  });

});
