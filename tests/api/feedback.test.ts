import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import feedback from '../../server/functions/feedback.ts';
import { BASE_ENV, INTERNAL_KEY, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-role' });
});
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

describe('GET /api/feedback — server-side filters', () => {
  it('combines tenant, search, source, sentiment and received period before pagination', async () => {
    const mock = mockFetch((url) => {
      if (url.hostname === 'db.test' && url.pathname === '/rest/v1/feedback') return jsonResponse([]);
      return new Response('unexpected request', { status: 500 });
    });
    restoreFetch = mock.restore;
    const since = '2026-12-01T12:00:00.000Z';
    const response = await feedback(new Request(
      'https://app.test/api/feedback?limit=20&offset=40&q=crash&source=youtube&sentiment=negative&since=' + encodeURIComponent(since),
      { headers: { 'x-api-key': INTERNAL_KEY } },
    ));
    assert.equal(response.status, 200);
    const request = mock.calls.find((call) => call.url.includes('/rest/v1/feedback'));
    assert.ok(request);
    const query = new URL(request!.url).searchParams;
    assert.equal(query.get('organization_id'), 'eq.org_test_default');
    assert.equal(query.get('source'), 'eq.youtube');
    assert.equal(query.get('sentiment_label'), 'eq.negative');
    assert.equal(query.get('received_at'), 'gte.' + since);
    assert.match(query.get('or') ?? '', /text\.ilike/);
    assert.equal(query.get('limit'), '21');
    assert.equal(query.get('offset'), '40');
  });

  it('returns a tenant-scoped category catalog independent of the current feedback page', async () => {
    const mock = mockFetch((url) => {
      if (url.hostname !== 'db.test' || url.pathname !== '/rest/v1/feedback') return new Response('unexpected request', { status: 500 });
      if (url.searchParams.get('select') === 'category') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.org_test_default');
        assert.equal(url.searchParams.get('limit'), '1000');
        return jsonResponse([{ category: 'Billing' }, { category: 'Product' }, { category: 'Billing' }, { category: null }]);
      }
      return jsonResponse([]);
    });
    restoreFetch = mock.restore;
    const response = await feedback(new Request('https://app.test/api/feedback?limit=20', {
      headers: { 'x-api-key': INTERNAL_KEY },
    }));
    assert.equal(response.status, 200);
    const body = await response.json() as { feedbacks: unknown[]; categories: string[] };
    assert.deepEqual(body.categories, ['Billing', 'Product']);
    assert.deepEqual(body.feedbacks, []);
  });

  it('intersects team and resolved status within the authenticated organization', async () => {
    const mock = mockFetch((url) => {
      if (url.hostname !== 'db.test') return new Response('unexpected host', { status: 500 });
      if (url.pathname === '/rest/v1/inbox_tickets') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.org_test_default');
        return jsonResponse([
          { feedback_id: 11, status: 'resolved', assigned_team: 'product' },
          { feedback_id: 12, status: 'open', assigned_team: 'product' },
          { feedback_id: 13, status: 'closed', assigned_team: 'engineering' },
        ]);
      }
      if (url.pathname === '/rest/v1/feedback' && url.searchParams.get('select') === 'category') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.org_test_default');
        return jsonResponse([{ category: 'Billing' }]);
      }
      if (url.pathname === '/rest/v1/feedback') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.org_test_default');
        assert.equal(url.searchParams.get('id'), 'in.(11)');
        return jsonResponse([]);
      }
      return new Response('unexpected request', { status: 500 });
    });
    restoreFetch = mock.restore;
    const response = await feedback(new Request('https://app.test/api/feedback?status=resolved&team=product', {
      headers: { 'x-api-key': INTERNAL_KEY },
    }));
    assert.equal(response.status, 200);
    assert.equal(mock.calls.filter(call => call.url.includes('/rest/v1/inbox_tickets')).length, 1);
  });

  it('rejects invalid source and sentiment instead of silently ignoring filters', async () => {
    const invalidSource = await feedback(new Request(
      'https://app.test/api/feedback?source=bad%2Cfilter',
      { headers: { 'x-api-key': INTERNAL_KEY } },
    ));
    assert.equal(invalidSource.status, 400);
    assert.equal((await invalidSource.json() as { error: { code: string } }).error.code, 'INVALID_SOURCE');

    const invalidSentiment = await feedback(new Request(
      'https://app.test/api/feedback?sentiment=unknown',
      { headers: { 'x-api-key': INTERNAL_KEY } },
    ));
    assert.equal(invalidSentiment.status, 400);
    assert.equal((await invalidSentiment.json() as { error: { code: string } }).error.code, 'INVALID_SENTIMENT');
  });
});
