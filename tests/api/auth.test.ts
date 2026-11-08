import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { requireSourcesAuth } from '../../server/lib/auth.ts';
import { BASE_ENV, INTERNAL_KEY, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({
    ...BASE_ENV,
    INTERNAL_ORGANIZATION_KEYS: undefined,
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key',
    SUPABASE_ANON_KEY: 'mock-anon-key',
  });
});

afterEach(() => {
  restoreEnv();
  restoreFetch();
  restoreFetch = () => {};
});

const userId = '11111111-1111-4111-8111-111111111111';
const validLookingJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJl';

describe('Authentication & tenant membership verification', () => {
  it('rejects requests with missing Authorization header', async () => {
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources')),
      (err: any) => err.status === 401 && err.code === 'UNAUTHORIZED',
    );
  });

  it('rejects malformed bearer tokens and fake session tokens', async () => {
    for (const token of ['invalid.token', 'session_default_clarithmia']) {
      await assert.rejects(
        () => requireSourcesAuth(new Request('https://x.test/api/sources', {
          headers: { authorization: `Bearer ${token}` },
        })),
        (err: any) => err.status === 401,
      );
    }
  });

  it('resolves organization and role from verified membership, not JWT claims', async () => {
    const m = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') {
        return jsonResponse({ id: userId, app_metadata: { organization_id: 'attacker_org', role: 'admin' } });
      }
      if (url.pathname === '/rest/v1/organization_members') {
        assert.match(url.search, /user_id=eq\./);
        assert.match(url.search, /organization_id=eq\.org_acme/);
        return jsonResponse([{ organization_id: 'org_acme', role: 'editor' }]);
      }
      return jsonResponse({ error: 'not found' }, 404);
    });
    restoreFetch = m.restore;

    const identity = await requireSourcesAuth(new Request('https://x.test/api/sources', {
      method: 'GET',
      headers: {
        authorization: `Bearer ${validLookingJwt}`,
        'x-organization-id': 'org_acme',
      },
    }));

    assert.equal(identity.source, 'supabase_token');
    assert.equal(identity.orgId, 'org_acme');
    assert.equal(identity.role, 'editor');
    assert.equal(m.calls.length, 2);
  });

  it('rejects an access token that Supabase Auth does not validate', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ message: 'invalid token' }, 401)
      : jsonResponse([], 200));
    restoreFetch = m.restore;

    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 401 && err.code === 'UNAUTHORIZED',
    );
  });

  it('rejects users who do not belong to the requested organization', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : jsonResponse([], 200));
    restoreFetch = m.restore;

    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_other' },
      })),
      (err: any) => err.status === 403 && err.code === 'ORGANIZATION_ACCESS_DENIED',
    );
  });

  it('requires an organization selection when the user belongs to multiple organizations', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : jsonResponse([
          { organization_id: 'org_a', role: 'viewer' },
          { organization_id: 'org_b', role: 'admin' },
        ], 200));
    restoreFetch = m.restore;

    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}` },
      })),
      (err: any) => err.status === 400 && err.code === 'ORGANIZATION_REQUIRED',
    );
  });

  it('does not allow viewer role to modify sources', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : jsonResponse([{ organization_id: 'org_acme', role: 'viewer' }], 200));
    restoreFetch = m.restore;

    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        method: 'POST',
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 403 && err.code === 'INSUFFICIENT_ROLE',
    );
  });

  it('supports trusted server-to-server calls using the internal API key', async () => {
    const identity = await requireSourcesAuth(new Request('https://x.test/api/sources', {
      method: 'GET',
      headers: { 'x-api-key': INTERNAL_KEY },
    }));
    assert.equal(identity.source, 'internal_key');
    assert.equal(identity.orgId, 'org_test_default');
    assert.equal(identity.role, 'admin');
  });


  it('scopes internal credentials to the organization mapped to that secret', async () => {
    const secretA = 'org-a-internal-secret-with-at-least-32-chars';
    const secretB = 'org-b-internal-secret-with-at-least-32-chars';
    const restoreScopedEnv = setEnv({
      ...BASE_ENV,
      INTERNAL_ORGANIZATION_KEYS: JSON.stringify({
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': secretA,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb': secretB,
      }),
    });
    const identity = await requireSourcesAuth(new Request('https://x.test/api/sources', {
      method: 'GET',
      headers: { 'x-api-key': secretA },
    }));
    assert.equal(identity.orgId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.equal(identity.source, 'internal_key');
    restoreScopedEnv();
  });

  it('rejects an organization-scoped key when x-organization-id selects another tenant', async () => {
    const secret = 'org-a-internal-secret-with-at-least-32-chars';
    const restoreScopedEnv = setEnv({
      ...BASE_ENV,
      INTERNAL_ORGANIZATION_KEYS: JSON.stringify({
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': secret,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb': 'org-b-internal-secret-with-at-least-32-chars',
      }),
    });
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: {
          'x-api-key': secret,
          'x-organization-id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        },
      })),
      (err: any) => err.status === 401 && err.code === 'UNAUTHORIZED',
    );
    restoreScopedEnv();
  });

  it('restricts the legacy global internal key to DEFAULT_ORGANIZATION_ID', async () => {
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: {
          'x-api-key': INTERNAL_KEY,
          'x-organization-id': 'org_another_tenant',
        },
      })),
      (err: any) => err.status === 401 && err.code === 'UNAUTHORIZED',
    );
  });

  it('rejects malformed organization key maps and secrets shorter than 32 characters', async () => {
    for (const value of ['not-json', JSON.stringify({ 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': 'short' })]) {
      const restoreScopedEnv = setEnv({ ...BASE_ENV, INTERNAL_ORGANIZATION_KEYS: value });
      await assert.rejects(
        () => requireSourcesAuth(new Request('https://x.test/api/sources', {
          headers: { 'x-api-key': 'some-candidate-secret-value' },
        })),
        (err: any) => err.status === 500 && err.code === 'CONFIG_MISSING',
      );
      restoreScopedEnv();
    }
  });

  it('fails closed with a retryable error when Supabase Auth is unavailable', async () => {
    const m = mockFetch(() => jsonResponse({ message: 'upstream failure' }, 500));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'AUTH_PROVIDER_UNAVAILABLE' && err.retryable === true,
    );
    assert.equal(m.calls.length, 1);
  });

  it('treats a malformed successful Auth response as a provider failure', async () => {
    const m = mockFetch(() => new Response('{invalid-json', { status: 200 }));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'AUTH_PROVIDER_INVALID_RESPONSE',
    );
    assert.equal(m.calls.length, 1);
  });

  it('rejects a successful Auth response without a valid user UUID', async () => {
    const m = mockFetch(() => jsonResponse({ id: 'not-a-uuid' }));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 401 && err.code === 'UNAUTHORIZED',
    );
    assert.equal(m.calls.length, 1);
  });

  it('fails closed when the Auth provider request throws', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('network unavailable'); }) as typeof fetch;
    restoreFetch = () => { globalThis.fetch = originalFetch; };
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'AUTH_PROVIDER_UNAVAILABLE' && err.retryable === true,
    );
  });

  it('fails closed when the membership service returns a server error', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : jsonResponse({ message: 'database unavailable' }, 500));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'TENANCY_LOOKUP_FAILED' && err.retryable === true,
    );
  });

  it('fails closed when the membership service returns malformed JSON', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : new Response('{invalid-json', { status: 200 }));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'TENANCY_LOOKUP_FAILED' && err.retryable === true,
    );
  });

  it('bounds Supabase Auth response time and fails closed on timeout', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    })) as typeof fetch;
    restoreFetch = () => { globalThis.fetch = originalFetch; };
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'AUTH_PROVIDER_TIMEOUT',
    );
  });

  it('rejects oversized successful Supabase Auth responses', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ id: userId, padding: 'x'.repeat(70 * 1024) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
    restoreFetch = () => { globalThis.fetch = originalFetch; };
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 502 && err.code === 'AUTH_PROVIDER_INVALID_RESPONSE',
    );
  });

  it('fails closed when the membership lookup times out', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId });
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      });
    }) as typeof fetch;
    restoreFetch = () => { globalThis.fetch = originalFetch; };
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'TENANCY_PROVIDER_TIMEOUT' && err.retryable === true,
    );
  });

  it('maps oversized membership responses to a retryable tenancy failure', async () => {
    const m = mockFetch((url) => url.pathname === '/auth/v1/user'
      ? jsonResponse({ id: userId })
      : new Response(JSON.stringify([{ organization_id: 'org_acme', role: 'admin', padding: 'x'.repeat(70 * 1024) }]), { status: 200 }));
    restoreFetch = m.restore;
    await assert.rejects(
      () => requireSourcesAuth(new Request('https://x.test/api/sources', {
        headers: { authorization: `Bearer ${validLookingJwt}`, 'x-organization-id': 'org_acme' },
      })),
      (err: any) => err.status === 503 && err.code === 'TENANCY_LOOKUP_FAILED' && err.retryable === true,
    );
  });

});
