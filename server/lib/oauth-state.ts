import { AppError, badRequest } from './errors.ts';
import { optionalEnv } from './env.ts';

const encoder = new TextEncoder();
const PROVIDERS = new Set(['x','zendesk','instagram','facebook','tiktok','youtube','linkedin','appstore','playstore']);
const DEFAULT_TTL_SECONDS = 600;
const MAX_TTL_SECONDS = 900;

export interface OAuthStateCreateInput {
  organizationId: string;
  userId: string;
  provider: string;
  redirectUri: string;
  codeVerifier: string;
  integrationId?: string | null;
  /** Pre-generated 256-bit state from the authorization request. */
  state?: string;
  ttlSeconds?: number;
}
export interface OAuthStateRecord {
  stateHash: string;
  organizationId: string;
  userId: string;
  provider: string;
  redirectUri: string;
  codeVerifier: string;
  integrationId: string | null;
  expiresAt: string;
}
export interface OAuthStateStore {
  insert(record: OAuthStateRecord): Promise<void>;
  /** Must atomically delete and return at most one matching row. */
  consume(stateHash: string, provider: string): Promise<OAuthStateRecord | null>;
}
function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replaceAll('+', '-').replaceAll('/', '_');
}
export async function hashOAuthState(state: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(state)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function validateInput(input: OAuthStateCreateInput): number {
  if (!input.organizationId || !/^[0-9a-f-]{36}$/i.test(input.userId)) {
    throw badRequest('OAUTH_IDENTITY_INVALID', 'A valid organization and authenticated user are required.');
  }
  if (!PROVIDERS.has(input.provider)) throw badRequest('OAUTH_PROVIDER_INVALID', 'Unsupported OAuth provider.');
  let redirect: URL;
  try { redirect = new URL(input.redirectUri); } catch { throw badRequest('OAUTH_REDIRECT_INVALID', 'OAuth redirect URI must be a valid HTTPS URL.'); }
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.hash) throw badRequest('OAUTH_REDIRECT_INVALID', 'OAuth redirect URI must be a valid HTTPS URL without credentials or fragments.');
  if (input.state !== undefined && !/^[A-Za-z0-9_-]{43}$/.test(input.state)) throw badRequest('OAUTH_STATE_INVALID', 'OAuth state must be a 256-bit base64url value.');
  if (input.integrationId && !/^[0-9a-f-]{36}$/i.test(input.integrationId)) {
    throw badRequest('OAUTH_INTEGRATION_INVALID', 'Integration ID is invalid.');
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(input.codeVerifier)) {
    throw badRequest('OAUTH_PKCE_INVALID', 'A valid PKCE verifier is required.');
  }
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > MAX_TTL_SECONDS) {
    throw badRequest('OAUTH_TTL_INVALID', 'OAuth state expiry must be between 60 and 900 seconds.');
  }
  return ttl;
}

/** Stores only a SHA-256 hash of state, bound to the authenticated tenant/user. */
export async function createOAuthState(
  input: OAuthStateCreateInput,
  store: OAuthStateStore = createSupabaseOAuthStateStore(),
  now = Date.now(),
): Promise<{ state: string; expiresAt: string }> {
  const ttl = validateInput(input);
  const state = input.state ?? randomState();
  const expiresAt = new Date(now + ttl * 1000).toISOString();
  await store.insert({
    stateHash: await hashOAuthState(state),
    organizationId: input.organizationId,
    userId: input.userId,
    provider: input.provider,
    redirectUri: input.redirectUri,
    codeVerifier: input.codeVerifier,
    integrationId: input.integrationId ?? null,
    expiresAt,
  });
  return { state, expiresAt };
}

/**
 * Consumes a state exactly once. The store operation must be an atomic DELETE
 * ... RETURNING; expired records are deleted but never accepted.
 */
export async function consumeOAuthState(
  state: string,
  provider: string,
  store: OAuthStateStore = createSupabaseOAuthStateStore(),
  now = Date.now(),
): Promise<OAuthStateRecord> {
  if (typeof state !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(state) || !PROVIDERS.has(provider)) {
    throw badRequest('OAUTH_STATE_INVALID', 'OAuth state is invalid or expired.');
  }
  const record = await store.consume(await hashOAuthState(state), provider);
  if (!record || Date.parse(record.expiresAt) <= now) {
    throw new AppError(400, 'OAUTH_STATE_INVALID', 'OAuth state is invalid or expired.', { retryable: false });
  }
  return record;
}

function supabaseConfig() {
  const baseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!baseUrl || !serviceKey) {
    throw new AppError(503, 'OAUTH_STATE_STORE_UNAVAILABLE', 'OAuth state storage is not configured.', { retryable: false });
  }
  return { baseUrl, serviceKey };
}

/** Server-only Supabase service-role adapter. No browser access or public grants. */
export function createSupabaseOAuthStateStore(): OAuthStateStore {
  const { baseUrl, serviceKey } = supabaseConfig();
  async function request(path: string, init: RequestInit): Promise<Response> {
    const response = await fetch(`${baseUrl}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        accept: 'application/json',
        ...init.headers,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new AppError(503, 'OAUTH_STATE_STORE_FAILED', 'OAuth state could not be safely stored or consumed.', { retryable: true });
    }
    return response;
  }
  return {
    async insert(record) {
      const response = await request('oauth_authorization_states', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify({
          state_hash: record.stateHash,
          organization_id: record.organizationId,
          user_id: record.userId,
          provider: record.provider,
          redirect_uri: record.redirectUri,
          code_verifier: record.codeVerifier,
          integration_id: record.integrationId,
          expires_at: record.expiresAt,
        }),
      });
      await response.body?.cancel();
    },
    async consume(stateHash, provider) {
      const query = new URLSearchParams({
        state_hash: `eq.${stateHash}`,
        provider: `eq.${provider}`,
        select: 'state_hash,organization_id,user_id,provider,redirect_uri,code_verifier,integration_id,expires_at',
      });
      const response = await request(`oauth_authorization_states?${query}`, {
        method: 'DELETE',
        headers: { prefer: 'return=representation' },
      });
      const rows = await response.json() as Array<Record<string, unknown>>;
      if (!Array.isArray(rows) || rows.length > 1) {
        throw new AppError(503, 'OAUTH_STATE_STORE_INVALID_RESPONSE', 'OAuth state storage returned an invalid response.', { retryable: true });
      }
      const row = rows[0];
      if (!row) return null;
      return {
        stateHash: String(row.state_hash),
        organizationId: String(row.organization_id),
        userId: String(row.user_id),
        provider: String(row.provider),
        redirectUri: String(row.redirect_uri),
        codeVerifier: String(row.code_verifier),
        integrationId: typeof row.integration_id === 'string' ? row.integration_id : null,
        expiresAt: String(row.expires_at),
      };
    },
  };
}
