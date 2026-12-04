import { randomUUID, timingSafeEqual } from 'node:crypto';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function leaseCall(path: 'try_acquire_ai_provider_lease' | 'release_ai_provider_lease', body: Record<string, unknown>): Promise<boolean> {
  const base = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase service configuration missing');
  const response = await fetch(base + '/rest/v1/rpc/' + path, {
    method: 'POST',
    headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Lease RPC returned HTTP ' + response.status);
  if (path === 'release_ai_provider_lease') return true;
  return (await response.json()) === true;
}

async function scenario(mode: 'global' | 'organization') {
  const count = mode === 'global' ? 16 : 8;
  const orgId = '10000000-0000-4000-8000-000000000001';
  const attempts = Array.from({ length: count }, async (_, index) => {
    const leaseId = randomUUID();
    const organizationId = mode === 'global'
      ? '20000000-0000-4000-8000-' + String(index + 1).padStart(12, '0')
      : orgId;
    const acquired = await leaseCall('try_acquire_ai_provider_lease', {
      p_lease_id: leaseId,
      p_organization_id: organizationId,
      p_max_global: 12,
      p_max_per_org: 2,
      p_ttl_seconds: 30,
    });
    if (!acquired) return false;
    try {
      await pause(900);
      return true;
    } finally {
      await leaseCall('release_ai_provider_lease', { p_lease_id: leaseId });
    }
  });
  const results = await Promise.all(attempts);
  return { attempts: count, acquired: results.filter(Boolean).length, rejected: results.filter((value) => !value).length };
}

export async function runLeaseConcurrencyProbe(request: Request): Promise<Response> {
  const expected = process.env.AI_LEASE_PROBE_TOKEN ?? '';
  const supplied = request.headers.get('x-ai-lease-probe-token') ?? '';
  const matches = expected.length > 0 && supplied.length === expected.length &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
  if (process.env.VERCEL_ENV !== 'preview' || process.env.AI_LEASE_PROBE_ENABLED !== 'true' || !matches) {
    return Response.json({ error: 'Not found' }, { status: 404, headers: { 'cache-control': 'no-store' } });
  }
  if (request.method !== 'GET') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  try {
    const global = await scenario('global');
    const organization = await scenario('organization');
    const ok = global.acquired === 12 && organization.acquired === 2 &&
      global.rejected === 4 && organization.rejected === 6;
    return Response.json({ ok, globalLimit: { expected: 12, ...global }, organizationLimit: { expected: 2, ...organization } }, {
      status: ok ? 200 : 409,
      headers: { 'cache-control': 'no-store' },
    });
  } catch {
    return Response.json({ error: 'Probe failed; inspect restricted Vercel runtime logs' }, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}
