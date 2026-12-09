import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import reports from '../../server/functions/reports.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const ORG_A = '123e4567-e89b-42d3-a456-426614174001';
const ORG_B = '123e4567-e89b-42d3-a456-426614174002';
const TOKEN = 'header.payload.signature';
let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'public-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'server-only-service-key' });
});
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

const populated = {
  period: { from: '2026-11-01T00:00:00.000Z', to: '2026-11-12T00:00:00.000Z', timezone: 'UTC' },
  filters: { source: null, channel: null, sentiment: null, category: null },
  kpis: { total_feedback: 3, high_urgency_count: 1, critical_count: 1, rating_coverage_count: 1, structured_analysis_count: 2 },
  sentiment_distribution: {
    positive: { count: 1, percent: 33.3 },
    neutral: { count: 1, percent: 33.3 },
    negative: { count: 1, percent: 33.3 },
    mixed: { count: 0, percent: 0 },
  },
  channel_distribution: [{ channel: 'x', count: 3, percent: 100 }],
  source_distribution: [{ source: 'youtube', count: 3, percent: 100 }],
  category_distribution: [{ category: 'support', count: 2, percent: 66.7 }],
  topic_distribution: [{ topic: 'billing', count: 1, percent: 33.3 }],
  data_coverage: { rating_count: 1, rating_missing_count: 2, structured_analysis_count: 2, structured_analysis_missing_count: 1, rating_status: 'coverage_only_scale_unverified', structured_analysis_status: 'coverage_only_not_customer_satisfaction' },
  inbox_resolution: { tracked_feedback_count: 2, resolved_feedback_count: 1, unresolved_tracked_feedback_count: 1, resolution_rate_tracked_percent: 50, median_resolution_hours: 12.5 },
  tickets: { total: 2, open: 1, in_progress: 0, waiting: 0, resolved: 1, closed: 0 },
  urgency_distribution: [
    { level: 'low', count: 0, percent: 0 },
    { level: 'medium', count: 2, percent: 66.7 },
    { level: 'high', count: 0, percent: 0 },
    { level: 'critical', count: 1, percent: 33.3 },
  ],
  trend: [{ date: '2026-11-11', total: 3, positive: 1, neutral: 1, negative: 1, mixed: 0 }],
  availability: { nps: 'blocked_unverified_rating_scale', problem_resolution: 'available_inbox_feedback_state' },
};
const empty = {
  ...populated,
  kpis: { total_feedback: 0, high_urgency_count: 0, critical_count: 0, rating_coverage_count: 0, structured_analysis_count: 0 },
  sentiment_distribution: {
    positive: { count: 0, percent: null },
    neutral: { count: 0, percent: null },
    negative: { count: 0, percent: null },
    mixed: { count: 0, percent: null },
  },
  channel_distribution: [],
  urgency_distribution: ['low', 'medium', 'high', 'critical'].map((level) => ({ level, count: 0, percent: null })),
  trend: [{ date: '2026-11-11', total: 0, positive: 0, neutral: 0, negative: 0, mixed: 0 }],
};

function mockSupabase(memberships: Array<{ organization_id: string; role: string }>, result: unknown = populated) {
  const calls: Array<{ url: string; headers: Record<string, string>; body?: string }> = [];
  const mock = mockFetch((url, init) => {
    calls.push({ url: url.href, headers: Object.fromEntries(new Headers(init.headers).entries()), ...(typeof init.body === 'string' ? { body: init.body } : {}) });
    if (url.pathname === '/auth/v1/user') return jsonResponse({ id: USER_ID });
    if (url.pathname === '/rest/v1/organization_members') {
      const requestedOrg = url.searchParams.get('organization_id')?.replace(/^eq\./, '');
      const requestedUser = url.searchParams.get('user_id')?.replace(/^eq\./, '');
      return jsonResponse(requestedUser === USER_ID && requestedOrg ? memberships.filter((item) => item.organization_id === requestedOrg) : []);
    }
    if (url.pathname === '/rest/v1/rpc/reports_analytics') return jsonResponse(result);
    return jsonResponse({ message: 'unexpected request' }, 404);
  });
  restoreFetch = mock.restore;
  return calls;
}
function request(query = 'from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z', organization = ORG_A) {
  return new Request('https://app.test/api/reports?' + query, {
    headers: { authorization: 'Bearer ' + TOKEN, 'x-organization-id': organization },
  });
}

describe('Reports analytics API', () => {
  it('returns real RPC aggregates with the authenticated tenant and user token, never the service role', async () => {
    const calls = mockSupabase([{ organization_id: ORG_A, role: 'admin' }]);
    const response = await reports(request());
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.ok, true);
    assert.equal(result.reports.kpis.total_feedback, 3);
    const rpc = calls.find((call) => call.url.includes('/rpc/reports_analytics'));
    assert.ok(rpc);
    assert.equal(rpc.headers.authorization, 'Bearer ' + TOKEN);
    assert.equal(rpc.headers.apikey, 'public-anon-key');
    assert.equal(rpc.headers.authorization.includes('server-only-service-key'), false);
    assert.equal(JSON.parse(rpc.body ?? '{}').p_organization_id, ORG_A);
  });

  it('rejects cross-tenant access before invoking the analytics RPC', async () => {
    const calls = mockSupabase([{ organization_id: ORG_A, role: 'admin' }]);
    const response = await reports(request(undefined, ORG_B));
    assert.equal(response.status, 403);
    assert.equal(calls.some((call) => call.url.includes('/rpc/reports_analytics')), false);
  });

  it('does not trust a client organization header without a matching membership', async () => {
    const calls = mockSupabase([{ organization_id: ORG_B, role: 'admin' }]);
    const response = await reports(request(undefined, ORG_A));
    assert.equal(response.status, 403);
    assert.equal(calls.some((call) => call.url.includes('/rpc/reports_analytics')), false);
  });

  it('requires a real Supabase session', async () => {
    const response = await reports(new Request('https://app.test/api/reports?from=2026-11-01T00:00:00Z&to=2026-11-12T00:00:00Z', {
      headers: { 'x-api-key': 'internal-test-key-123456', 'x-organization-id': ORG_A },
    }));
    assert.equal(response.status, 401);
  });

  it('rejects invalid, reversed and oversized periods before the RPC call', async () => {
    const calls = mockSupabase([{ organization_id: ORG_A, role: 'admin' }]);
    for (const query of [
      'from=invalid&to=2026-11-12T00%3A00%3A00Z',
      'from=2026-02-31T00%3A00%3A00Z&to=2026-03-12T00%3A00%3A00Z',
      'from=2026-11-12T00%3A00%3A00Z&to=2026-11-01T00%3A00%3A00Z',
      'from=2025-01-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z',
    ]) {
      const response = await reports(request(query));
      assert.equal(response.status, 400);
    }
    assert.equal(calls.some((call) => call.url.includes('/rpc/reports_analytics')), false);
  });

  it('forwards all supported filters as independent dimensions', async () => {
    const calls = mockSupabase([{ organization_id: ORG_A, role: 'viewer' }]);
    const response = await reports(request('from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z&source=x&channel=social&sentiment=mixed&category=bug'));
    assert.equal(response.status, 200);
    const rpc = calls.find((call) => call.url.includes('/rpc/reports_analytics'));
    assert.ok(rpc);
    assert.deepEqual(JSON.parse(rpc.body ?? '{}'), {
      p_organization_id: ORG_A,
      p_from: '2026-11-01T00:00:00.000Z',
      p_to: '2026-11-12T00:00:00.000Z',
      p_source: 'x',
      p_channel: 'social',
      p_sentiment: 'mixed',
      p_category: 'bug',
    });
  });

  it('rejects unsupported sentiment and malformed filters', async () => {
    const calls = mockSupabase([{ organization_id: ORG_A, role: 'admin' }]);
    for (const query of [
      'from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z&sentiment=unknown',
      'from=2026-11-01T00%3A00%3A00Z&to=2026-11-12T00%3A00%3A00Z&source=%00',
    ]) {
      const response = await reports(request(query));
      assert.equal(response.status, 400);
    }
    assert.equal(calls.some((call) => call.url.includes('/rpc/reports_analytics')), false);
  });

  it('preserves zero counts and null percentages for an empty period', async () => {
    mockSupabase([{ organization_id: ORG_A, role: 'admin' }], empty);
    const response = await reports(request());
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.reports.kpis.total_feedback, 0);
    assert.equal(result.reports.sentiment_distribution.positive.percent, null);
    assert.deepEqual(result.reports.channel_distribution, []);
    assert.equal(result.reports.trend[0].total, 0);
  });

  it('maps RPC authorization failures to forbidden and does not leak SQL details', async () => {
    mockSupabase([{ organization_id: ORG_A, role: 'admin' }]);
    restoreFetch();
    const rpc = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: USER_ID });
      if (url.pathname === '/rest/v1/organization_members') return jsonResponse([{ organization_id: ORG_A, role: 'admin' }]);
      if (url.pathname === '/rest/v1/rpc/reports_analytics') return jsonResponse({ code: '42501', message: 'Not authorized for this organization' }, 403);
      return jsonResponse({}, 404);
    });
    restoreFetch = rpc.restore;
    const response = await reports(request());
    assert.equal(response.status, 403);
    const body = await response.text();
    assert.ok(body.includes('UPSTREAM_FORBIDDEN'));
    assert.ok(!body.includes('Not authorized for this organization'));
  });
});
