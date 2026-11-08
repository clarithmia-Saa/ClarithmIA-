import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import organizations from '../../server/functions/organizations.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature';
const userId = '11111111-1111-4111-8111-111111111111';

beforeEach(() => { restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' }); });
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

describe('Organizations provisioning endpoint', () => {
  it('rejects requests without a bearer token', async () => {
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', body: '{}' }));
    assert.equal(response.status, 401);
  });

  it('validates the Supabase user and calls the RPC with the user token and anon key', async () => {
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      assert.equal(url.pathname, '/rest/v1/rpc/provision_organization');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer ' + token);
      assert.equal(headers.get('apikey'), 'anon');
      return jsonResponse([{ organization_id: 'org-1', organization_name: 'Acme', organization_slug: 'acme', membership_role: 'admin', created: true }]);
    });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Acme', slug: 'acme' }) }));
    assert.equal(response.status, 200);
    const body = await response.json() as any;
    assert.equal(body.organization.role, 'admin');
    assert.equal(body.created, true);
    assert.equal(mock.calls.length, 2);
  });

  it('rejects invalid slugs before invoking the RPC', async () => {
    const mock = mockFetch(() => jsonResponse({ id: userId }));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Acme', slug: '../admin' }) }));
    assert.equal(response.status, 400);
    assert.equal(mock.calls.length, 1);
  });

  it('rejects an invalid Supabase session without calling the provisioning RPC', async () => {
    const mock = mockFetch(() => jsonResponse({ message: 'invalid token' }, 401));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', headers: { authorization: 'Bearer invalid', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Acme', slug: 'acme' }) }));
    assert.equal(response.status, 401);
    assert.equal(mock.calls.length, 1);
  });

  it('returns a conflict when the requested slug is already taken', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      return jsonResponse({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409);
    });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Acme', slug: 'acme' }) }));
    assert.equal(response.status, 409);
    const body = await response.json() as { error?: { code?: string } };
    assert.equal(body.error?.code, 'ORGANIZATION_SLUG_TAKEN');
    assert.equal(mock.calls.length, 2);
  });

  it('maps a missing RPC resource (P0002) to HTTP 404 instead of infrastructure failure', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      return jsonResponse({ code: 'P0002', message: 'organization not found' }, 404);
    });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Acme', slug: 'acme' }),
    }));
    assert.equal(response.status, 404);
    const body = await response.json() as { error?: { code?: string; retryable?: boolean } };
    assert.equal(body.error?.code, 'RESOURCE_NOT_FOUND');
    assert.equal(body.error?.retryable, false);
    assert.equal(mock.calls.length, 2);
  });

  it('does not use the service-role key when calling the RPC', async () => {
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      const headers = new Headers(init.headers);
      assert.equal(headers.get('apikey'), 'anon');
      assert.equal(headers.get('authorization'), 'Bearer ' + token);
      assert.equal(headers.get('apikey')?.includes('service'), false);
      return jsonResponse([{ organization_id: 'org-1', organization_name: 'Acme', organization_slug: 'acme', membership_role: 'admin', created: true }]);
    });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Acme', slug: 'acme' }) }));
    assert.equal(response.status, 200);
    assert.equal(mock.calls.length, 2);
  });


  it('rejects null, arrays and primitive JSON bodies without invoking the RPC', async () => {
    for (const body of ['null', '[]', '"text"', '42']) {
      const mock = mockFetch(() => jsonResponse({ id: userId }));
      restoreFetch = mock.restore;
      const response = await organizations(new Request('https://x.test/api/organizations', {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body,
      }));
      assert.equal(response.status, 400, body);
      assert.equal(mock.calls.length, 1, body);
      restoreFetch();
      restoreFetch = () => {};
    }
  });

  it('returns 400 for malformed request JSON', async () => {
    const mock = mockFetch(() => jsonResponse({ id: userId }));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{',
    }));
    assert.equal(response.status, 400);
    assert.equal(mock.calls.length, 1);
  });

  it('maps malformed Supabase Auth JSON to a retryable 503', async () => {
    const mock = mockFetch(() => new Response('{invalid', { status: 200, headers: { 'content-type': 'application/json' } }));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{"name":"Acme","slug":"acme"}',
    }));
    assert.equal(response.status, 503);
    const body = await response.json() as { error?: { code?: string; retryable?: boolean } };
    assert.equal(body.error?.code, 'AUTH_PROVIDER_INVALID_RESPONSE');
    assert.equal(body.error?.retryable, true);
    assert.equal(mock.calls.length, 1);
  });

  it('maps Supabase Auth server errors to 503 rather than invalid credentials', async () => {
    const mock = mockFetch(() => jsonResponse({ message: 'temporarily unavailable' }, 500));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{"name":"Acme","slug":"acme"}',
    }));
    assert.equal(response.status, 503);
    const body = await response.json() as { error?: { code?: string } };
    assert.equal(body.error?.code, 'AUTH_PROVIDER_UNAVAILABLE');
    assert.equal(mock.calls.length, 1);
  });

  it('maps Auth network failures to 503 and never calls the RPC', async () => {
    const mock = mockFetch(() => { throw new Error('network unavailable'); });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{"name":"Acme","slug":"acme"}',
    }));
    assert.equal(response.status, 503);
    assert.equal(mock.calls.length, 1);
  });

  it('rejects invalid organization names before invoking the RPC', async () => {
    const mock = mockFetch(() => jsonResponse({ id: userId }));
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{"name":" ","slug":"acme"}',
    }));
    assert.equal(response.status, 400);
    assert.equal(mock.calls.length, 1);
  });

  it('does not label non-unique RPC conflicts as a taken slug', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      return jsonResponse({ code: '23503', message: 'foreign key violation' }, 409);
    });
    restoreFetch = mock.restore;
    const response = await organizations(new Request('https://x.test/api/organizations', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{"name":"Acme","slug":"acme"}',
    }));
    assert.equal(response.status, 409);
    const body = await response.json() as { error?: { code?: string } };
    assert.equal(body.error?.code, 'RESOURCE_CONFLICT');
    assert.equal(mock.calls.length, 2);
  });

});
