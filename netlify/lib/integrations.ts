import { AppError, configError } from './errors.ts';
import { optionalEnv } from './env.ts';
import type { Logger } from './logger.ts';

export type IntegrationProvider = 'x' | 'zendesk' | 'webhook' | 'instagram' | 'facebook' | 'tiktok' | 'youtube' | 'linkedin' | 'appstore' | 'playstore';
export interface IntegrationRecord {
  id: string; organization_id: string; provider: IntegrationProvider; display_name: string;
  status: 'connected' | 'disconnected' | 'error' | 'pending'; external_account_id: string | null;
  config: Record<string, unknown>; last_sync_at: string | null; created_at: string; updated_at: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDERS = new Set<IntegrationProvider>(['x','zendesk','webhook','instagram','facebook','tiktok','youtube','linkedin','appstore','playstore']);
function config(): { url: string; key: string } {
  const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url) throw configError('SUPABASE_URL');
  if (!key) throw configError('SUPABASE_SERVICE_ROLE_KEY');
  return { url, key };
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, key } = config();
  let response: Response;
  try {
    response = await fetch(url + '/rest/v1/' + path, { ...init, headers: {
      apikey: key, authorization: 'Bearer ' + key, accept: 'application/json', ...(init.headers ?? {}),
    } });
  } catch {
    throw new AppError(503, 'INTEGRATION_STORE_UNAVAILABLE', 'Integration storage is unavailable.', { retryable: true });
  }
  if (!response.ok) throw new AppError(503, 'INTEGRATION_STORE_FAILED', 'Integration storage could not complete the operation.', { retryable: true, details: { upstreamStatus: response.status } });
  if (response.status === 204) return [] as T;
  try { return await response.json() as T; }
  catch { throw new AppError(502, 'INTEGRATION_STORE_INVALID_RESPONSE', 'Integration storage returned an invalid response.', { retryable: true }); }
}
async function manageIntegration<T>(payload: Record<string, unknown>): Promise<T> {
  const result = await request<T>('rpc/manage_organization_integration', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return result;
}
export function isIntegrationProvider(value: unknown): value is IntegrationProvider {
  return typeof value === 'string' && PROVIDERS.has(value as IntegrationProvider);
}
export function isIntegrationId(value: unknown): value is string { return typeof value === 'string' && UUID.test(value); }
export function sanitizeIntegrationConfig(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/(token|secret|password|authorization|api[-_]?key|credential|private|signature)/i.test(key)) continue;
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item === null) result[key] = item;
  }
  return result;
}
const columns = 'id,organization_id,provider,display_name,status,external_account_id,config,last_sync_at,created_at,updated_at';
export async function listIntegrations(organizationId: string, log: Logger): Promise<IntegrationRecord[]> {
  const query = new URLSearchParams({ select: columns, organization_id: 'eq.' + organizationId, order: 'created_at.desc' });
  const rows = await request<IntegrationRecord[]>('organization_integrations?' + query);
  log.info('integrations.listed', { organizationId, count: rows.length });
  return rows;
}
export async function getIntegration(organizationId: string, integrationId: string): Promise<IntegrationRecord | null> {
  const query = new URLSearchParams({ select: columns, organization_id: 'eq.' + organizationId, id: 'eq.' + integrationId, limit: '1' });
  const rows = await request<IntegrationRecord[]>('organization_integrations?' + query);
  return rows[0] ?? null;
}
export async function createIntegration(input: {
  organizationId: string; provider: IntegrationProvider; displayName: string;
  externalAccountId?: string | null; config: Record<string, unknown>;
  secrets?: Array<{ type: string; ciphertext: string; keyVersion: number }>;
}): Promise<IntegrationRecord> {
  const row = await manageIntegration<IntegrationRecord>({
    p_operation: 'create',
    p_organization_id: input.organizationId,
    p_provider: input.provider,
    p_display_name: input.displayName,
    p_external_account_id: input.externalAccountId ?? null,
    p_config: input.config,
    p_secrets: (input.secrets ?? []).map((secret) => ({
      secret_type: secret.type,
      encrypted_value: secret.ciphertext,
      key_version: secret.keyVersion,
    })),
  });
  if (!row?.id || row.organization_id !== input.organizationId) {
    throw new AppError(502, 'INTEGRATION_CREATE_FAILED', 'Integration could not be created.', { retryable: true });
  }
  return row;
}
export async function saveIntegrationSecrets(integrationId: string, organizationId: string, secrets: Array<{ type: string; ciphertext: string; keyVersion: number }>): Promise<void> {
  if (secrets.length === 0) return;
  await manageIntegration({
    p_operation: 'replace_secrets',
    p_organization_id: organizationId,
    p_integration_id: integrationId,
    p_secrets: secrets.map((secret) => ({
      secret_type: secret.type,
      encrypted_value: secret.ciphertext,
      key_version: secret.keyVersion,
    })),
  });
}
export async function updateIntegration(organizationId: string, id: string, patch: { displayName?: string; config?: Record<string, unknown> }): Promise<IntegrationRecord | null> {
  const query = new URLSearchParams({ organization_id: 'eq.' + organizationId, id: 'eq.' + id, select: columns });
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.displayName !== undefined) body.display_name = patch.displayName;
  if (patch.config !== undefined) body.config = patch.config;
  const rows = await request<IntegrationRecord[]>('organization_integrations?' + query, { method: 'PATCH', headers: { 'content-type': 'application/json', prefer: 'return=representation' }, body: JSON.stringify(body) });
  return rows[0] ?? null;
}
export async function deleteIntegration(organizationId: string, id: string): Promise<boolean> {
  const result = await manageIntegration<{ deleted?: boolean }>({
    p_operation: 'delete',
    p_organization_id: organizationId,
    p_integration_id: id,
    p_secrets: [],
  });
  return result?.deleted === true;
}
