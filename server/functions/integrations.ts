import { requireSourcesAuth } from '../lib/auth.ts';
import { encryptIntegrationSecret, type IntegrationSecretContext } from '../lib/integration-crypto.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { intParam } from '../lib/params.ts';
import { createHandler } from '../lib/http.ts';
import { createIntegration, disconnectIntegration, getIntegration, isIntegrationId, isIntegrationProvider, listIntegrationSyncRuns, listIntegrations, sanitizeIntegrationConfig, updateIntegration } from '../lib/integrations.ts';

const SECRET_FIELDS = new Set(['bearer_token','access_token','api_token','client_secret','refresh_token','webhook_secret','webhook_signing_secret']);
type EncryptedSecret = { type: string; ciphertext: string; keyVersion: number };
async function encryptSecrets(value: unknown, strict: boolean, context: Omit<IntegrationSecretContext, 'secretType'>): Promise<EncryptedSecret[]> {
  if (value === undefined) return [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('INVALID_SECRETS', 'Secrets must be a JSON object.');
  const encrypted: EncryptedSecret[] = [];
  for (const [type, secret] of Object.entries(value as Record<string, unknown>)) {
    if (!SECRET_FIELDS.has(type) || typeof secret !== 'string' || !secret || secret.length > 16384) {
      if (strict) throw badRequest('INVALID_SECRET', 'An integration secret is invalid.');
      continue;
    }
    const result = await encryptIntegrationSecret(secret, { ...context, secretType: type });
    encrypted.push({ type, ciphertext: result.ciphertext, keyVersion: result.keyVersion });
  }
  return encrypted;
}
async function identity(req: Request) {
  const auth = await requireSourcesAuth(req);
  if (auth.source !== 'supabase_token') throw unauthorized('A Supabase user session is required for integration management.');
  return auth;
}
async function readBody(req: Request): Promise<Record<string, unknown>> {
  let value: unknown;
  try { value = await req.json(); } catch { throw badRequest('INVALID_JSON', 'Request body must be valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('INVALID_BODY', 'Request body must be a JSON object.');
  return value as Record<string, unknown>;
}
function safeIntegration<T extends { organization_id: string }>(row: T): Omit<T, 'organization_id'> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== 'organization_id'),
  ) as Omit<T, 'organization_id'>;
}
export default createHandler({
  name: 'integrations.manage', methods: ['GET','POST','PATCH','DELETE'], auth: 'none',
  async handle({ req, url, log }) {
    const auth = await identity(req);
    const id = url.searchParams.get('id');
    if (req.method === 'GET') {
      if (url.searchParams.get('syncRuns') === 'true') {
        if (!id || !isIntegrationId(id)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integration id is required for synchronization history.');
        const integration = await getIntegration(auth.orgId, id);
        if (!integration) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
        const limit = intParam(Object.fromEntries(url.searchParams.entries()), 'limit', 20, 1, 100);
        const offset = intParam(Object.fromEntries(url.searchParams.entries()), 'offset', 0, 0, 1000000);
        const history = await listIntegrationSyncRuns(auth.orgId, id, limit, offset);
        return { body: { syncRuns: history.runs, pagination: { limit, offset, hasMore: history.hasMore } } };
      }
      if (id) {
        if (!isIntegrationId(id)) throw badRequest('INVALID_INTEGRATION_ID', 'Integration id is invalid.');
        const row = await getIntegration(auth.orgId, id);
        if (!row) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
        return { body: { integration: safeIntegration(row) } };
      }
      const rows = await listIntegrations(auth.orgId, log);
      return { body: { integrations: rows.map((row) => safeIntegration(row)) } };
    }
    if (auth.role !== 'admin' && auth.role !== 'editor') {
      throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can manage integrations.', { retryable: false });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!isIntegrationProvider(body.provider)) throw badRequest('INVALID_PROVIDER', 'Unsupported integration provider.');
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 1 || body.displayName.trim().length > 100) throw badRequest('INVALID_DISPLAY_NAME', 'Display name must contain 1 to 100 characters.');
      const integrationId = crypto.randomUUID();
      const secrets = await encryptSecrets(body.secrets, true, { organizationId: auth.orgId, integrationId });
      const row = await createIntegration({
        id: integrationId, organizationId: auth.orgId, provider: body.provider, displayName: body.displayName.trim(),
        externalAccountId: typeof body.externalAccountId === 'string' ? body.externalAccountId.trim().slice(0, 200) : null,
        config: sanitizeIntegrationConfig(body.config), secrets,
      });
      log.info('integrations.created', { integrationId: row.id, organizationId: auth.orgId, secretCount: secrets.length });
      return { status: 201, body: { integration: safeIntegration(row) } };
    }
    if (!id || !isIntegrationId(id)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integration id is required.');
    if (req.method === 'DELETE') {
      const removed = await disconnectIntegration(auth.orgId, id);
      if (!removed.disconnected) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
      return { body: { disconnected: true, sourceDisconnected: removed.sourceDisconnected, credentialsCleared: true, historyPreserved: true } };
    }
    const body = await readBody(req);
    const patch: { displayName?: string; config?: Record<string, unknown>; secrets?: EncryptedSecret[] } = {};
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 1 || body.displayName.trim().length > 100) throw badRequest('INVALID_DISPLAY_NAME', 'Display name must contain 1 to 100 characters.');
      patch.displayName = body.displayName.trim();
    }
    if (body.config !== undefined) patch.config = sanitizeIntegrationConfig(body.config);
    if (body.secrets !== undefined) patch.secrets = await encryptSecrets(body.secrets, true, { organizationId: auth.orgId, integrationId: id });
    const updated = await updateIntegration(auth.orgId, id, patch);
    if (!updated) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    return { body: { integration: safeIntegration(updated) } };
  },
});
