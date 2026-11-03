import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import integrations from '../functions/integrations.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const ORG_ID = 'org_alpha';
const JWT = 'header.payload.signature';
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
      return jsonResponse([{ id: '123e4567-e89b-42d3-a456-426614174000', organization_id: ORG_ID, provider: 'x', display_name: 'X principal', status: 'connected', external_account_id: null, config: {}, last_sync_at: null, created_at: '', updated_at: '' }]);
    });
    const response = await integrations(new Request('https://app.test/api/integrations', { headers: authHeaders() }));
    assert.equal(response.status, 200);
    const result = await body(response);
    assert.equal(result.integrations.length, 1);
    assert.equal(result.integrations[0].organization_id, undefined);
    assert.ok(mock.calls.some(call => call.url.includes('/auth/v1/user')));
  });
  it('rejects viewers from creating integrations', async () => {
    route([{ organization_id: ORG_ID, role: 'viewer' }]);
    const response = await integrations(new Request('https://app.test/api/integrations', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ provider: 'x', displayName: 'X' }) }));
    assert.equal(response.status, 403);
  });
  it('encrypts submitted secrets and never returns plaintext', async () => {
    let secretPayload: any;
    route([{ organization_id: ORG_ID, role: 'admin' }], (url, init) => {
      if (url.pathname.endsWith('/organization_integrations')) return jsonResponse([{ id: '123e4567-e89b-42d3-a456-426614174001', organization_id: ORG_ID, provider: 'x', display_name: 'X', status: 'pending', external_account_id: null, config: {}, last_sync_at: null, created_at: '', updated_at: '' }]);
      if (url.pathname.endsWith('/integration_secrets')) { secretPayload = JSON.parse(String(init.body)); return jsonResponse([]); }
      return jsonResponse([]);
    });
    const response = await integrations(new Request('https://app.test/api/integrations', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ provider: 'x', displayName: 'X', secrets: { access_token: 'plain-secret' } }) }));
    assert.equal(response.status, 201);
    const result = await body(response);
    assert.equal(JSON.stringify(result).includes('plain-secret'), false);
    assert.equal(secretPayload[0].encrypted_value.includes('plain-secret'), false);
    assert.equal(secretPayload[0].organization_id, ORG_ID);
  });
  it('returns not found for an integration owned by another organization', async () => {
    route([{ organization_id: ORG_ID, role: 'admin' }], () => jsonResponse([]));
    const response = await integrations(new Request('https://app.test/api/integrations?id=123e4567-e89b-42d3-a456-426614174001', { headers: authHeaders() }));
    assert.equal(response.status, 404);
  });
  it('does not accept client-controlled status changes', async () => {
    route([{ organization_id: ORG_ID, role: 'admin' }], (url, init) => {
      if (url.pathname.endsWith('/organization_integrations')) {
        if (init.method === 'PATCH') assert.equal(JSON.parse(String(init.body)).status, undefined);
        return jsonResponse([{ id: '123e4567-e89b-42d3-a456-426614174001', organization_id: ORG_ID, provider: 'x', display_name: 'X', status: 'pending', config: {} }]);
      }
      return jsonResponse([]);
    });
    const response = await integrations(new Request('https://app.test/api/integrations?id=123e4567-e89b-42d3-a456-426614174001', { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ status: 'connected' }) }));
    assert.equal(response.status, 200);
  });
});
