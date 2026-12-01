import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import zendesk from '../../server/functions/connectors-zendesk.ts';
import { redactAIText } from '../../server/functions/ai.ts';
import xConnector from '../../server/functions/connectors-x.ts';
import { encryptIntegrationSecret } from '../../server/lib/integration-crypto.ts';
import { readRequestBody } from '../../server/lib/http.ts';
import { BASE_ENV, INTERNAL_KEY, captureLogs, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => { restoreEnv = setEnv(BASE_ENV); });
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

const ZD_ORG = 'org_test_default';
const ZD_ID = '123e4567-e89b-42d3-a456-426614174009';
const internal = { 'x-api-key': INTERNAL_KEY, 'x-organization-id': ZD_ORG, 'x-integration-id': ZD_ID };
async function body(res: Response): Promise<any> { return res.json(); }

async function mockZendesk(route: (url: URL, init: RequestInit) => Response | Promise<Response>, secret = 'zd-oauth-token-SECRET', secretType = 'access_token', config: Record<string, unknown> = { subdomain: 'acme' }) {
  const restore = setEnv({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') });
  const encrypted = await encryptIntegrationSecret(secret, { organizationId: ZD_ORG, integrationId: ZD_ID, secretType });
  const mock = mockFetch((url, init) => {
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/feedback') return new Response(null, { status: 201 });
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/organization_integrations') return jsonResponse([{ id: ZD_ID, organization_id: ZD_ORG, provider: 'zendesk', display_name: 'Zendesk', status: 'connected', external_account_id: null, config, last_sync_at: null, created_at: '', updated_at: '' }]);
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/integration_secrets') return url.searchParams.get('secret_type') === 'eq.' + secretType ? jsonResponse([{ encrypted_value: encrypted.ciphertext, key_version: encrypted.keyVersion }]) : jsonResponse([]);
    return route(url, init);
  });
  return { calls: mock.calls, restore: () => { mock.restore(); restore(); } };
}
const zdTicket = (id: number, extra: Record<string, unknown> = {}) => ({
  id, subject: `Ticket ${id}`, description: `Cannot log in, error on the page. This is urgent! (${id})`,
  status: 'open', priority: 'high', requester_id: 7, created_at: '2026-10-24T10:00:00Z', updated_at: '2026-10-24T11:00:00Z', tags: ['login'], via: { channel: 'email' }, ...extra,
});

describe('GET /api/connectors/zendesk', () => {
  it('requires the internal API key', async () => {
    const res = await zendesk(new Request('https://x.test/api/connectors/zendesk'));
    assert.equal(res.status, 401);
    assert.equal((await body(res)).error.code, 'UNAUTHORIZED');
  });

  it('authenticates with Bearer, syncs tickets incrementally and resolves requesters', async () => {
    const m = await mockZendesk((url) => {
      if (url.pathname === '/api/v2/incremental/tickets/cursor.json') {
        return jsonResponse({ tickets: [zdTicket(1), zdTicket(2, { status: 'deleted' }), zdTicket(3, { description: null, subject: null })], after_cursor: 'CUR_2', end_of_stream: false },
          200, { 'x-rate-limit': '10', 'x-rate-limit-remaining': '9' });
      }
      if (url.pathname === '/api/v2/users/show_many.json') return jsonResponse({ users: [{ id: 7, name: 'Dana Support', email: 'Dana@Corp.com' }] });
      return new Response('unexpected', { status: 500 });
    });
    restoreFetch = m.restore;
    const { result: res, logs, raw } = await captureLogs(() => zendesk(new Request('https://x.test/api/connectors/zendesk?limit=50&since=2026-10-23T00:00:00Z', { headers: internal })));
    assert.equal(res.status, 200);
    const json = await body(res);

    const zdCalls = m.calls.filter((call) => call.url.startsWith('https://acme.zendesk.com/'));
    assert.equal(zdCalls[0]!.headers.authorization, 'Bearer zd-oauth-token-SECRET');
    assert.ok(zdCalls[0]!.url.startsWith('https://acme.zendesk.com/api/v2/incremental/tickets/cursor.json?start_time='));
    assert.ok(zdCalls[0]!.url.includes('per_page=50'));
    assert.ok(zdCalls[1]!.url.includes('ids=7'));

    assert.equal(json.connector, 'zendesk');
    assert.equal(json.nextCursor, 'CUR_2');
    assert.equal(json.hasMore, true);
    assert.equal(json.items.length, 1);
    assert.equal(json.items[0].author.name, 'Dana Support');
    assert.equal(json.items[0].author.email, 'dana@corp.com');
    assert.equal(json.items[0].metadata.priority, 'high');
    assert.ok(['high', 'critical'].includes(json.items[0].analysis.urgency.level));
    assert.equal(json.sync.counts.fetched, 3);
    assert.equal(json.sync.counts.normalized, 1);
    assert.equal(json.sync.skipped.deleted, 1);
    assert.equal(json.sync.skipped.empty_text, 1);
    assert.equal(json.sync.rateLimit.remaining, 9);

    assert.ok(logs.some((l) => l.event === 'sync.completed' && l.connector === 'zendesk'));
    assert.ok(!raw.join('\n').includes('zd-oauth-token-SECRET'));
  });

  it('continues from a cursor and falls back to the API-token Basic auth', async () => {
    const restore = setEnv({});
    try {
      const m = await mockZendesk((url) => url.pathname.includes('incremental') ? jsonResponse({ tickets: [], after_cursor: 'CUR_9', end_of_stream: true }) : jsonResponse({ users: [] }), 'tok123', 'api_token', { subdomain: 'acme', email: 'admin@acme.com' });
      restoreFetch = m.restore;
      const res = await zendesk(new Request('https://x.test/api/connectors/zendesk?cursor=CUR_2', { headers: internal }));
      assert.equal(res.status, 200);
      const zdCall = m.calls.find((call) => call.url.startsWith('https://acme.zendesk.com/'))!;
      assert.ok(zdCall.url.includes('cursor=CUR_2'));
      assert.equal(zdCall.headers.authorization, 'Basic ' + btoa('admin@acme.com/token:tok123'));
      const json = await body(res);
      assert.equal(json.hasMore, false);
      assert.equal(json.sync.status, 'success');
    } finally { restore(); }
  });

  it('validates parameters', async () => {
    const both = await zendesk(new Request('https://x.test/api/connectors/zendesk?cursor=abc&since=2026-10-01', { headers: internal }));
    assert.equal(both.status, 400);
    const limit = await zendesk(new Request('https://x.test/api/connectors/zendesk?limit=9999', { headers: internal }));
    assert.equal(limit.status, 400);
    assert.equal((await body(limit)).error.code, 'INVALID_PARAMETER');
    const since = await zendesk(new Request('https://x.test/api/connectors/zendesk?since=banana', { headers: internal }));
    assert.equal(since.status, 400);
  });

  it('retries transient 503s and then succeeds', async () => {
    let hits = 0;
    const m = await mockZendesk((url) => {
      if (url.pathname.includes('incremental')) {
        hits += 1;
        return hits === 1 ? new Response('busy', { status: 503 }) : jsonResponse({ tickets: [zdTicket(5)], after_cursor: 'C', end_of_stream: true });
      }
      return jsonResponse({ users: [] });
    });
    restoreFetch = m.restore;
    const res = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }));
    assert.equal(res.status, 200);
    assert.equal(hits, 2);
    assert.equal((await body(res)).items.length, 1);
  });

  it('honours Retry-After on 429 and surfaces RATE_LIMITED when it cannot wait', async () => {
    let hits = 0;
    const ok = await mockZendesk((url) => {
      if (url.pathname.includes('incremental')) {
        hits += 1;
        return hits === 1 ? new Response('slow down', { status: 429, headers: { 'retry-after': '0' } }) : jsonResponse({ tickets: [], after_cursor: null, end_of_stream: true });
      }
      return jsonResponse({ users: [] });
    });
    restoreFetch = ok.restore;
    assert.equal((await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }))).status, 200);
    ok.restore();

    const limited = await mockZendesk(() => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }));
    restoreFetch = limited.restore;
    const res = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '120');
    const json = await body(res);
    assert.equal(json.error.code, 'RATE_LIMITED');
    assert.equal(json.error.retryable, true);
  });

  it('maps upstream auth failures to a safe 502 and logs sync.failed', async () => {
    const m = await mockZendesk(() => jsonResponse({ error: 'Couldn\'t authenticate you' }, 401));
    restoreFetch = m.restore;
    const { result: res, logs, raw } = await captureLogs(() => zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal })));
    assert.equal(res.status, 502);
    const json = await body(res);
    assert.equal(json.error.code, 'UPSTREAM_AUTH_FAILED');
    assert.ok(json.error.details.hint);
    assert.ok(logs.some((l) => l.event === 'sync.failed' && l.connector === 'zendesk'));
    assert.ok(!JSON.stringify(json).includes('zd-oauth-token-SECRET'));
    assert.ok(!raw.join('\n').includes('zd-oauth-token-SECRET'));
  });

  it('reports a bad upstream payload and missing configuration', async () => {
    const m = await mockZendesk(() => new Response('<html>oops</html>', { status: 200 }));
    restoreFetch = m.restore;
    const bad = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }));
    assert.equal(bad.status, 502);
    assert.equal((await body(bad)).error.code, 'UPSTREAM_BAD_RESPONSE');
    m.restore();
    const missing = await mockZendesk(() => jsonResponse({ tickets: [] }), 'zd-oauth-token-SECRET', 'access_token', {});
    restoreFetch = missing.restore;
    const res = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }));
    assert.equal(res.status, 400);
    assert.equal((await body(res)).error.code, 'INVALID_ZENDESK_CONFIG');
  });

  it('supports dryRun (no persistence) and CORS for allowed origins', async () => {
    const restore = setEnv({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', CORS_ALLOWED_ORIGINS: 'https://app.test' });
    try {
      const m = await mockZendesk((url) => url.pathname.includes('incremental') ? jsonResponse({ tickets: [zdTicket(1)], after_cursor: 'C', end_of_stream: true }) : jsonResponse({ users: [] }));
      restoreFetch = m.restore;
      const res = await zendesk(new Request('https://x.test/api/connectors/zendesk?dryRun=true', { headers: { ...internal, origin: 'https://app.test' } }));
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.test');      assert.ok(!m.calls.some((c) => c.url.includes('/rest/v1/feedback')));      const pre = await zendesk(new Request('https://x.test/api/connectors/zendesk', { method: 'OPTIONS', headers: { origin: 'https://app.test' } }));
      assert.equal(pre.status, 204);
      const other = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: { ...internal, origin: 'https://evil.test' } }));
      assert.equal(other.headers.get('access-control-allow-origin'), null);
    } finally { restore(); }
  });
});

const xPost = (id: string, extra: Record<string, unknown> = {}) => ({
  id, text: `@brand the app keeps crashing, please fix this asap (${id})`, author_id: '42', created_at: '2026-10-24T09:00:00.000Z', lang: 'en',
  conversation_id: id, public_metrics: { like_count: 3 }, ...extra,
});

const X_ORG_A = '123e4567-e89b-42d3-a456-426614174100';
const X_ORG_B = '123e4567-e89b-42d3-a456-426614174101';
const X_USER = '123e4567-e89b-42d3-a456-426614174102';
const X_INTEGRATION_A = '123e4567-e89b-42d3-a456-426614174103';
const X_INTEGRATION_B = '123e4567-e89b-42d3-a456-426614174104';
const X_SESSION = 'header.payload.signature';
const X_SECRET_A = 'tenant-a-x-bearer-token-SECRET';

async function mockXTenant(
  upstream: (url: URL, init: RequestInit) => Response | Promise<Response> = () => jsonResponse({ data: [], meta: { result_count: 0 } }),
  options: { integrationId?: string; accountId?: string; membershipOrg?: string; integrationOwnerOrg?: string } = {},
) {
  const integrationId = options.integrationId ?? X_INTEGRATION_A;
  const organizationId = options.membershipOrg ?? X_ORG_A;
  const accountId = options.accountId ?? '999';
  const encrypted = await encryptIntegrationSecret(X_SECRET_A, {
    organizationId, integrationId, secretType: 'access_token',
  });
  const restore = setEnv({
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'mock-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role',
    INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    X_BEARER_TOKEN: undefined,
    X_USER_ID: undefined,
    X_USERNAME: undefined,
    X_API_BASE: 'https://api.x.com/2',
  });
  const mock = mockFetch((url, init) => {
    if (url.hostname === 'db.test' && url.pathname === '/auth/v1/user') {
      assert.equal(init.headers && new Headers(init.headers).get('authorization'), 'Bearer ' + X_SESSION);
      return jsonResponse({ id: X_USER });
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/organization_members') {
      return jsonResponse([{ organization_id: organizationId, role: 'admin' }]);
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/organization_integrations') {
      const scopedOrg = url.searchParams.get('organization_id');
      const scopedId = url.searchParams.get('id');
      if (scopedOrg === 'eq.' + organizationId && scopedId === 'eq.' + integrationId && (options.integrationOwnerOrg ?? organizationId) === organizationId) {
        if (init.method === 'PATCH') return jsonResponse([{ id: integrationId }]);
        return jsonResponse([{
          id: integrationId, organization_id: organizationId, provider: 'x',
          display_name: 'X account', status: 'pending', external_account_id: accountId,
          config: {}, last_sync_at: null, created_at: '', updated_at: '',
        }]);
      }
      return jsonResponse([]);
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/rpc/manage_organization_integration') {
      const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
      if (payload.p_operation === 'update' && payload.p_organization_id === organizationId && payload.p_integration_id === integrationId) {
        return jsonResponse({
          id: integrationId, organization_id: organizationId, provider: 'x',
          display_name: 'X account', status: 'pending', external_account_id: accountId,
          config: payload.p_config ?? {}, last_sync_at: null, created_at: '', updated_at: '',
        });
      }
      return jsonResponse({ message: 'unexpected integration operation' }, 404);
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/integration_sync_runs') {
      if (init.method === 'POST') {
        const payload = JSON.parse(String(init.body));
        assert.equal(payload.organization_id, organizationId);
        assert.equal(payload.integration_id, integrationId);
        assert.equal(payload.status, 'running');
        return jsonResponse([{ id: payload.id }], 201);
      }
      if (init.method === 'PATCH') {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + organizationId);
        assert.equal(url.searchParams.get('integration_id'), 'eq.' + integrationId);
        const payload = JSON.parse(String(init.body));
        assert.ok(['success', 'partial', 'failed'].includes(payload.status));
        return jsonResponse([{ id: url.searchParams.get('id')?.slice(3) }]);
      }
      return jsonResponse([]);
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/integration_secrets') {
      // Do not throw assertions inside the mocked fetch: the production storage
      // client correctly wraps transport exceptions as INTEGRATION_STORE_UNAVAILABLE.
      // Scope assertions are performed against the recorded request after the handler returns.
      return jsonResponse([{ encrypted_value: encrypted.ciphertext, key_version: encrypted.keyVersion }]);
    }
    if (url.hostname === 'db.test' && url.pathname === '/rest/v1/feedback') {
      return upstream(url, init);
    }
    return upstream(url, init);
  });
  return { calls: mock.calls, restore: () => { mock.restore(); restore(); } };
}

describe('GET /api/connectors/x — tenant-scoped integration', () => {
  it('authenticates a Supabase session, loads the organization integration and decrypts its own Bearer token', async () => {
    const m = await mockXTenant();
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?dryRun=true&integrationId=' + X_INTEGRATION_A,
      { headers: { authorization: 'Bearer ' + X_SESSION } },
    ));
    assert.equal(response.status, 200);
    const json = await body(response);
    assert.equal(json.connector, 'x');
    assert.equal(json.persistedTo, 'none');
    const xCall = m.calls.find((call) => call.url.startsWith('https://api.x.com/2/'));
    assert.ok(xCall);
    assert.equal(xCall!.headers.authorization, 'Bearer ' + X_SECRET_A);
    const integrationCall = m.calls.find((call) => call.url.includes('/rest/v1/organization_integrations'));
    assert.ok(integrationCall);
    assert.equal(new URL(integrationCall!.url).searchParams.get('organization_id'), 'eq.' + X_ORG_A);
    const secretCall = m.calls.find((call) => call.url.includes('/rest/v1/integration_secrets'));
    assert.ok(secretCall);
    const secretQuery = new URL(secretCall!.url).searchParams;
    assert.equal(secretQuery.get('organization_id'), 'eq.' + X_ORG_A);
    assert.equal(secretQuery.get('integration_id'), 'eq.' + X_INTEGRATION_A);
    assert.equal(secretQuery.get('secret_type'), 'eq.access_token');
    assert.equal(m.calls.some((call) => call.url.includes('/rest/v1/feedback')), false);
    assert.equal(m.calls.some((call) => call.url.includes('/rest/v1/integration_sync_runs')), false);
    assert.equal(m.calls.some((call) => call.url.includes('/rest/v1/organization_integrations') && call.method === 'PATCH'), false);
  });

  it('resolves a second organization to its own integration and encrypted secret', async () => {
    const m = await mockXTenant(() => jsonResponse({ data: [], meta: { result_count: 0 } }), {
      integrationId: X_INTEGRATION_B,
      membershipOrg: X_ORG_B,
      accountId: '1001',
    });
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?dryRun=true&integrationId=' + X_INTEGRATION_B,
      { headers: { authorization: 'Bearer ' + X_SESSION, 'x-organization-id': X_ORG_B } },
    ));
    assert.equal(response.status, 200);
    const integrationCall = m.calls.find((call) => call.url.includes('/rest/v1/organization_integrations'));
    assert.ok(integrationCall);
    assert.equal(new URL(integrationCall!.url).searchParams.get('organization_id'), 'eq.' + X_ORG_B);
    const secretCall = m.calls.find((call) => call.url.includes('/rest/v1/integration_secrets'));
    assert.ok(secretCall);
    const secretQuery = new URL(secretCall!.url).searchParams;
    assert.equal(secretQuery.get('organization_id'), 'eq.' + X_ORG_B);
    assert.equal(secretQuery.get('integration_id'), 'eq.' + X_INTEGRATION_B);
    assert.equal(secretQuery.get('secret_type'), 'eq.access_token');
    const xCall = m.calls.find((call) => call.url.startsWith('https://api.x.com/2/'));
    assert.ok(xCall);
    assert.equal(xCall!.headers.authorization, 'Bearer ' + X_SECRET_A);
    assert.ok(xCall!.url.includes('/users/1001/mentions'));
  });

  it('rejects an integration ID owned by another organization without reading its secret or calling X', async () => {
    const m = await mockXTenant(() => {
      throw new Error('X API must not be called for a cross-tenant integration ID');
    }, { integrationId: X_INTEGRATION_B, integrationOwnerOrg: X_ORG_B });
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?integrationId=' + X_INTEGRATION_B,
      { headers: { authorization: 'Bearer ' + X_SESSION } },
    ));
    assert.equal(response.status, 404);
    assert.equal((await body(response)).error.code, 'INTEGRATION_NOT_FOUND');
    assert.equal(m.calls.some((call) => call.url.includes('/rest/v1/integration_secrets')), false);
    assert.equal(m.calls.some((call) => call.url.startsWith('https://api.x.com/')), false);
  });

  it('persists feedback only to the authenticated organization', async () => {
    let persistedRows: any[] = [];
    const m = await mockXTenant((url, init) => {
      if (url.hostname === 'api.x.com') {
        return jsonResponse({
          data: [xPost('100')],
          includes: { users: [{ id: '42', username: 'customer', name: 'Customer' }] },
          meta: { result_count: 1, newest_id: '100' },
        });
      }
      if (url.hostname === 'db.test' && url.pathname === '/rest/v1/feedback') {
        persistedRows = JSON.parse(String(init.body));
        return new Response(null, { status: 201 });
      }
      return new Response('unexpected request', { status: 500 });
    });
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?integrationId=' + X_INTEGRATION_A,
      { headers: { authorization: 'Bearer ' + X_SESSION } },
    ));
    assert.equal(response.status, 200);
    assert.equal((await body(response)).persistedTo, 'supabase');    assert.equal(persistedRows.length, 1);    assert.equal(persistedRows[0].organization_id, X_ORG_A);
    assert.equal(persistedRows[0].source, 'x');
    const runWrites = m.calls.filter((call) => call.url.includes('/rest/v1/integration_sync_runs'));
    assert.equal(runWrites.length, 2);
    assert.equal(runWrites[0]!.method, 'POST');
    assert.equal(runWrites[1]!.method, 'PATCH');
    assert.equal(JSON.parse(runWrites[0]!.body!).organization_id, X_ORG_A);
    assert.equal(JSON.parse(runWrites[0]!.body!).integration_id, X_INTEGRATION_A);
    assert.equal(new URL(runWrites[1]!.url).searchParams.get('organization_id'), 'eq.' + X_ORG_A);
    assert.equal(new URL(runWrites[1]!.url).searchParams.get('integration_id'), 'eq.' + X_INTEGRATION_A);
    assert.equal(JSON.parse(runWrites[1]!.body!).status, 'success');
    const integrationStatusWrite = m.calls.find((call) => call.url.includes('/rest/v1/organization_integrations') && call.method === 'PATCH');
    assert.ok(integrationStatusWrite);
    assert.equal(JSON.parse(integrationStatusWrite!.body!).status, 'connected');
  });

  it('records failed provider executions and marks only the tenant integration as errored', async () => {
    const m = await mockXTenant(() => jsonResponse({ error: 'provider unavailable' }, 503));
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?integrationId=' + X_INTEGRATION_A,
      { headers: { authorization: 'Bearer ' + X_SESSION } },
    ));
    assert.equal(response.status, 502);
    const runWrites = m.calls.filter((call) => call.url.includes('/rest/v1/integration_sync_runs'));
    assert.equal(runWrites.length, 2);
    assert.equal(runWrites[0]!.method, 'POST');
    assert.equal(JSON.parse(runWrites[1]!.body!).status, 'failed');
    assert.equal(JSON.parse(runWrites[1]!.body!).error_code, 'UPSTREAM_ERROR');
    const integrationStatusWrite = m.calls.find((call) => call.url.includes('/rest/v1/organization_integrations') && call.method === 'PATCH');
    assert.ok(integrationStatusWrite);
    assert.equal(JSON.parse(integrationStatusWrite!.body!).status, 'error');
    assert.equal(new URL(integrationStatusWrite!.url).searchParams.get('organization_id'), 'eq.' + X_ORG_A);
  });

  it('requires a valid Supabase session and integration ID', async () => {
    const unauthenticated = await xConnector(new Request('https://x.test/api/connectors/x'));
    assert.equal(unauthenticated.status, 401);
    const invalidId = await xConnector(new Request(
      'https://x.test/api/connectors/x?integrationId=not-a-uuid',
      { headers: { 'x-api-key': INTERNAL_KEY, 'x-organization-id': 'org_test_default' } },
    ));
    assert.equal(invalidId.status, 400);
  });

  it('rejects an integration without a valid account ID before contacting X', async () => {
    const m = await mockXTenant(() => {
      throw new Error('X API must not be called for an invalid account ID');
    }, { accountId: 'not-numeric' });
    restoreFetch = m.restore;
    const response = await xConnector(new Request(
      'https://x.test/api/connectors/x?integrationId=' + X_INTEGRATION_A,
      { headers: { authorization: 'Bearer ' + X_SESSION } },
    ));
    assert.equal(response.status, 400);
    assert.equal((await body(response)).error.code, 'X_ACCOUNT_ID_MISSING');
    assert.equal(m.calls.some((call) => call.url.startsWith('https://api.x.com/')), false);
  });
});

describe('platform behaviour', () => {
  it('never leaks internals on unexpected failures', async () => {
    const m = await mockZendesk(() => { throw new TypeError('socket hang up: secret-host.internal'); });
    restoreFetch = m.restore;
    const restore = setEnv({ UPSTREAM_MAX_RETRIES: '0' });
    try {
      const res = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: internal }));
      assert.equal(res.status, 502);
      const text = JSON.stringify(await body(res));
      assert.ok(text.includes('UPSTREAM_UNREACHABLE'));
      assert.ok(!text.includes('secret-host.internal'));
    } finally { restore(); }
  });
});


describe('bounded request body reader', () => {
  it('reads a chunked body within the configured byte limit', async () => {
    const request = new Request('https://app.test/body', {
      method: 'POST',
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('hello '));
          controller.enqueue(new TextEncoder().encode('world'));
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
    assert.equal(await readRequestBody(request, 11), 'hello world');
  });

  it('rejects a chunked body that exceeds the limit without buffering the remainder', async () => {
    let cancelled = false;
    const request = new Request('https://app.test/body', {
      method: 'POST',
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('x'.repeat(700)));
          controller.enqueue(new TextEncoder().encode('y'.repeat(700)));
        },
        cancel() { cancelled = true; },
      }),
      duplex: 'half',
    } as RequestInit);
    await assert.rejects(
      readRequestBody(request, 1024),
      (error: unknown) => error instanceof Error && 'status' in error && error.status === 413,
    );
    assert.equal(cancelled, true);
  });
});

describe('AI chat prompt redaction', () => {
  it('preserves the complete multi-item prompt beyond 900 characters while retaining PII redaction', () => {
    const items = Array.from({ length: 12 }, (_, index) =>
      (index + 1) + '. Mensagem original integral número ' + (index + 1) + ' com contexto suficiente para compor um lote longo.'
    );
    const prompt = 'Analise individualmente as mensagens abaixo e preserve cada texto completo.\\n\\n' + items.join('\\n');
    assert.ok(prompt.length > 900);
    const sanitized = redactAIText(prompt, null);
    for (const item of items) assert.ok(sanitized.includes(item));
    assert.equal(sanitized, prompt);
  });

  it('does not expose contact data in long prompts and does not truncate the remaining content', () => {
    const tail = 'Mensagem 12 — conteúdo final que precisa chegar integralmente ao motor.';
    const prompt = 'Instruções '.repeat(100) + ' contato pessoa@example.com ' + ' contexto '.repeat(30) + tail;
    const sanitized = redactAIText(prompt, null);
    assert.ok(sanitized.length > 900);
    assert.ok(sanitized.includes('[email redacted]'));
    assert.ok(sanitized.includes(tail));
    assert.ok(!sanitized.includes('pessoa@example.com'));
  });
});

