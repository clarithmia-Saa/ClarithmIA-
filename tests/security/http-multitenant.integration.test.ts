import assert from 'node:assert/strict';
import { test } from 'node:test';

const config = {
  baseUrl: process.env.VERCEL_HTTP_TEST_URL,
  supabaseUrl: process.env.SUPABASE_TEST_URL,
  userAToken: process.env.SUPABASE_TEST_USER_A_TOKEN,
  userBToken: process.env.SUPABASE_TEST_USER_B_TOKEN,
  organizationA: process.env.SUPABASE_TEST_ORG_A_ID,
  organizationB: process.env.SUPABASE_TEST_ORG_B_ID,
};
const required = Object.values(config).every((value) => typeof value === 'string' && value.trim().length > 0);
const skipReason = 'Configure the isolated Vercel Preview URL and dedicated secondary-Supabase test credentials.';
let baseUrl = new URL('https://invalid.local');

function validateConfiguration(): void {
  assert.ok(config.baseUrl && config.supabaseUrl);
  baseUrl = new URL(config.baseUrl);
  const supabaseUrl = new URL(config.supabaseUrl);
  assert.equal(baseUrl.protocol, 'https:');
  assert.match(baseUrl.hostname, /vercel\.app$/i, 'Only a Vercel Preview deployment is allowed');
  assert.equal(baseUrl.pathname, '/', 'Provide the deployment origin, without a path');
  assert.equal(supabaseUrl.protocol, 'https:');
  assert.notEqual(supabaseUrl.hostname, 'tawvmtfqvcniaoqovpzq.supabase.co', 'Production Supabase is forbidden');
  assert.equal(supabaseUrl.hostname, 'gzxvyfhaxeyurdkqdvwm.supabase.co', 'Use the dedicated secondary Supabase project');
  assert.notEqual(config.organizationA, config.organizationB);
}

async function request(path: string, token?: string, organizationId?: string): Promise<Response> {
  const headers = new Headers({ accept: 'application/json' });
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (organizationId) headers.set('x-organization-id', organizationId);
  return fetch(new URL(path, baseUrl), { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
}

async function expectJson(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text();
  let body: unknown;
  try { body = JSON.parse(raw); } catch { assert.fail(`Expected JSON response; received HTTP ${response.status}`); }
  assert.ok(body && typeof body === 'object' && !Array.isArray(body));
  return body as Record<string, unknown>;
}

test('HTTP test configuration is isolated to the secondary Supabase and Vercel Preview', { skip: !required && skipReason }, () => {
  validateConfiguration();
});

test('Preview rejects missing and invalid Supabase sessions', { skip: !required && skipReason }, async () => {
  const missing = await request('/api/sources');
  assert.equal(missing.status, 401);
  const invalid = await request('/api/sources', 'invalid.test.token');
  assert.equal(invalid.status, 401);
});

for (const [label, token, ownOrg, otherOrg] of [
  ['A', config.userAToken, config.organizationA, config.organizationB],
  ['B', config.userBToken, config.organizationB, config.organizationA],
] as const) {
  test(`user ${label} can access its own sources and cannot select the other tenant`, { skip: !required && skipReason }, async () => {
    const own = await request('/api/sources', token, ownOrg);
    assert.equal(own.status, 200, `Own tenant sources request returned HTTP ${own.status}`);
    const body = await expectJson(own);
    assert.ok(Array.isArray(body.sources));
    for (const source of body.sources as Array<Record<string, unknown>>) {
      assert.equal(source.organizationId, ownOrg);
    }
    const cross = await request('/api/sources', token, otherOrg);
    assert.equal(cross.status, 403, 'Cross-tenant source access must be denied');
  });

  test(`user ${label} can list integrations only in its own tenant context`, { skip: !required && skipReason }, async () => {
    const own = await request('/api/integrations', token, ownOrg);
    assert.equal(own.status, 200, `Own tenant integrations request returned HTTP ${own.status}`);
    const body = await expectJson(own);
    assert.ok(Array.isArray(body.integrations));
    const cross = await request('/api/integrations', token, otherOrg);
    assert.equal(cross.status, 403, 'Cross-tenant integration access must be denied');
  });
}
