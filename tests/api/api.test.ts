import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import zendesk from '../../server/functions/connectors-zendesk.ts';
import twitter from '../../server/functions/connectors-twitter.ts';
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
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.test');
      assert.ok(!m.calls.some((c) => c.url.includes('/rest/v1/feedback')));
      const pre = await zendesk(new Request('https://x.test/api/connectors/zendesk', { method: 'OPTIONS', headers: { origin: 'https://app.test' } }));
      assert.equal(pre.status, 204);
      const other = await zendesk(new Request('https://x.test/api/connectors/zendesk', { headers: { ...internal, origin: 'https://evil.test' } }));
      assert.equal(other.headers.get('access-control-allow-origin'), null);
    } finally { restore(); }
  });
});

const tweet = (id: string, extra: Record<string, unknown> = {}) => ({
  id, text: `@brand the app keeps crashing, please fix this asap (${id})`, author_id: '42', created_at: '2026-10-24T09:00:00.000Z', lang: 'en',
  conversation_id: id, public_metrics: { like_count: 3 }, ...extra,
});

describe('GET /api/connectors/twitter', () => {
  it('fetches mentions with the Bearer token, expansions and pagination metadata', async () => {
    const m = mockFetch((url) => {
      assert.equal(url.pathname, '/2/users/999/mentions');
      return jsonResponse({
        data: [tweet('100'), tweet('101', { author_id: '999', text: 'our own reply to someone' }), tweet('102', { text: '   ' })],
        includes: { users: [{ id: '42', username: 'angry_dev', name: 'Angry Dev', verified: true, public_metrics: { followers_count: 1200 } }] },
        meta: { result_count: 3, newest_id: '102', oldest_id: '100', next_token: 'NEXT_PAGE' },
      }, 200, { 'x-rate-limit-limit': '180', 'x-rate-limit-remaining': '179', 'x-rate-limit-reset': String(Math.floor(Date.now() / 1000) + 900) });
    });
    restoreFetch = m.restore;
    const res = await twitter(new Request('https://x.test/api/connectors/twitter?limit=25&sinceId=90', { headers: internal }));
    assert.equal(res.status, 200);
    const json = await body(res);

    const called = new URL(m.calls[0]!.url);
    assert.equal(m.calls[0]!.headers.authorization, 'Bearer tw-bearer-token-SECRET');
    assert.equal(called.hostname, 'api.x.com');
    assert.equal(called.searchParams.get('max_results'), '25');
    assert.equal(called.searchParams.get('since_id'), '90');
    assert.equal(called.searchParams.get('expansions'), 'author_id');

    assert.equal(json.items.length, 1);
    assert.equal(json.items[0].author.handle, '@angry_dev');
    assert.equal(json.items[0].url, 'https://x.com/angry_dev/status/100');
    assert.equal(json.items[0].analysis.sentiment.label, 'negative');
    assert.equal(json.items[0].analysis.category, 'Stability');
    assert.equal(json.cursor.sinceId, '102');
    assert.equal(json.cursor.paginationToken, 'NEXT_PAGE');
    assert.equal(json.hasMore, true);
    assert.equal(json.sync.skipped.own_tweet, 1);
    assert.equal(json.sync.skipped.empty_text, 1);
    assert.equal(json.sync.rateLimit.remaining, 179);
  });

  it('resolves a username to a user id once and caches it', async () => {
    const restore = setEnv({ TWITTER_USER_ID: undefined, TWITTER_USERNAME: 'MyBrand' });
    try {
      const m = mockFetch((url) => url.pathname.startsWith('/2/users/by/username/')
        ? jsonResponse({ data: { id: '555', username: 'MyBrand' } })
        : jsonResponse({ meta: { result_count: 0 } }));
      restoreFetch = m.restore;
      const first = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
      assert.equal(first.status, 200);
      assert.ok(m.calls[1]!.url.includes('/users/555/mentions'));
      const second = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
      assert.equal(second.status, 200);
      assert.equal(m.calls.filter((c) => c.url.includes('/by/username/')).length, 1);
      assert.equal((await body(second)).items.length, 0);
    } finally { restore(); }
  });

  it('validates input and configuration', async () => {
    const both = await twitter(new Request('https://x.test/api/connectors/twitter?sinceId=1&startTime=2026-10-01', { headers: internal }));
    assert.equal(both.status, 400);
    const small = await twitter(new Request('https://x.test/api/connectors/twitter?limit=2', { headers: internal }));
    assert.equal(small.status, 400);
    const badId = await twitter(new Request('https://x.test/api/connectors/twitter?sinceId=abc', { headers: internal }));
    assert.equal(badId.status, 400);
    const restore = setEnv({ TWITTER_BEARER_TOKEN: undefined });
    try {
      const noToken = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
      assert.equal(noToken.status, 500);
    } finally { restore(); }
    const restore2 = setEnv({ TWITTER_USER_ID: undefined, TWITTER_USERNAME: undefined });
    try {
      const noAccount = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
      assert.equal(noAccount.status, 400);
      assert.equal((await body(noAccount)).error.code, 'MISSING_ACCOUNT');
    } finally { restore2(); }
  });

  it('turns upstream 401/403 into actionable, non-leaky errors', async () => {
    const unauthorized = mockFetch(() => jsonResponse({ title: 'Unauthorized', status: 401 }, 401));
    restoreFetch = unauthorized.restore;
    const a = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
    assert.equal(a.status, 502);
    assert.equal((await body(a)).error.code, 'UPSTREAM_AUTH_FAILED');
    unauthorized.restore();

    const forbidden = mockFetch(() => jsonResponse({ title: 'Forbidden', status: 403 }, 403));
    restoreFetch = forbidden.restore;
    const b = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
    assert.equal(b.status, 502);
    const json = await body(b);
    assert.equal(json.error.code, 'UPSTREAM_FORBIDDEN');
    assert.ok(/plan|permission/i.test(json.error.details.hint));
  });

  it('respects x-rate-limit-reset: waits when short, returns 429 + Retry-After when long', async () => {
    let hits = 0;
    const shortWait = mockFetch(() => {
      hits += 1;
      return hits === 1
        ? new Response('limit', { status: 429, headers: { 'x-rate-limit-reset': String(Math.floor(Date.now() / 1000)) } })
        : jsonResponse({ data: [], meta: { result_count: 0 } });
    });
    restoreFetch = shortWait.restore;
    assert.equal((await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }))).status, 200);
    shortWait.restore();

    const longWait = mockFetch(() => new Response('limit', { status: 429, headers: { 'x-rate-limit-reset': String(Math.floor(Date.now() / 1000) + 600) } }));
    restoreFetch = longWait.restore;
    const res = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) >= 590);
  });

  it('keeps going when X returns partial errors and reports them as warnings', async () => {
    const m = mockFetch(() => jsonResponse({ data: [tweet('1')], errors: [{ title: 'Not Found Error', detail: 'Could not find user with ids: [42].' }], meta: { result_count: 1, newest_id: '1' } }));
    restoreFetch = m.restore;
    const res = await twitter(new Request('https://x.test/api/connectors/twitter', { headers: internal }));
    const json = await body(res);
    assert.equal(res.status, 200);
    assert.equal(json.sync.status, 'partial');
    assert.equal(json.items[0].author.name, 'User 42');
    assert.ok(json.sync.warnings[0].includes('Not Found Error'));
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
