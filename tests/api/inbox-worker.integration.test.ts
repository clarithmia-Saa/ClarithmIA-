import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import inboxProcess from '../../server/functions/inbox-process.ts';

const baseUrl = 'https://test-project.supabase.co';
const envKeys = ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','INBOX_WORKER_SECRET','GEMINI_API_KEY','REQUEST_DEADLINE_MS'];
const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
before(() => {
  process.env.SUPABASE_URL = baseUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
  process.env.INBOX_WORKER_SECRET = 'worker-test-secret';
  process.env.GEMINI_API_KEY = 'fake-gemini-key';
  process.env.REQUEST_DEADLINE_MS = '30000';
});
after(() => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key]!;
  }
});

const analysis = {
  sentiment_label: 'negative', sentiment_score: -0.7, category: 'Support delay',
  topics: ['response time'], urgency_score: 72, urgency_level: 'high',
  urgency_reasons: ['The deadline is today'], confidence: 0.91,
  summary: 'The customer reports an unresolved delay.',
  analysis_model: 'gemini/gemini-test-model',
  analysis_schema_version: 'clarithmia.feedback.v1',
  analysis_details: { intent: { label: 'complaint' } },
  synced_at: '2026-12-11T12:00:00.000Z',
};
const feedback = {
  id: 101, organization_id: 'org-test-a', source: 'manual', channel: 'web',
  external_id: 'external-101', author_name: 'Test customer', author_handle: null,
  subject: 'Support delay', text: 'I am unhappy with the delay.',
  rating: null, url: null, language: 'en', metadata: {},
  created_at: '2026-12-11T11:00:00.000Z', received_at: '2026-12-11T11:00:00.000Z',
  ...analysis, analysis_status: 'completed', reply_status: 'pending',
};
const job = (attempt_count = 1, job_mode = 'full') => ({
  id: 'job-test-101', organization_id: 'org-test-a', feedback_id: 101, attempt_count, job_mode,
});
type JsonRecord = Record<string, unknown>;
const response = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});
const request = () => new Request('https://local.test/api/inbox-ai-process', {
  method: 'POST', headers: { authorization: 'Bearer worker-test-secret' },
});
const parseBody = (init: RequestInit | undefined): JsonRecord => init?.body ? JSON.parse(String(init.body)) as JsonRecord : {};

describe('Inbox worker integration (mocked Supabase REST and Gemini)', { concurrency: false }, () => {
  it('retries reply generation using persisted analysis without calling Gemini for analysis again', async () => {
    let claimCount = 0;
    let geminiCalls = 0;
    const feedbackPatches: JsonRecord[] = [];
    const replyInserts: JsonRecord[] = [];
    const suggestionInserts: JsonRecord[] = [];
    const jobPatches: JsonRecord[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) {
        claimCount += 1;
        return response([job(claimCount, 'full')]);
      }
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([feedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'GET') return response([]);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'GET') return response([]);
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') {
        feedbackPatches.push(parseBody(init)); return response(null, 204);
      }
      if (url.pathname === '/rest/v1/rpc/fail_inbox_ai_job') return response(null, 204);
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') {
        jobPatches.push(parseBody(init)); return response(null, 204);
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        geminiCalls += 1;
        if (geminiCalls === 1) return response({ error: { message: 'simulated quota limit' } }, 429);
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Thank you for explaining the delay. Our team will review this feedback.' }) }] } }] });
      }
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'POST') {
        replyInserts.push(parseBody(init)); return response(null, 201);
      }
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'POST') {
        suggestionInserts.push(parseBody(init)); return response(null, 201);
      }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const first = await inboxProcess(request());
      assert.equal(first.status, 200);
      assert.deepEqual(await first.json().then((x) => ({ completed: x.completed, failed: x.failed })), { completed: 0, failed: 1 });
      const failurePatch = feedbackPatches.find((patch) => patch.reply_status === 'retryable_failed');
      assert.deepEqual(failurePatch, { analysis_status: 'completed', reply_status: 'retryable_failed' });
      assert.equal(geminiCalls, 1);
      assert.equal(jobPatches.length, 0);

      const second = await inboxProcess(request());
      assert.equal(second.status, 200);
      assert.deepEqual(await second.json().then((x) => ({ completed: x.completed, failed: x.failed })), { completed: 1, failed: 0 });
      assert.equal(geminiCalls, 2, 'only the reply stage should call Gemini on each attempt');
      assert.equal(replyInserts.length, 1);
      assert.equal(suggestionInserts.length, 1);
      assert.equal(replyInserts[0].body, 'Thank you for explaining the delay. Our team will review this feedback.');
      assert.ok(feedbackPatches.some((patch) => patch.reply_status === 'draft_available'));
      assert.equal(jobPatches.length, 1);
      assert.equal(jobPatches[0].status, 'completed');
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('preserves an existing human-edited draft and reuses it in the suggestion', async () => {
    const humanDraft = 'Human edited: please contact the customer with the verified update.';
    let geminiCalls = 0;
    const replyPosts: JsonRecord[] = [];
    const suggestionPatches: JsonRecord[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job()]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([feedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'GET') return response([{ id: 'draft-1', body: humanDraft, context_snapshot: { model: 'human-reviewed' } }]);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'GET') return response([{ id: 'suggestion-1' }]);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'PATCH') {
        suggestionPatches.push(parseBody(init)); return response(null, 204);
      }
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') return response(null, 204);
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      if (url.hostname === 'generativelanguage.googleapis.com') { geminiCalls += 1; return response({}); }
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'POST') { replyPosts.push(parseBody(init)); return response(null, 201); }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const result = await inboxProcess(request());
      assert.equal(result.status, 200);
      assert.equal(geminiCalls, 0);
      assert.equal(replyPosts.length, 0);
      assert.equal(suggestionPatches.length, 1);
      assert.equal((suggestionPatches[0].payload as JsonRecord).reply, humanDraft);
      assert.equal(suggestionPatches[0].model_name, 'human-reviewed');
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('completes analysis_only jobs without generating or mutating reply state', async () => {
    const feedbackPatches: JsonRecord[] = [];
    let geminiCalls = 0;
    let replyReads = 0;
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job(1, 'analysis_only')]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([feedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') { feedbackPatches.push(parseBody(init)); return response(null, 204); }
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      if (url.hostname === 'generativelanguage.googleapis.com') { geminiCalls += 1; return response({}); }
      if (url.pathname === '/rest/v1/inbox_replies') { replyReads += 1; return response([]); }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const result = await inboxProcess(request());
      assert.equal(result.status, 200);
      assert.equal(geminiCalls, 0);
      assert.equal(replyReads, 0);
      assert.ok(feedbackPatches.every((patch) => !('reply_status' in patch)));
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('marks analysis and reply failed independently when analysis provider call fails', async () => {
    const feedbackPatches: JsonRecord[] = [];
    let geminiCalls = 0;
    const incompleteFeedback = { ...feedback, analysis_schema_version: null, analysis_model: null, summary: null };
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job()]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([incompleteFeedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') { feedbackPatches.push(parseBody(init)); return response(null, 204); }
      if (url.pathname === '/rest/v1/rpc/fail_inbox_ai_job') return response(null, 204);
      if (url.hostname === 'generativelanguage.googleapis.com') { geminiCalls += 1; return response({ error: { message: 'simulated quota limit' } }, 429); }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const result = await inboxProcess(request());
      assert.equal(result.status, 200);
      assert.equal(geminiCalls, 1);
      assert.ok(feedbackPatches.some((patch) => patch.analysis_status === 'processing' && patch.reply_status === 'pending'));
      assert.ok(feedbackPatches.some((patch) => patch.analysis_status === 'retryable_failed' && patch.reply_status === 'retryable_failed'));
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('recovers the authoritative human-edited draft after a concurrent insert wins', async () => {
    const winningDraft = 'Human edited concurrent winner; do not overwrite.';
    let draftReads = 0;
    let draftInserts = 0;
    const suggestionPosts: JsonRecord[] = [];
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job()]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([feedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'GET') {
        draftReads += 1;
        return response(draftReads === 1 ? [] : [{ id: 'draft-winner', body: winningDraft, context_snapshot: { model: 'human-reviewed' } }]);
      }
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'POST') {
        draftInserts += 1;
        return response({ code: '23505', message: 'unique constraint' }, 409);
      }
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'GET') return response([]);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'POST') { suggestionPosts.push(parseBody(init)); return response(null, 201); }
      if (url.hostname === 'generativelanguage.googleapis.com') return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Generated candidate draft.' }) }] } }] });
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') return response(null, 204);
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const result = await inboxProcess(request());
      assert.equal(result.status, 200);
      assert.equal(draftInserts, 1);
      assert.equal(draftReads, 2);
      assert.equal(suggestionPosts.length, 1);
      assert.equal((suggestionPosts[0].payload as JsonRecord).reply, winningDraft);
      assert.equal(suggestionPosts[0].model_name, 'human-reviewed');
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('serializes concurrent workers and reuses one authoritative draft and pending suggestion', async () => {
    let draftReads = 0;
    let draftInserts = 0;
    let suggestionReads = 0;
    let suggestionInserts = 0;
    let suggestionPatches = 0;
    let authoritativeDraft: { id: string; body: string; context_snapshot: JsonRecord } | undefined;
    let authoritativeSuggestion: { id: string; payload: JsonRecord; model_name: string } | undefined;
    let releaseDraftReads!: () => void;
    let releaseSuggestionReads!: () => void;
    const bothDraftReads = new Promise<void>((resolve) => { releaseDraftReads = resolve; });
    const bothSuggestionReads = new Promise<void>((resolve) => { releaseSuggestionReads = resolve; });
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job()]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') return response([feedback]);
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'GET') {
        draftReads += 1;
        if (draftReads === 2) releaseDraftReads();
        await bothDraftReads;
        return response(authoritativeDraft ? [authoritativeDraft] : []);
      }
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'POST') {
        draftInserts += 1;
        if (!authoritativeDraft) {
          authoritativeDraft = { id: 'draft-winner', body: 'Authoritative winning draft', context_snapshot: { model: 'worker-winner' } };
          return response(null, 201);
        }
        return response({ code: '23505', message: 'unique draft constraint' }, 409);
      }
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'GET') {
        suggestionReads += 1;
        if (suggestionReads <= 2) {
          if (suggestionReads === 2) releaseSuggestionReads();
          await bothSuggestionReads;
          return response([]);
        }
        return response(authoritativeSuggestion ? [{ id: authoritativeSuggestion.id }] : []);
      }
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'POST') {
        suggestionInserts += 1;
        if (!authoritativeSuggestion) {
          authoritativeSuggestion = { id: 'suggestion-winner', payload: parseBody(init).payload as JsonRecord, model_name: String(parseBody(init).model_name) };
          return response(null, 201);
        }
        return response({ code: '23505', message: 'unique pending suggestion constraint' }, 409);
      }
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'PATCH') {
        suggestionPatches += 1;
        assert.ok(authoritativeSuggestion);
        authoritativeSuggestion.payload = parseBody(init).payload as JsonRecord;
        authoritativeSuggestion.model_name = String(parseBody(init).model_name);
        return response(null, 204);
      }
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') return response(null, 204);
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      if (url.hostname === 'generativelanguage.googleapis.com') {
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Generated losing candidate.' }) }] } }] });
      }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const [first, second] = await Promise.all([inboxProcess(request()), inboxProcess(request())]);
      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      assert.equal(draftReads, 3, 'both workers read once and the losing insert rereads the winner');
      assert.equal(draftInserts, 2);
      assert.equal(suggestionReads, 3, 'both workers initially miss, then the losing insert rereads the winner');
      assert.equal(suggestionInserts, 2);
      assert.equal(suggestionPatches, 1);
      assert.equal(authoritativeDraft?.body, 'Authoritative winning draft');
      assert.equal(authoritativeSuggestion?.payload.reply, 'Authoritative winning draft');
      assert.equal(authoritativeSuggestion?.model_name, 'worker-winner');
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('recovers after an ambiguous analysis persistence failure without discarding a persisted result', async () => {
    let claimCount = 0;
    let analysisProviderCalls = 0;
    let replyProviderCalls = 0;
    let persisted = false;
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) { claimCount += 1; return response([job(claimCount)]); }
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') {
        return response([{ ...feedback, ...(persisted ? analysis : { analysis_schema_version: null, analysis_model: null, summary: null, analysis_status: 'pending' }) }]);
      }
      if (url.pathname === '/rest/v1/organization_settings') return response([{ language: 'en' }]);
      if (url.pathname === '/rest/v1/organization_subscriptions') return response([{ plan_code: 'pro', status: 'active' }]);
      if (url.pathname === '/rest/v1/billing_plans') return response([{ is_active: true }]);
      if (url.pathname === '/rest/v1/feedback' && method === 'PATCH') {
        const patch = parseBody(init);
        if (patch.analysis_schema_version === 'clarithmia.feedback.v1') {
          persisted = true;
          if (claimCount === 1) return response({ message: 'ambiguous persistence response' }, 503);
        }
        return response(null, 204);
      }
      if (url.pathname === '/rest/v1/rpc/fail_inbox_ai_job') return response(null, 204);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'GET') return response([]);
      if (url.pathname === '/rest/v1/inbox_replies' && method === 'POST') return response(null, 201);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'GET') return response([]);
      if (url.pathname === '/rest/v1/inbox_ai_suggestions' && method === 'POST') return response(null, 201);
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      if (url.hostname === 'generativelanguage.googleapis.com') {
        const body = JSON.parse(String(init?.body ?? '{}')) as JsonRecord;
        const contents = JSON.stringify(body);
        if (!contents.includes('Write one concise, empathetic customer-support reply draft')) {
          analysisProviderCalls += 1;
          return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({
            sentiment: { label: 'negative', score: -0.7 }, category: 'Support delay', topics: ['response time'],
            urgency: { score: 72, level: 'high', reasons: ['The deadline is today'] }, confidence: 0.91,
            summary: 'The customer reports an unresolved delay.', details: { intent: { label: 'complaint' } },
          }) }] } }] });
        }
        replyProviderCalls += 1;
        return response({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'We will review this.' }) }] } }] });
      }
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const first = await inboxProcess(request());
      assert.equal(first.status, 200);
      assert.equal((await first.json()).failed, 1);
      assert.equal(persisted, true);
      const second = await inboxProcess(request());
      assert.equal(second.status, 200);
      assert.equal((await second.json()).completed, 1);
      assert.equal(analysisProviderCalls, 1, 'the completed analysis must be reused after ambiguous persistence response');
      assert.equal(replyProviderCalls, 1);
    } finally {
      fetchMock.mock.restore();
    }
  });

  it('scopes feedback reads to the claimed tenant and does not process a cross-tenant row', async () => {
    let feedbackReads = 0;
    const fetchMock = mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/claim_inbox_ai_jobs')) return response([job()]);
      if (url.pathname === '/rest/v1/feedback' && method === 'GET') {
        feedbackReads += 1;
        assert.equal(url.searchParams.get('organization_id'), 'eq.org-test-a');
        return response([]);
      }
      if (url.pathname === '/rest/v1/inbox_ai_jobs' && method === 'PATCH') return response(null, 204);
      throw new Error('Unexpected mocked request: ' + method + ' ' + url.pathname);
    });
    try {
      const result = await inboxProcess(request());
      assert.equal(result.status, 200);
      assert.equal((await result.json()).completed, 1);
      assert.equal(feedbackReads, 1);
    } finally {
      fetchMock.mock.restore();
    }
  });
});
