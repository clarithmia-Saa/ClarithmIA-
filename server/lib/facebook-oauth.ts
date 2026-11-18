import { optionalEnv, intEnv } from './env.ts';
import { AppError, configError, upstreamBadResponse } from './errors.ts';
import { encryptIntegrationSecret } from './integration-crypto.ts';
import { createIntegration, updateIntegration, type IntegrationRecord } from './integrations.ts';

const GRAPH_VERSION = 'v27.0';
const encoder = new TextEncoder();
type OAuthState = {
  state_hash: string;
  user_id: string;
  organization_id: string;
  app_origin: string;
  redirect_uri: string;
  expires_at: string;
};
type FacebookPage = { id: string; name: string; access_token: string; tasks?: string[] };
type GraphEnvelope<T> = { data?: T; paging?: { next?: string }; error?: { message?: string; code?: number; type?: string } };

function databaseConfig() {
  const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url) throw configError('SUPABASE_URL');
  if (!key) throw configError('SUPABASE_SERVICE_ROLE_KEY');
  return { url, key };
}
async function dbRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, key } = databaseConfig();
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      accept: 'application/json',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(intEnv('FACEBOOK_OAUTH_TIMEOUT_MS', 8000, 1000, 20000)),
  });
  if (!response.ok) throw new AppError(503, 'FACEBOOK_OAUTH_STORAGE_FAILED', 'Facebook authorization could not be stored securely.', { retryable: true, details: { upstreamStatus: response.status } });
  if (response.status === 204) return [] as T;
  const text = await response.text();
  try { return (text ? JSON.parse(text) : []) as T; }
  catch { throw upstreamBadResponse('Supabase'); }
}
function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function createFacebookOAuthState(input: {
  userId: string; organizationId: string; appOrigin: string; redirectUri: string;
}): Promise<string> {
  const state = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  await dbRequest('facebook_oauth_states', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify({
      state_hash: await hash(state),
      user_id: input.userId,
      organization_id: input.organizationId,
      app_origin: input.appOrigin,
      redirect_uri: input.redirectUri,
      expires_at: expiresAt,
    }),
  });
  return state;
}
export async function getFacebookOAuthOrigin(state: string): Promise<string | null> {
  if (!state || state.length > 256) return null;
  const rows = await dbRequest<Array<{ app_origin: string }>>('facebook_oauth_states?state_hash=eq.' + encodeURIComponent(await hash(state)) + '&select=app_origin&limit=1');
  const origin = rows[0]?.app_origin;
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && (parsed.protocol === 'https:' || parsed.hostname === 'localhost') ? origin : null;
  } catch { return null; }
}
async function consumeState(state: string): Promise<OAuthState> {
  const now = new Date().toISOString();
  const rows = await dbRequest<OAuthState[]>('facebook_oauth_states?state_hash=eq.' + encodeURIComponent(await hash(state)) + '&consumed_at=is.null&expires_at=gt.' + encodeURIComponent(now) + '&select=state_hash,user_id,organization_id,app_origin,redirect_uri,expires_at', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({ consumed_at: now }),
  });
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new AppError(400, 'FACEBOOK_OAUTH_STATE_INVALID', 'Facebook authorization state is invalid, expired, or already used.', { retryable: false });
  }
  return rows[0]!;
}
async function graphRequest<T>(pathOrUrl: string, accessToken?: string): Promise<T> {
  const url = pathOrUrl.startsWith('https://') ? new URL(pathOrUrl) : new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${pathOrUrl}`);
  if (url.hostname !== 'graph.facebook.com' || !url.pathname.startsWith(`/${GRAPH_VERSION}/`)) {
    throw new AppError(400, 'FACEBOOK_GRAPH_URL_INVALID', 'Facebook returned an invalid pagination URL.', { retryable: false });
  }
  if (accessToken) url.searchParams.set('access_token', accessToken);
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(intEnv('FACEBOOK_GRAPH_TIMEOUT_MS', 10000, 1000, 20000)) });
  const body = await response.json().catch(() => null) as (T & { error?: { message?: string; code?: number } }) | null;
  if (!response.ok || !body || body.error) {
    const code = body?.error?.code;
    throw new AppError(response.status === 401 || code === 190 ? 401 : response.status === 403 ? 403 : 502, 'FACEBOOK_GRAPH_REQUEST_FAILED', 'Meta could not complete the Facebook authorization request. Check app permissions and access review.', { retryable: response.status >= 500, details: { upstreamStatus: response.status, ...(code ? { metaCode: code } : {}) } });
  }
  return body as T;
}
async function exchangeCode(input: { code: string; appId: string; appSecret: string; redirectUri: string }): Promise<string> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set('client_id', input.appId);
  url.searchParams.set('client_secret', input.appSecret);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('code', input.code);
  const short = await graphRequest<{ access_token?: string }>(url.toString());
  if (!short.access_token) throw upstreamBadResponse('Meta OAuth token exchange');
  const longUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  longUrl.searchParams.set('grant_type', 'fb_exchange_token');
  longUrl.searchParams.set('client_id', input.appId);
  longUrl.searchParams.set('client_secret', input.appSecret);
  longUrl.searchParams.set('fb_exchange_token', short.access_token);
  const long = await graphRequest<{ access_token?: string }>(longUrl.toString());
  if (!long.access_token) throw upstreamBadResponse('Meta long-lived token exchange');
  return long.access_token;
}
async function fetchPages(userToken: string): Promise<FacebookPage[]> {
  const fields = 'id,name,access_token,tasks';
  let next = `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?fields=${encodeURIComponent(fields)}&limit=100`;
  const pages: FacebookPage[] = [];
  for (let page = 0; next && page < 20; page += 1) {
    const result = await graphRequest<GraphEnvelope<FacebookPage[]>>(next, page === 0 ? userToken : undefined);
    for (const item of result.data ?? []) {
      if (typeof item.id === 'string' && typeof item.name === 'string' && typeof item.access_token === 'string') {
        pages.push({ id: item.id, name: item.name.slice(0, 200), access_token: item.access_token, tasks: Array.isArray(item.tasks) ? item.tasks.filter((task): task is string => typeof task === 'string').slice(0, 30) : [] });
      }
    }
    next = result.paging?.next ?? '';
  }
  if (next) throw new AppError(502, 'FACEBOOK_PAGE_LIST_LIMIT', 'Too many Facebook Pages were returned. Narrow the Page access and retry.', { retryable: false });
  return pages;
}
async function upsertSource(input: { organizationId: string; pageCount: number; integrationId: string }): Promise<void> {
  const { url, key } = databaseConfig();
  const response = await fetch(`${url}/rest/v1/sources?on_conflict=platform,organization_id`, {
    method: 'POST',
    headers: {
      apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify([{
      id: `${input.organizationId}-facebook`,
      organization_id: input.organizationId,
      platform: 'facebook',
      status: input.pageCount > 0 ? 'syncing' : 'disconnected',
      connected: input.pageCount > 0,
      display_name: 'Facebook Pages',
      feedbacks_count: 0,
      last_sync_at: null,
      config_metadata: { integrationId: input.integrationId, availablePages: input.pageCount, selectionRequired: true },
      updated_at: new Date().toISOString(),
    }]),
    signal: AbortSignal.timeout(intEnv('FACEBOOK_OAUTH_TIMEOUT_MS', 8000, 1000, 20000)),
  });
  if (!response.ok) throw new AppError(503, 'FACEBOOK_SOURCE_PERSIST_FAILED', 'Facebook authorization succeeded but the source could not be registered.', { retryable: true, details: { upstreamStatus: response.status } });
}

export async function completeFacebookOAuth(input: {
  state: string; code: string | null; providerError: string | null;
  appId: string; appSecret: string; redirectUri: string;
}): Promise<{ organizationId: string; integrationId: string; pageCount: number; appOrigin: string }> {
  const context = await consumeState(input.state);
  if (context.redirect_uri !== input.redirectUri) throw new AppError(400, 'FACEBOOK_REDIRECT_MISMATCH', 'Facebook authorization redirect URI did not match the request.', { retryable: false });
  if (input.providerError) throw new AppError(400, 'FACEBOOK_USER_CANCELLED', 'Facebook authorization was cancelled or denied.', { retryable: false });
  if (!input.code || input.code.length > 4096) throw new AppError(400, 'FACEBOOK_CODE_MISSING', 'Facebook did not return an authorization code.', { retryable: false });

  const userToken = await exchangeCode({ code: input.code, appId: input.appId, appSecret: input.appSecret, redirectUri: input.redirectUri });
  const me = await graphRequest<{ id?: string; name?: string }>('me?fields=id,name', userToken);
  if (!me.id) throw upstreamBadResponse('Meta user profile');
  const pages = await fetchPages(userToken);
  const { url, key } = databaseConfig();
  const existingUrl = new URL(`${url}/rest/v1/organization_integrations`);
  existingUrl.searchParams.set('organization_id', `eq.${context.organization_id}`);
  existingUrl.searchParams.set('provider', 'eq.facebook');
  existingUrl.searchParams.set('external_account_id', `eq.${me.id}`);
  existingUrl.searchParams.set('select', 'id');
  existingUrl.searchParams.set('limit', '1');
  const existingResponse = await fetch(existingUrl, { headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!existingResponse.ok) throw new AppError(503, 'FACEBOOK_INTEGRATION_LOOKUP_FAILED', 'Existing Facebook connection could not be checked.', { retryable: true });
  const existing = await existingResponse.json() as Array<{ id: string }>;
  const integrationId = existing[0]?.id ?? crypto.randomUUID();
  const secrets = [];
  const userSecret = await encryptIntegrationSecret(userToken, { organizationId: context.organization_id, integrationId, secretType: 'access_token' });
  secrets.push({ type: 'access_token', ...userSecret });
  for (const page of pages) {
    const secretType = `page_token_${page.id}`;
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(secretType)) continue;
    const encrypted = await encryptIntegrationSecret(page.access_token, { organizationId: context.organization_id, integrationId, secretType });
    secrets.push({ type: secretType, ...encrypted });
  }
  const config = {
    facebookUserId: me.id,
    facebookUserName: (me.name ?? '').slice(0, 200),
    pages: pages.map(({ id, name, tasks }) => ({ id, name, tasks })),
    selectionRequired: true,
    authorizedAt: new Date().toISOString(),
  };
  let integration: IntegrationRecord | null;
  if (existing[0]?.id) {
    integration = await updateIntegration(context.organization_id, integrationId, { displayName: 'Facebook Pages', config, secrets });
  } else {
    integration = await createIntegration({
      id: integrationId,
      organizationId: context.organization_id,
      provider: 'facebook',
      displayName: 'Facebook Pages',
      externalAccountId: me.id,
      config,
      secrets,
    });
  }
  if (!integration) throw new AppError(503, 'FACEBOOK_INTEGRATION_SAVE_FAILED', 'Facebook authorization could not be saved.', { retryable: true });
  const { url: dbUrl, key: serviceKey } = databaseConfig();
  const statusResponse = await fetch(`${dbUrl}/rest/v1/organization_integrations?id=eq.${encodeURIComponent(integrationId)}&organization_id=eq.${encodeURIComponent(context.organization_id)}`, {
    method: 'PATCH', headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'connected', updated_at: new Date().toISOString() }),
    signal: AbortSignal.timeout(8000),
  });
  if (!statusResponse.ok) throw new AppError(503, 'FACEBOOK_INTEGRATION_ACTIVATION_FAILED', 'Facebook credentials were saved but the connection could not be activated.', { retryable: true });
  await upsertSource({ organizationId: context.organization_id, pageCount: pages.length, integrationId });
  return { organizationId: context.organization_id, integrationId, pageCount: pages.length, appOrigin: context.app_origin };
}
