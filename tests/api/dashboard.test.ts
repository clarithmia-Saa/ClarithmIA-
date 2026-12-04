import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import dashboard from '../../server/functions/dashboard.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const ORG_ID = '123e4567-e89b-42d3-a456-426614174001';
const OTHER_ORG = '123e4567-e89b-42d3-a456-426614174002';
const TOKEN = 'header.payload.signature';
let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'public-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'server-only-service-key' });
});
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

function mockSupabase(membership: Array<Record<string, unknown>>, rpcStatus = 200) {
  const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
  const mock = mockFetch((url, init) => {
    calls.push({ url: url.href, headers: Object.fromEntries(new Headers(init.headers).entries()), ...(typeof init.body === 'string' ? { body: init.body } : {}) });
    if (url.pathname === '/auth/v1/user') return jsonResponse({ id: USER_ID });
    if (url.pathname === '/rest/v1/organization_members') {
      const requestedOrg = url.searchParams.get('organization_id')?.replace(/^eq\./, '');
      return jsonResponse(requestedOrg ? membership.filter((item) => item.organization_id === requestedOrg) : membership);
    }
    if (url.pathname === '/rest/v1/rpc/dashboard_analytics') {
      return jsonResponse({
        period: { from: '2026-11-01T00:00:00.000Z', to: '2026-11-12T00:00:00.000Z', timezone: 'UTC' },
        kpis: { total_feedback: 12, positive_percent: 50, high_urgency_count: 2, critical_count: 1 },
        sentiment: { positive: 6, neutral: 3, negative: 3 },
        series: [],
        collective_topics: { minimum_feedback: 3, total_patterns: 1, items: [{ key: 'onboarding', label: 'Onboarding', feedback_count: 4, active_days: 3, first_seen: '2026-11-02T00:00:00.000Z', last_seen: '2026-11-10T00:00:00.000Z', sentiment: { positive: 1, neutral: 1, negative: 2 }, evidence: [{ feedback_id: 12, created_at: '2026-11-10T00:00:00.000Z', excerpt: 'O onboarding falha ao salvar.' }] }] },
        integrations: { total: 1, connected: 1, error: 0, pending: 0, items: [] },
      }, rpcStatus);
    }
    return jsonResponse({ message: 'unexpected request' }, 404);
  });
  restoreFetch = mock.restore;
  return calls;
}
function request(query = 'from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z') {
  return new Request('https://app.test/api/dashboard?' + query, { headers: { authorization: 'Bearer ' + TOKEN, 'x-organization-id': ORG_ID } });
}

describe('Dashboard analytics API', () => {
  it('returns aggregated analytics using the authenticated user token, never the service role', async () => {
    const calls = mockSupabase([{ organization_id: ORG_ID, role: 'admin' }]);
    const response = await dashboard(request());
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.ok, true);
    assert.equal(result.analytics.kpis.total_feedback, 12);
    assert.equal(result.analytics.collective_topics.minimum_feedback, 3);
    assert.equal(result.analytics.collective_topics.items[0].feedback_count, 4);
    assert.equal(result.analytics.collective_topics.items[0].evidence[0].feedback_id, 12);
    const rpc = calls.find((call) => call.url.includes('/rpc/dashboard_analytics'));
    assert.ok(rpc);
    assert.equal(rpc.headers.authorization, 'Bearer ' + TOKEN);
    assert.equal(rpc.headers.apikey, 'public-anon-key');
    assert.equal(rpc.headers.authorization.includes('server-only-service-key'), false);
    assert.deepEqual(JSON.parse(rpc.body ?? '{}'), {
      p_organization_id: ORG_ID,
      p_from: '2026-11-01T00:00:00.000Z',
      p_to: '2026-11-12T00:00:00.000Z',
      p_source: null,
    });
  });

  it('does not call analytics for an organization the user does not belong to', async () => {
    const calls = mockSupabase([{ organization_id: OTHER_ORG, role: 'admin' }]);
    const response = await dashboard(request());
    assert.equal(response.status, 403);
    assert.equal(calls.some((call) => call.url.includes('/rpc/dashboard_analytics')), false);
  });

  it('requires a real Supabase session even if an internal key is configured', async () => {
    const response = await dashboard(new Request('https://app.test/api/dashboard?from=2026-11-01T00:00:00Z&to=2026-11-12T00:00:00Z', {
      headers: { 'x-api-key': 'internal-test-key-123456', 'x-organization-id': ORG_ID },
    }));
    assert.equal(response.status, 401);
  });

  it('rejects invalid, reversed and oversized periods before the RPC call', async () => {
    const calls = mockSupabase([{ organization_id: ORG_ID, role: 'admin' }]);
    for (const query of [
      'from=invalid&to=2026-11-12T00%3A00%3A00Z',
      'from=2026-11-12T00%3A00%3A00Z&to=2026-11-01T00%3A00%3A00Z',
      'from=2025-01-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z',
    ]) {
      const response = await dashboard(request(query));
      assert.equal(response.status, 400);
    }
    assert.equal(calls.some((call) => call.url.includes('/rpc/dashboard_analytics')), false);
  });

  it('forwards an optional source filter', async () => {
    const calls = mockSupabase([{ organization_id: ORG_ID, role: 'viewer' }]);
    const response = await dashboard(request('from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z&source=zendesk'));
    assert.equal(response.status, 200);
    const rpc = calls.find((call) => call.url.includes('/rpc/dashboard_analytics'));
    assert.equal(JSON.parse(rpc?.body ?? '{}').p_source, 'zendesk');
  });
});
