import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import handler from '../api/organizations.ts';

type FakeResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  setHeader(name: string, value: string): void;
  end(value?: string): void;
};

function responseRecorder(): FakeResponse {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = value; },
  };
}

function request(method = 'POST', body: unknown = { name: 'Acme', slug: 'acme' }, authorization = 'Bearer test-access-token') {
  return {
    method,
    headers: { authorization },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
const userId = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://mock.supabase.co///';
  process.env.SUPABASE_ANON_KEY = 'public-anon-key';
  delete process.env.VITE_SUPABASE_URL;
  delete process.env.VITE_SUPABASE_ANON_KEY;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

async function invoke(req = request()) {
  const res = responseRecorder();
  await handler(req as never, res as never);
  return { status: res.statusCode, headers: res.headers, body: JSON.parse(res.body || '{}') };
}

describe('Vercel POST /api/organizations', () => {
  it('rejects methods other than POST', async () => {
    const result = await invoke(request('GET'));
    assert.equal(result.status, 405);
    assert.equal(result.headers.allow, 'POST');
    assert.equal(result.body.error.code, 'METHOD_NOT_ALLOWED');
  });

  it('rejects missing or malformed bearer tokens before calling Supabase', async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return Response.json({ id: userId }); }) as typeof fetch;
    const result = await invoke(request('POST', {}, 'Token not-bearer'));
    assert.equal(result.status, 401);
    assert.equal(calls, 0);
  });

  it('verifies the user and provisions with the anon key and caller token', async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      if (url.pathname === '/auth/v1/user') return Response.json({ id: userId });
      return Response.json([{
        organization_id: 'org-1',
        organization_name: 'Acme',
        organization_slug: 'acme',
        membership_role: 'admin',
        created: true,
      }]);
    }) as typeof fetch;

    const result = await invoke();
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.organization.id, 'org-1');
    assert.equal(result.body.organization.role, 'admin');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url.origin, 'https://mock.supabase.co');
    assert.equal(calls[0].url.pathname, '/auth/v1/user');
    assert.equal(calls[1].url.pathname, '/rest/v1/rpc/provision_organization');
    const rpcHeaders = new Headers(calls[1].init?.headers);
    assert.equal(rpcHeaders.get('apikey'), 'public-anon-key');
    assert.equal(rpcHeaders.get('authorization'), 'Bearer test-access-token');
    assert.equal(rpcHeaders.get('apikey')?.includes('service_role'), false);
    assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { p_name: 'Acme', p_slug: 'acme' });
  });

  it('rejects invalid organization slugs without invoking the provisioning RPC', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return Response.json({ id: userId });
    }) as typeof fetch;
    const result = await invoke(request('POST', { name: 'Acme', slug: '../admin' }));
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'INVALID_ORGANIZATION_SLUG');
    assert.equal(calls, 1);
  });

  it('rejects invalid Supabase sessions', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return Response.json({ message: 'invalid token' }, { status: 401 });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 401);
    assert.equal(result.body.error.code, 'UNAUTHORIZED');
    assert.equal(calls, 1);
  });

  it('returns 409 when the organization slug is already taken', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/auth/v1/user') return Response.json({ id: userId });
      return Response.json({ code: '23505' }, { status: 409 });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, 'ORGANIZATION_SLUG_TAKEN');
  });

  it('returns a retryable 503 when Supabase Auth is unavailable', async () => {
    globalThis.fetch = (async () => { throw new Error('network down'); }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'AUTH_PROVIDER_UNAVAILABLE');
    assert.equal(result.body.error.retryable, true);
  });

  it('returns 400 for malformed JSON', async () => {
    globalThis.fetch = (async () => Response.json({ id: userId })) as typeof fetch;
    const result = await invoke(request('POST', '{invalid'));
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'INVALID_JSON');
  });
});
