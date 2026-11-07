import { constantTimeEqual } from './auth.ts';
import { AppError, unauthorized } from './errors.ts';
import { getIntegration, getIntegrationSecret, isIntegrationId } from './integrations.ts';

/**
 * Resolves the tenant exclusively from the integration UUID stored in the
 * database. The organization is never accepted from headers or webhook JSON.
 */
export async function resolveWebhookIntegration(req: Request, url: URL) {
  const integrationId = url.searchParams.get('integration_id');
  const candidate = req.headers.get('x-webhook-token')?.trim();
  if (!integrationId || !isIntegrationId(integrationId) || !candidate) {
    throw unauthorized('Invalid webhook credentials.');
  }

  const integration = await getIntegration('', integrationId).catch(() => null);
  // The first lookup is intentionally not used for authorization because it
  // must be tenant-scoped. Resolve by globally unique UUID using the service
  // role, then validate its status and encrypted secret below.
  const row = integration ?? await getIntegrationByPublicId(integrationId);
  if (!row || row.provider !== 'webhook' || !['pending', 'connected'].includes(row.status)) {
    throw unauthorized('Invalid webhook credentials.');
  }

  const secret = await getIntegrationSecret(row.organization_id, row.id, 'webhook_secret');
  if (!secret || !(await constantTimeEqual(candidate, secret))) {
    throw unauthorized('Invalid webhook credentials.');
  }
  return row;
}

async function getIntegrationByPublicId(integrationId: string) {
  const { optionalEnv } = await import('./env.ts');
  const { fetchJson } = await import('./http-client.ts');
  const { AppError: ErrorType } = await import('./errors.ts');
  const base = optionalEnv('SUPABASE_URL')?.replace(/\\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) throw new ErrorType(503, 'INTEGRATION_STORE_UNAVAILABLE', 'Integration storage is unavailable.', { retryable: true });
  const query = new URLSearchParams({ select: 'id,organization_id,provider,status', id: 'eq.' + integrationId, limit: '1' });
  const result = await fetchJson<Array<{id:string;organization_id:string;provider:string;status:string}>>({
    upstream: 'Supabase',
    url: base + '/rest/v1/organization_integrations?' + query,
    method: 'GET',
    headers: { apikey: key, authorization: 'Bearer ' + key },
    deadlineAt: Date.now() + 5000,
    log: { info() {}, warn() {}, error() {}, debug() {} } as any,
  });
  return result.data?.[0] ?? null;
}
