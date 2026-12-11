import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import integrations from '../../server/functions/integrations.ts';
import { decryptIntegrationSecret } from '../../server/lib/integration-crypto.ts';
import { sanitizeIntegrationConfig, setIntegrationStatus } from '../../server/lib/integrations.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const ORG_ID = 'org_alpha';
const JWT = 'header.payload.signature';
const ROW = { id: '123e4567-e89b-42d3-a456-426614174001', organization_id: ORG_ID, provider: 'x', display_name: 'X', status: 'pending', external_account_id: null, config: {}, last_sync_at: null, created_at: '', updated_at: '' };
let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};
beforeEach(() => { restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64') }); });
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

function authHeaders(extra: Record<string,string> = {}) { return { authorization: 'Bearer ' + JWT, 'x-organization-id': ORG_ID, 'content-type': 'application/json', ...extra }; }
function route(membership: Array<Record<string,unknown>>, handler: (url: URL, init: RequestInit) => Response = () => jsonResponse([])) {
  const mock = mockFetch((url, init) => {
    if (url.pathname === '/auth/v1/user') return jsonResponse({ id: USER_ID });
    if (url.pathname === '/rest/v1/organization_members') return jsonResponse(membership);
    return handler(url, init);
  });
  restoreFetch = mock.restore;
  return mock;
}
async function body(response: Response) { return await response.json() as any; }

describe('Integration status contract', () => {
  it('updates status only for the requested tenant-owned integration', async () => {
    const captured: { url?: URL; body?: Record<string, unknown> } = {};
    const mock = mockFetch((url, init) => {
      captured.url = url;
      captured.body = JSON.parse(String(init.body)) as Record<string, unknown>;
      return jsonResponse([{ id: ROW.id }]);
    });
    restoreFetch = mock.restore;
    await setIntegrationStatus(ORG_ID, ROW.id, 'connected');
    assert.equal(captured.url?.pathname, '/rest/v1/organization_integrations');
    assert.equal(captured.url?.searchParams.get('id'), 'eq.' + ROW.id);
    assert.equal(captured.url?.searchParams.get('organization_id'), 'eq.' + ORG_ID);
    assert.equal(captured.body?.status, 'connected');
  });
});


describe('Integration config sanitization', () => {
  it('preserves a validated YouTube historical page cursor without retaining arbitrary fields', () => {
    const safe = sanitizeIntegrationConfig({
      youtube_sync_cursor: { pageToken: 'next_page_2', updatedAt: '2026-12-10T12:00:00.000Z', access_token: 'nope' },
      oauth: { access_token: 'must-not-survive' },
    });
    assert.deepEqual(safe.youtube_sync_cursor, {
      pageToken: 'next_page_2',
      updatedAt: '2026-12-10T12:00:00.000Z',
    });
    assert.equal('access_token' in (safe.youtube_sync_cursor as Record<string, unknown>), false);
    assert.equal('oauth' in safe, true);
  });
  it('preserves allow-listed OAuth metadata and independent X cursors without retaining secrets', () => {
    const safe = sanitizeIntegrationConfig({
      oauth: { token_type: 'bearer', expires_at: '2027-01-01T00:00:00.000Z', scope: 'users.read tweet.read offline.access', refreshed_at: null, access_token: 'must-not-survive' },
      x_sync_cursor: {
        mentions: { sinceId: '100', paginationToken: 'mention-page-2', startTime: null },
        posts: { sinceId: '200', paginationToken: null, startTime: null },
      },
      client_secret: 'must-not-survive',
    });
    assert.deepEqual(safe.oauth, {
      token_type: 'bearer', expires_at: '2027-01-01T00:00:00.000Z',
      scope: 'users.read tweet.read offline.access', refreshed_at: null,
    });
    assert.deepEqual(safe.x_sync_cursor, {
      mentions: { sinceId: '100', paginationToken: 'mention-page-2', startTime: null },
      posts: { sinceId: '200', paginationToken: null, startTime: null },
    });
    assert.equal('client_secret' in safe, false);
  });
});

describe('Integrations API', () => {
  it('rejects unauthenticated requests', async () => {
    const response = await integrations(new Request('https://app.test/api/integrations'));
    assert.equal(response.status, 401);
  });
  it('lists only integrations resolved for the authenticated organization', async () => {
    const mock = route([{ organization_id: ORG_ID, role: 'admin' }], (url) => {
      assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
      return jsonResponse([ROW]);
    });
    const response = await integrations(new Request('https://app.test/api/integrations', { headers: authHeaders() }));
    assert.equal(response.status, 200);
    const result = await body(response);
    assert.equal(result.integrations.length, 1);
    assert.equal(result.integrations[0].organization_id, undefined);
    assert.ok(mock.calls.some(call => call.url.includes('/auth/v1/user')));
  });
  it('lists multiple accounts for the same provider independently', async () => {
    const second = {
      ...ROW,
      id: '123e4567-e89b-42d3-a456-426614174002',
      display_name: 'X Brand Account',
      external_account_id: 'x-account-2',
    };
    route([{ organization_id: ORG_ID, role: 'admin' }], (url) => {
      assert.equal(url.pathname, '/rest/v1/organization_integrations');
      assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
      return jsonResponse([
        { ...ROW, external_account_id: 'x-account-1' },
        second,
      ]);
    });
    const response = await integrations(new Request('https://app.test/api/integrations', { headers: authHeaders() }));
    assert.equal(response.status, 200);
    const result = await body(response);
    assert.equal(result.integrations.length, 2);
    assert.deepEqual(result.integrations.map((item: any) => item.external_account_id), ['x-account-1', 'x-account-2']);
    assert.equal(result.integrations.every((item: any) => item.organization_id === undefined), true);
  });
  it('rejects viewers and unknown roles from managing integrations', async () => {
    for (const role of ['viewer', 'member', 'owner']) {
      route([{ organization_id: ORG_ID, role }]);
      const response = await integrations(new Request('https://app.test/api/integrations', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ provider: 'x', displayName: 'X' }) }));
      assert.equal(response.status, 403, `role ${role}`);
      restoreFetch();
    }
  });
  it('rejects invalid secrets when creating integrations', async () => {
    const invalidSecrets = [
      { unknown_secret: 'value' },
      { access_token: '' },
      { access_token: 123 },
      { access_token: 'x'.repeat(16385) },
    ];
    for (const secrets of invalidSecrets) {
      let rpcCalled = false;
      route([{ organization_id: ORG_ID, role: 'admin' }], () => {
        rpcCalled = true;
        return jsonResponse(ROW);
      });
      const response = await integrations(new Request('https://app.test/api/integrations', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ provider: 'x', displayName: 'X', secrets }),
      }));
      assert.equal(response.status, 400);
      assert.equal(rpcCalled, false);
      restoreFetch();
    }
  });
  it('creates integration and encrypted secrets in one RPC transaction', async () => {
    let rpcPayload: any;
    route([{ organization_id: ORG_ID, role: 'admin' }], (url, init) => {
      assert.equal(url.pathname, '/rest/v1/rpc/manage_organization_integration');
      rpcPayload = JSON.parse(String(init.body));
      return jsonResponse({ ...ROW, id: rpcPayload.p_integration_id });
    });
    const response = await integrations(new Request('https://app.test/api/integrations', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ provider: 'x', displayName: 'X', secrets: { access_token: 'plain-secret' } }) }));
    assert.equal(response.status, 201);
    const result = await body(response);
    assert.equal(JSON.stringify(result).includes('plain-secret'), false);
    assert.equal(rpcPayload.p_operation, 'create');
    assert.match(rpcPayload.p_integration_id, /^[0-9a-f-]{36}$/i);
    assert.equal(rpcPayload.p_secrets[0].secret_type, 'access_token');
    assert.equal(rpcPayload.p_secrets[0].encrypted_value.includes('plain-secret'), false);
    assert.equal(await decryptIntegrationSecret(rpcPayload.p_secrets[0].encrypted_value, rpcPayload.p_secrets[0].key_version, { organizationId: ORG_ID, integrationId: rpcPayload.p_integration_id, secretType: 'access_token' }), 'plain-secret');
    assert.equal(rpcPayload.p_organization_id, ORG_ID);
  });
  it('scopes reads by organization and returns not found for another tenant', async () => {
    route([{ organization_id: ORG_ID, role: 'admin' }], () => jsonResponse([]));
    const response = await integrations(new Request('https://app.test/api/integrations?id=123e4567-e89b-42d3-a456-426614174001', { headers: authHeaders() }));
    assert.equal(response.status, 404);
  });
  it('updates metadata and secrets in a single RPC and ignores client-controlled status', async () => {
    let rpcPayload: any;
    route([{ organization_id: ORG_ID, role: 'editor' }], (url, init) => {
      assert.equal(url.pathname, '/rest/v1/rpc/manage_organization_integration');
      rpcPayload = JSON.parse(String(init.body));
      return jsonResponse(ROW);
    });
    const response = await integrations(new Request('https://app.test/api/integrations?id=' + ROW.id, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ displayName: 'Renamed', status: 'connected', secrets: { access_token: 'new-secret' } }) }));
    assert.equal(response.status, 200);
    assert.equal(rpcPayload.p_operation, 'update');
    assert.equal(rpcPayload.p_display_name, 'Renamed');
    assert.equal(rpcPayload.p_secrets.length, 1);
    assert.equal(rpcPayload.p_secrets[0].encrypted_value.includes('new-secret'), false);
    assert.match(rpcPayload.p_secrets[0].encrypted_value, /^v1\.a1\./);
    assert.equal(rpcPayload.p_config, null);
  });
  it('disconnects through the tenant-scoped atomic RPC and preserves integration history', async () => {
    let rpcPayload: any;
    route([{ organization_id: ORG_ID, role: 'admin' }], (url, init) => {
      rpcPayload = JSON.parse(String(init.body));
      return jsonResponse({ ...ROW, status: 'disconnected', source_disconnected: true });
    });
    const response = await integrations(new Request('https://app.test/api/integrations?id=' + ROW.id, { method: 'DELETE', headers: authHeaders() }));
    assert.equal(response.status, 200);
    const result = await body(response);
    assert.equal(result.ok, true);
    assert.equal(typeof result.requestId, 'string');
    assert.equal(result.disconnected, true);
    assert.equal(result.sourceDisconnected, true);
    assert.equal(result.credentialsCleared, true);
    assert.equal(result.historyPreserved, true);
    assert.equal(rpcPayload.p_operation, 'disconnect');
    assert.equal(rpcPayload.p_organization_id, ORG_ID);
    assert.equal(rpcPayload.p_integration_id, ROW.id);
    assert.deepEqual(rpcPayload.p_secrets, []);
  });
  it('lists paginated sync history scoped to the authenticated organization and integration', async () => {
    const historyQueries: URL[] = [];
    route([{ organization_id: ORG_ID, role: 'viewer' }], (url) => {
      if (url.pathname.endsWith('/organization_integrations')) {
        assert.equal(url.searchParams.get('organization_id'), 'eq.' + ORG_ID);
        assert.equal(url.searchParams.get('id'), 'eq.' + ROW.id);
        return jsonResponse([ROW]);
      }
      if (url.pathname.endsWith('/integration_sync_runs')) {
        historyQueries.push(url);
        return jsonResponse([
          { id: 'run-3', status: 'success', started_at: '2026-11-12T10:03:00Z', finished_at: '2026-11-12T10:04:00Z', records_fetched: 3, records_persisted: 3, error_code: null, error_message: null },
          { id: 'run-2', status: 'partial', started_at: '2026-11-12T10:02:00Z', finished_at: '2026-11-12T10:02:30Z', records_fetched: 2, records_persisted: 1, error_code: null, error_message: null },
          { id: 'run-1', status: 'failed', started_at: '2026-11-12T10:01:00Z', finished_at: '2026-11-12T10:01:10Z', records_fetched: 0, records_persisted: 0, error_code: 'UPSTREAM_ERROR', error_message: 'Provider unavailable' },
        ]);
      }
      throw new Error('Unexpected storage request: ' + url.pathname);
    });
    const response = await integrations(new Request(
      'https://app.test/api/integrations?syncRuns=true&id=' + ROW.id + '&limit=2&offset=3',
      { headers: authHeaders() },
    ));
    assert.equal(response.status, 200);
    const result = await body(response);
    assert.equal(result.syncRuns.length, 2);
    assert.equal(result.syncRuns[0].id, 'run-3');
    assert.equal(result.syncRuns[1].id, 'run-2');
    assert.deepEqual(result.pagination, { limit: 2, offset: 3, hasMore: true });
    assert.equal(historyQueries.length, 1);
    assert.equal(historyQueries[0]!.searchParams.get('organization_id'), 'eq.' + ORG_ID);
    assert.equal(historyQueries[0]!.searchParams.get('integration_id'), 'eq.' + ROW.id);
    assert.equal(historyQueries[0]!.searchParams.get('limit'), '3');
    assert.equal(historyQueries[0]!.searchParams.get('offset'), '3');
  });
  it('does not query sync history when the integration belongs to another organization', async () => {
    let historyQueried = false;
    route([{ organization_id: ORG_ID, role: 'viewer' }], (url) => {
      if (url.pathname.endsWith('/organization_integrations')) return jsonResponse([]);
      if (url.pathname.endsWith('/integration_sync_runs')) historyQueried = true;
      return jsonResponse([]);
    });
    const response = await integrations(new Request(
      'https://app.test/api/integrations?syncRuns=true&id=' + ROW.id,
      { headers: authHeaders() },
    ));
    assert.equal(response.status, 404);
    assert.equal(historyQueried, false);
  });
  it('bounds sync history pagination parameters', async () => {
    route([{ organization_id: ORG_ID, role: 'viewer' }], (url) => url.pathname.endsWith('/organization_integrations') ? jsonResponse([ROW]) : jsonResponse([]));
    const response = await integrations(new Request(
      'https://app.test/api/integrations?syncRuns=true&id=' + ROW.id + '&limit=101',
      { headers: authHeaders() },
    ));
    assert.equal(response.status, 400);
    assert.equal((await body(response)).error.code, 'INVALID_PARAMETER');
  });
  it('rejects integration storage responses that exceed the configured byte limit', async () => {
    const restore = setEnv({ INTEGRATION_STORE_MAX_RESPONSE_BYTES: '1024' });
    try {
      route([{ organization_id: ORG_ID, role: 'admin' }], () => new Response(
        new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(2048))); controller.close(); } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ));
      const response = await integrations(new Request('https://app.test/api/integrations', { headers: authHeaders() }));
      assert.equal(response.status, 502);
      const result = await body(response);
      assert.equal(result.error.code, 'INTEGRATION_STORE_RESPONSE_TOO_LARGE');
    } finally {
      restore();
    }
  });
  it('times out while consuming a stalled integration storage response body', async () => {
    const restore = setEnv({ INTEGRATION_STORE_TIMEOUT_MS: '500' });
    try {
      route([{ organization_id: ORG_ID, role: 'admin' }], (_url, init) => new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            init.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')), { once: true });
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ));
      const response = await integrations(new Request('https://app.test/api/integrations', { headers: authHeaders() }));
      assert.equal(response.status, 504);
      const result = await body(response);
      assert.equal(result.error.code, 'INTEGRATION_STORE_TIMEOUT');
    } finally {
      restore();
    }
  });

});
