import { requireSourcesAuth } from '../lib/auth.ts';
import { encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { createIntegration, deleteIntegration, getIntegration, isIntegrationId, isIntegrationProvider, listIntegrations, sanitizeIntegrationConfig, saveIntegrationSecrets, updateIntegration } from '../lib/integrations.ts';

export const config = { path: '/api/integrations' };
const SECRET_FIELDS = new Set(['access_token','api_token','client_secret','refresh_token','webhook_secret']);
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
function safeIntegration<T extends { organization_id: string }>(row: T) {
  const { organization_id: _organizationId, ...publicFields } = row;
  return publicFields;
}
export default createHandler({
  name: 'integrations.manage', methods: ['GET','POST','PATCH','DELETE'], auth: 'none',
  async handle({ req, url, log }) {
    const auth = await identity(req);
    const id = url.searchParams.get('id');
    if (req.method === 'GET') {
      if (id) {
        if (!isIntegrationId(id)) throw badRequest('INVALID_INTEGRATION_ID', 'Integration id is invalid.');
        const row = await getIntegration(auth.orgId, id);
        if (!row) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
        return { body: { integration: safeIntegration(row) } };
      }
      const rows = await listIntegrations(auth.orgId, log);
      return { body: { integrations: rows.map((row) => safeIntegration(row)) } };
    }
    if (auth.role === 'viewer') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Viewer role cannot manage integrations.', { retryable: false });
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!isIntegrationProvider(body.provider)) throw badRequest('INVALID_PROVIDER', 'Unsupported integration provider.');
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 1 || body.displayName.trim().length > 100) throw badRequest('INVALID_DISPLAY_NAME', 'Display name must contain 1 to 100 characters.');
      const config = sanitizeIntegrationConfig(body.config);
      const row = await createIntegration({ organizationId: auth.orgId, provider: body.provider, displayName: body.displayName.trim(), externalAccountId: typeof body.externalAccountId === 'string' ? body.externalAccountId.trim().slice(0, 200) : null, config });
      try {
        const rawSecrets = body.secrets && typeof body.secrets === 'object' && !Array.isArray(body.secrets) ? body.secrets as Record<string, unknown> : {};
        const encrypted = [];
        for (const [type, value] of Object.entries(rawSecrets)) {
          if (!SECRET_FIELDS.has(type) || typeof value !== 'string' || !value || value.length > 16384) continue;
          const result = await encryptIntegrationSecret(value);
          encrypted.push({ type, ciphertext: result.ciphertext, keyVersion: result.keyVersion });
        }
        await saveIntegrationSecrets(row.id, auth.orgId, encrypted);
        log.info('integrations.created', { integrationId: row.id, organizationId: auth.orgId, secretCount: encrypted.length });
      } catch (error) {
        try { await deleteIntegration(auth.orgId, row.id); } catch { /* retain original failure; cleanup is best effort */ }
        throw error;
      }
      return { status: 201, body: { integration: safeIntegration(row) } };
    }
    if (!id || !isIntegrationId(id)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integration id is required.');
    const existing = await getIntegration(auth.orgId, id);
    if (!existing) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    if (req.method === 'DELETE') {
      const removed = await deleteIntegration(auth.orgId, id);
      return { body: { disconnected: removed } };
    }
    const body = await readBody(req);
    const patch: { displayName?: string; config?: Record<string, unknown> } = {};
    if (body.displayName !== undefined) {
      if (typeof body.displayName !== 'string' || body.displayName.trim().length < 1 || body.displayName.trim().length > 100) throw badRequest('INVALID_DISPLAY_NAME', 'Display name must contain 1 to 100 characters.');
      patch.displayName = body.displayName.trim();
    }
    if (body.config !== undefined) patch.config = sanitizeIntegrationConfig(body.config);
    if (body.secrets !== undefined) {
      if (!body.secrets || typeof body.secrets !== 'object' || Array.isArray(body.secrets)) throw badRequest('INVALID_SECRETS', 'Secrets must be a JSON object.');
      const encrypted = [];
      for (const [type, value] of Object.entries(body.secrets as Record<string, unknown>)) {
        if (!SECRET_FIELDS.has(type) || typeof value !== 'string' || !value || value.length > 16384) throw badRequest('INVALID_SECRET', 'An integration secret is invalid.');
        const result = await encryptIntegrationSecret(value);
        encrypted.push({ type, ciphertext: result.ciphertext, keyVersion: result.keyVersion });
      }
      await saveIntegrationSecrets(id, auth.orgId, encrypted);
    }
    const updated = await updateIntegration(auth.orgId, id, patch);
    if (!updated) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    return { body: { integration: safeIntegration(updated) } };
  },
});
