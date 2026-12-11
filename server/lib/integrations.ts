import { AppError, configError } from './errors.ts';
import { intEnv, optionalEnv } from './env.ts';
import type { Logger } from './logger.ts';
import { decryptIntegrationSecret, rotateIntegrationSecret, type IntegrationSecretContext } from './integration-crypto.ts';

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
  const controller = new AbortController();
  const timeoutMs = intEnv('INTEGRATION_STORE_TIMEOUT_MS', 6000, 500, 25000);
  const maxBytes = intEnv('INTEGRATION_STORE_MAX_RESPONSE_BYTES', 1_048_576, 1024, 5_000_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(url + '/rest/v1/' + path, { ...init, signal: controller.signal, headers: {
        apikey: key, authorization: 'Bearer ' + key, accept: 'application/json', ...(init.headers ?? {}),
      } });
    } catch {
      if (controller.signal.aborted) {
        throw new AppError(504, 'INTEGRATION_STORE_TIMEOUT', 'Integration storage timed out.', { retryable: true });
      }
      throw new AppError(503, 'INTEGRATION_STORE_UNAVAILABLE', 'Integration storage is unavailable.', { retryable: true });
    }
    if (!response.ok) throw new AppError(503, 'INTEGRATION_STORE_FAILED', 'Integration storage could not complete the operation.', { retryable: true, details: { upstreamStatus: response.status } });
    if (response.status === 204) return [] as T;

    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel();
      throw new AppError(502, 'INTEGRATION_STORE_RESPONSE_TOO_LARGE', 'Integration storage response exceeded the allowed size.', { retryable: false });
    }
    if (!response.body) return [] as T;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new AppError(502, 'INTEGRATION_STORE_RESPONSE_TOO_LARGE', 'Integration storage response exceeded the allowed size.', { retryable: false });
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try {
      const text = new TextDecoder().decode(bytes);
      return (text.trim() ? JSON.parse(text) : []) as T;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, 'INTEGRATION_STORE_INVALID_RESPONSE', 'Integration storage returned an invalid response.', { retryable: true });
    }
  } catch (err) {
    if (controller.signal.aborted) {
      throw new AppError(504, 'INTEGRATION_STORE_TIMEOUT', 'Integration storage timed out.', { retryable: true });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function manageIntegration<T>(payload: Record<string, unknown>): Promise<T> {
  return request<T>('rpc/manage_organization_integration', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
}
function rpcSecrets(secrets: Array<{ type: string; ciphertext: string; keyVersion: number }>) {
  return secrets.map((secret) => ({
    secret_type: secret.type, encrypted_value: secret.ciphertext, key_version: secret.keyVersion,
  }));
}
export function isIntegrationProvider(value: unknown): value is IntegrationProvider {
  return typeof value === 'string' && PROVIDERS.has(value as IntegrationProvider);
}
export function isIntegrationId(value: unknown): value is string { return typeof value === 'string' && UUID.test(value); }
export function sanitizeIntegrationConfig(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'ai_reply_enabled' && typeof item === 'boolean') {
      result.ai_reply_enabled = item;
      continue;
    }
    // OAuth metadata and X cursors are non-secret operational state stored beside
    // encrypted credentials. Preserve only explicit allow-listed fields.
    if (key === 'oauth' && item && typeof item === 'object' && !Array.isArray(item)) {
      const oauth = item as Record<string, unknown>;
      const safe: Record<string, unknown> = {};
      for (const field of ['token_type', 'expires_at', 'scope', 'refreshed_at']) {
        const fieldValue = oauth[field];
        if (typeof fieldValue === 'string' || fieldValue === null) safe[field] = fieldValue;
      }
      result.oauth = safe;
      continue;
    }
    if (key === 'youtube_sync_cursor' && item && typeof item === 'object' && !Array.isArray(item)) {
      const cursor = item as Record<string, unknown>;
      if (typeof cursor.pageToken === 'string' && /^[A-Za-z0-9_-]{1,500}$/.test(cursor.pageToken)) {
        result.youtube_sync_cursor = {
          pageToken: cursor.pageToken,
          ...(typeof cursor.updatedAt === 'string' && Number.isFinite(Date.parse(cursor.updatedAt))
            ? { updatedAt: cursor.updatedAt }
            : {}),
        };
      }
      continue;
    }
    if (key === 'x_sync_cursor' && item && typeof item === 'object' && !Array.isArray(item)) {
      const cursors = item as Record<string, unknown>;
      const safeCursors: Record<string, unknown> = {};
      for (const endpoint of ['mentions', 'posts']) {
        const cursor = cursors[endpoint];
        if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) continue;
        const fields = cursor as Record<string, unknown>;
        safeCursors[endpoint] = {
          sinceId: typeof fields.sinceId === 'string' && /^\d{1,25}$/.test(fields.sinceId) ? fields.sinceId : null,
          paginationToken: typeof fields.paginationToken === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(fields.paginationToken) ? fields.paginationToken : null,
          startTime: typeof fields.startTime === 'string' && Number.isFinite(Date.parse(fields.startTime)) ? fields.startTime : null,
        };
      }
      result.x_sync_cursor = safeCursors;
      continue;
    }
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
export async function getIntegrationById(integrationId: string): Promise<IntegrationRecord | null> {
  const query = new URLSearchParams({ select: columns, id: 'eq.' + integrationId, limit: '1' });
  const rows = await request<IntegrationRecord[]>('organization_integrations?' + query);
  return rows[0] ?? null;
}

export async function createIntegration(input: {
  id: string; organizationId: string; provider: IntegrationProvider; displayName: string;
  externalAccountId?: string | null; config: Record<string, unknown>;
  secrets?: Array<{ type: string; ciphertext: string; keyVersion: number }>;
}): Promise<IntegrationRecord> {
  const row = await manageIntegration<IntegrationRecord>({
    p_operation: 'create', p_organization_id: input.organizationId, p_integration_id: input.id, p_provider: input.provider,
    p_display_name: input.displayName, p_external_account_id: input.externalAccountId ?? null,
    p_config: input.config, p_secrets: rpcSecrets(input.secrets ?? []),
  });
  if (!row?.id || row.id !== input.id || row.organization_id !== input.organizationId) {
    throw new AppError(502, 'INTEGRATION_CREATE_FAILED', 'Integration could not be created.', { retryable: true });
  }
  return row;
}
export async function saveIntegrationSecrets(integrationId: string, organizationId: string, secrets: Array<{ type: string; ciphertext: string; keyVersion: number }>): Promise<void> {
  if (secrets.length === 0) return;
  await manageIntegration({
    p_operation: 'replace_secrets', p_organization_id: organizationId,
    p_integration_id: integrationId, p_secrets: rpcSecrets(secrets),
  });
}
export async function updateIntegration(organizationId: string, id: string, patch: {
  displayName?: string; externalAccountId?: string | null; config?: Record<string, unknown>;
  secrets?: Array<{ type: string; ciphertext: string; keyVersion: number }>;
}): Promise<IntegrationRecord | null> {
  return manageIntegration<IntegrationRecord>({
    p_operation: 'update', p_organization_id: organizationId, p_integration_id: id,
    p_display_name: patch.displayName ?? null, p_external_account_id: patch.externalAccountId === undefined ? undefined : patch.externalAccountId, p_config: patch.config ?? null,
    p_secrets: rpcSecrets(patch.secrets ?? []),
  });
}
export async function setIntegrationStatus(
  organizationId: string,
  id: string,
  status: IntegrationRecord['status'],
): Promise<void> {
  const query = new URLSearchParams({
    id: 'eq.' + id,
    organization_id: 'eq.' + organizationId,
  });
  const rows = await request<Array<{ id: string }>>('organization_integrations?' + query, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== id) {
    throw new AppError(502, 'INTEGRATION_STATUS_UPDATE_FAILED', 'Integration status could not be updated.', { retryable: true });
  }
}

export async function disconnectIntegration(organizationId: string, id: string): Promise<{ disconnected: boolean; sourceDisconnected: boolean }> {
  const result = await manageIntegration<{ id?: string; organization_id?: string; source_disconnected?: boolean }>({
    p_operation: 'disconnect', p_organization_id: organizationId, p_integration_id: id, p_secrets: [],
  });
  return {
    disconnected: result?.id === id && result?.organization_id === organizationId,
    sourceDisconnected: result?.source_disconnected === true,
  };
}

export interface IntegrationSyncRunRecord {
  id: string;
  status: 'running' | 'success' | 'partial' | 'failed';
  started_at: string;
  finished_at: string | null;
  records_fetched: number;
  records_persisted: number;
  error_code: string | null;
  error_message: string | null;
}
export async function listIntegrationSyncRuns(
  organizationId: string,
  integrationId: string,
  limit: number,
  offset: number,
): Promise<{ runs: IntegrationSyncRunRecord[]; hasMore: boolean }> {
  const query = new URLSearchParams({
    select: 'id,status,started_at,finished_at,records_fetched,records_persisted,error_code,error_message',
    organization_id: 'eq.' + organizationId,
    integration_id: 'eq.' + integrationId,
    order: 'started_at.desc,id.desc',
    limit: String(limit + 1),
    offset: String(offset),
  });
  const rows = await request<IntegrationSyncRunRecord[]>('integration_sync_runs?' + query);
  if (!Array.isArray(rows)) {
    throw new AppError(502, 'SYNC_RUN_LIST_FAILED', 'Synchronization history could not be loaded.', { retryable: true });
  }
  return { runs: rows.slice(0, limit), hasMore: rows.length > limit };
}

export interface IntegrationSyncRunInput {
  organizationId: string;
  integrationId: string;
  runId: string;
  startedAt: string;
}
export interface IntegrationSyncRunResult {
  status: 'success' | 'partial' | 'failed';
  finishedAt: string;
  recordsFetched: number;
  recordsPersisted: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
}

/** Create a tenant-scoped durable record before contacting the external provider. */
export async function createIntegrationSyncRun(input: IntegrationSyncRunInput): Promise<void> {
  const rows = await request<Array<{ id: string }>>('integration_sync_runs?select=id', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({
      id: input.runId,
      integration_id: input.integrationId,
      organization_id: input.organizationId,
      status: 'running',
      started_at: input.startedAt,
      records_fetched: 0,
      records_persisted: 0,
      metadata: {},
    }),
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== input.runId) {
    throw new AppError(502, 'SYNC_RUN_CREATE_FAILED', 'The synchronization run could not be recorded.', { retryable: true });
  }
}

/** Finish a run and update only the integration owned by the same organization. */
export async function finishIntegrationSyncRun(
  input: IntegrationSyncRunInput,
  result: IntegrationSyncRunResult,
): Promise<void> {
  const metadata = result.metadata ?? {};
  const runQuery = new URLSearchParams({
    id: 'eq.' + input.runId,
    integration_id: 'eq.' + input.integrationId,
    organization_id: 'eq.' + input.organizationId,
  });
  const rows = await request<Array<{ id: string }>>('integration_sync_runs?' + runQuery, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({
      status: result.status,
      finished_at: result.finishedAt,
      records_fetched: Math.max(0, Math.trunc(result.recordsFetched)),
      records_persisted: Math.max(0, Math.trunc(result.recordsPersisted)),
      error_code: result.errorCode ?? null,
      error_message: result.errorMessage?.slice(0, 500) ?? null,
      metadata,
    }),
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== input.runId) {
    throw new AppError(502, 'SYNC_RUN_UPDATE_FAILED', 'The synchronization run could not be finalized.', { retryable: true });
  }

  const integrationQuery = new URLSearchParams({
    id: 'eq.' + input.integrationId,
    organization_id: 'eq.' + input.organizationId,
  });
  const updated = await request<Array<{ id: string }>>('organization_integrations?' + integrationQuery, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({
      status: result.status === 'failed' ? 'error' : 'connected',
      ...(result.status === 'failed' ? {} : { last_sync_at: result.finishedAt }),
      updated_at: result.finishedAt,
    }),
  });
  if (!Array.isArray(updated) || updated.length !== 1 || updated[0]?.id !== input.integrationId) {
    throw new AppError(502, 'INTEGRATION_STATUS_UPDATE_FAILED', 'The integration status could not be updated.', { retryable: true });
  }
}

export async function getIntegrationSecret(organizationId: string, integrationId: string, secretType: string): Promise<string | null> {
  const query = new URLSearchParams({ select: 'encrypted_value,key_version', organization_id: 'eq.' + organizationId, integration_id: 'eq.' + integrationId, secret_type: 'eq.' + secretType, limit: '1' });
  const rows = await request<Array<{ encrypted_value: string; key_version: number }>>('integration_secrets?' + query);
  const row = rows[0]; if (!row) return null;
  return decryptIntegrationSecret(row.encrypted_value, Number(row.key_version), { organizationId, integrationId, secretType });
}
export async function rotateOrganizationIntegrationSecrets(organizationId: string): Promise<{ rotated: number; unchanged: number }> {
  const grouped = new Map<string, Array<{ type: string; ciphertext: string; keyVersion: number }>>();
  let rotated = 0; let unchanged = 0; let offset = 0;
  while (true) {
    const query = new URLSearchParams({ select: 'integration_id,organization_id,secret_type,encrypted_value,key_version', organization_id: 'eq.' + organizationId, order: 'integration_id.asc,secret_type.asc', limit: '1000' });
    const rows = await request<Array<{ integration_id: string; organization_id: string; secret_type: string; encrypted_value: string; key_version: number }>>('integration_secrets?' + query, { headers: { range: `${offset}-${offset + 999}` } });
    if (!Array.isArray(rows)) {
      throw new AppError(502, 'INTEGRATION_STORE_INVALID_RESPONSE', 'Integration storage returned an invalid response.', { retryable: true });
    }
    for (const row of rows) {
      const context: IntegrationSecretContext = { organizationId: row.organization_id, integrationId: row.integration_id, secretType: row.secret_type };
      const result = await rotateIntegrationSecret(row.encrypted_value, Number(row.key_version), context);
      if (result.ciphertext === row.encrypted_value && result.keyVersion === Number(row.key_version)) {
        unchanged++;
        continue;
      }
      rotated++;
      const secrets = grouped.get(row.integration_id) ?? [];
      secrets.push({ type: row.secret_type, ciphertext: result.ciphertext, keyVersion: result.keyVersion });
      grouped.set(row.integration_id, secrets);
    }
    // Persist each page before fetching the next one: memory stays bounded and a
    // failed later page can be safely retried because the RPC upserts by secret key.
    for (const [integrationId, secrets] of grouped) {
      await saveIntegrationSecrets(integrationId, organizationId, secrets);
    }
    grouped.clear();
    if (rows.length < 1000) break;
    offset += rows.length;
  }
  return { rotated, unchanged };
}
