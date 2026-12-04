import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomUUID } from 'node:crypto';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function leaseCall(path: 'try_acquire_ai_provider_lease' | 'release_ai_provider_lease', body: Record<string, unknown>) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase service configuration missing');
  const response = await fetch(new URL(`/rest/v1/rpc/${path}`, base), {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Lease RPC ${path} failed with HTTP ${response.status}`);
  return response.json();
}

async function runScenario(mode: 'global' | 'organization') {
  const count = mode === 'global' ? 16 : 8;
  const orgId = '10000000-0000-4000-8000-000000000001';
  const attempts = Array.from({ length: count }, async (_, index) => {
    const leaseId = randomUUID();
    const organizationId = mode === 'global'
      ? `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
      : orgId;
    const acquired = await leaseCall('try_acquire_ai_provider_lease', {
      p_lease_id: leaseId, p_organization_id: organizationId,
      p_max_global: 12, p_max_per_org: 2, p_ttl_seconds: 30,
    });
    if (acquired !== true) return false;
    try { await pause(900); return true; }
    finally { await leaseCall('release_ai_provider_lease', { p_lease_id: leaseId }); }
  });
  const results = await Promise.all(attempts);
  return { attempts: count, acquired: results.filter(Boolean).length, rejected: results.filter((v) => !v).length };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const expected = process.env.AI_LEASE_PROBE_TOKEN ?? '';
  const supplied = typeof req.query.token === 'string' ? req.query.token : '';
  if (!expected || supplied.length !== expected.length || supplied !== expected) return res.status(404).json({ error: 'Not found' });
  try {
    const global = await runScenario('global');
    const organization = await runScenario('organization');
    return res.status(200).json({
      ok: global.acquired === 12 && organization.acquired === 2,
      globalLimit: { expected: 12, ...global },
      organizationLimit: { expected: 2, ...organization },
    });
  } catch {
    return res.status(500).json({ error: 'Concurrency probe failed; inspect restricted runtime logs' });
  }
}
