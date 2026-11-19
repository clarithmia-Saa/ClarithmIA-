import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import handler from '../api/_lib/organizations.ts';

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

const validRow = {
  organization_id: '22222222-2222-4222-8222-222222222222',
  organization_name: 'Acme',
  organization_slug: 'acme',
  membership_role: 'admin',
  created: true,
};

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

function authOk() {
  return Response.json({ id: userId });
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
    globalThis.fetch = (async () => { calls++; return authOk(); }) as typeof fetch;
    const result = await invoke(request('POST', {}, 'Token not-bearer'));
    assert.equal(result.status, 401);
    assert.equal(calls, 0);
  });

  it('verifies the user and provisions with the anon key and caller token', async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      if (url.pathname === '/auth/v1/user') return authOk();
      return Response.json([validRow]);
    }) as typeof fetch;

    const result = await invoke();
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
    assert.equal(result.body.organization.id, validRow.organization_id);
    assert.equal(result.body.organization.role, 'admin');
    assert.ok(result.headers['x-request-id']);
    assert.equal(result.body.requestId, result.headers['x-request-id']);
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
    globalThis.fetch = (async () => { calls++; return authOk(); }) as typeof fetch;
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

  it('returns 409 for a duplicate slug constraint only', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === '/auth/v1/user') return authOk();
      return Response.json({ code: '23505', constraint: 'organizations_slug_key' }, { status: 409 });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, 'ORGANIZATION_SLUG_TAKEN');
  });

  it('maps SQLSTATE domain errors to their semantic HTTP statuses', async () => {
    const cases = [
      ['21000', 409, 'ORGANIZATION_STATE_CONFLICT'],
      ['22023', 400, 'INVALID_ARGUMENT'],
      ['23503', 409, 'RESOURCE_CONFLICT'],
      ['28000', 401, 'UPSTREAM_AUTH_FAILED'],
      ['42501', 403, 'UPSTREAM_FORBIDDEN'],
    ] as const;
    for (const [code, status, expectedCode] of cases) {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (new URL(String(input)).pathname === '/auth/v1/user') return authOk();
        return Response.json({ code }, { status: 400 });
      }) as typeof fetch;
      const result = await invoke();
      assert.equal(result.status, status, code);
      assert.equal(result.body.error.code, expectedCode, code);
      assert.equal(result.body.error.retryable, false, code);
    }
  });

  it('does not mislabel unrelated unique violations as a taken slug', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (new URL(String(input)).pathname === '/auth/v1/user') return authOk();
      return Response.json({ code: '23505', constraint: 'some_other_unique_key' }, { status: 409 });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, 'RESOURCE_CONFLICT');
  });

  it('returns 413 when a pre-parsed request body exceeds the limit', async () => {
    globalThis.fetch = (async () => authOk()) as typeof fetch;
    const result = await invoke(request('POST', { name: 'A'.repeat(20_000), slug: 'acme' }));
    assert.equal(result.status, 413);
    assert.equal(result.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  it('rejects malformed JSON', async () => {
    globalThis.fetch = (async () => authOk()) as typeof fetch;
    const result = await invoke(request('POST', '{invalid'));
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'INVALID_JSON');
  });

  it('rejects incomplete successful RPC payloads', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (new URL(String(input)).pathname === '/auth/v1/user') return authOk();
      return Response.json([{ ...validRow, membership_role: 'owner' }]);
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 502);
    assert.equal(result.body.error.code, 'INVALID_PROVISIONING_RESPONSE');
  });

  it('returns a retryable 503 when Supabase Auth is unavailable', async () => {
    globalThis.fetch = (async () => { throw new Error('network down'); }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 503);
    assert.equal(result.body.error.code, 'AUTH_PROVIDER_UNAVAILABLE');
    assert.equal(result.body.error.retryable, true);
  });

  it('returns a retryable timeout response when Supabase Auth exceeds the deadline', async () => {
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    })) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 504);
    assert.equal(result.body.error.code, 'AUTH_PROVIDER_TIMEOUT');
    assert.equal(result.body.error.retryable, true);
  });

  it('returns a retryable timeout response when the provisioning RPC times out', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(String(input)).pathname === '/auth/v1/user') return authOk();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 504);
    assert.equal(result.body.error.code, 'PROVISIONING_TIMEOUT');
    assert.equal(result.body.error.retryable, true);
  });

  it('rejects malformed RPC JSON', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (new URL(String(input)).pathname === '/auth/v1/user') return authOk();
      return new Response('{invalid', { status: 200 });
    }) as typeof fetch;
    const result = await invoke();
    assert.equal(result.status, 502);
    assert.equal(result.body.error.code, 'INVALID_PROVISIONING_RESPONSE');
  });
});
