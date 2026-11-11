import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import integrations from '../../server/functions/integrations.ts';
import { decryptIntegrationSecret } from '../../server/lib/integration-crypto.ts';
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
  it('deletes through the tenant-scoped atomic RPC', async () => {
    let rpcPayload: any;
    route([{ organization_id: ORG_ID, role: 'admin' }], (url, init) => {
      rpcPayload = JSON.parse(String(init.body));
      return jsonResponse({ deleted: true });
    });
    const response = await integrations(new Request('https://app.test/api/integrations?id=' + ROW.id, { method: 'DELETE', headers: authHeaders() }));
    assert.equal(response.status, 200);
    assert.equal(rpcPayload.p_operation, 'delete');
    assert.equal(rpcPayload.p_organization_id, ORG_ID);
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
