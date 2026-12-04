import { AppError, badRequest } from './errors.ts';
import type { OAuthTokenExchangeConfig, OAuthTokenSet } from './oauth-exchange.ts';

export interface OAuthRefreshConfig extends OAuthTokenExchangeConfig {
  refreshUrl: string;
}
export interface OAuthRevocationConfig {
  revokeUrl: string;
  clientId: string;
  clientSecret: string;
  tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic';
}
function secureEndpoint(value: string, label: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw badRequest('OAUTH_CONFIG_INVALID', `OAuth ${label} endpoint is invalid.`); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw badRequest('OAUTH_CONFIG_INVALID', `OAuth ${label} endpoint must use HTTPS without credentials or fragments.`);
  }
  return url;
}
function basic(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function tokenRequest(config: { clientId: string; clientSecret: string; tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic' }, body: URLSearchParams) {
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' });
  if (config.tokenAuthMethod === 'client_secret_basic') {
    headers.set('authorization', 'Basic ' + basic(encodeURIComponent(config.clientId) + ':' + encodeURIComponent(config.clientSecret)));
  } else {
    body.set('client_secret', config.clientSecret);
  }
  if (config.tokenAuthMethod !== 'client_secret_basic') body.set('client_id', config.clientId);
  return headers;
}
async function readTokenResponse(response: Response): Promise<OAuthTokenSet> {
  const raw = await response.text();
  if (raw.length > 65536) throw new AppError(502, 'OAUTH_TOKEN_RESPONSE_INVALID', 'OAuth provider returned an oversized token response.', { retryable: false });
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid object');
    payload = parsed as Record<string, unknown>;
  } catch {
    throw new AppError(502, 'OAUTH_TOKEN_RESPONSE_INVALID', 'OAuth provider returned an invalid token response.', { retryable: true });
  }
  if (!response.ok || typeof payload.access_token !== 'string' || !payload.access_token || payload.access_token.length > 16384) {
    const invalidGrant = payload.error === 'invalid_grant';
    throw new AppError(invalidGrant ? 409 : 502, invalidGrant ? 'OAUTH_REAUTH_REQUIRED' : 'OAUTH_TOKEN_REFRESH_FAILED',
      invalidGrant ? 'The provider refresh token is no longer valid; reconnect this account.' : 'OAuth provider could not refresh the connection.',
      { retryable: !invalidGrant });
  }
  const expiresIn = typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0
    ? Math.min(payload.expires_in, 31_536_000) : null;
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' && payload.refresh_token.length <= 16384 ? payload.refresh_token : null,
    tokenType: typeof payload.token_type === 'string' && payload.token_type.length <= 64 ? payload.token_type : 'Bearer',
    expiresAt: expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000).toISOString(),
    scope: typeof payload.scope === 'string' && payload.scope.length <= 4096 ? payload.scope : null,
  };
}

/** Uses the provider's refresh-token grant. A rotated refresh token is returned when supplied. */
export async function refreshOAuthAccessToken(
  config: OAuthRefreshConfig,
  refreshToken: string,
  fetcher: typeof fetch = fetch,
): Promise<OAuthTokenSet> {
  if (!refreshToken || refreshToken.length > 16384 || !config.clientId?.trim() || !config.clientSecret?.trim()) {
    throw badRequest('OAUTH_REFRESH_INVALID', 'OAuth refresh credentials are invalid.');
  }
  const endpoint = secureEndpoint(config.refreshUrl, 'refresh');
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
  const headers = tokenRequest(config, body);
  let response: Response;
  try {
    response = await fetcher(endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new AppError(503, 'OAUTH_REFRESH_UNAVAILABLE', 'OAuth provider could not be reached for token refresh.', { retryable: true });
  }
  return readTokenResponse(response);
}

/** RFC 7009-style revocation. Local credentials are deleted by the caller only after success. */
export async function revokeOAuthToken(
  config: OAuthRevocationConfig,
  token: string,
  tokenTypeHint: 'access_token' | 'refresh_token' = 'refresh_token',
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!token || token.length > 16384 || !config.clientId?.trim() || !config.clientSecret?.trim()) {
    throw badRequest('OAUTH_REVOKE_INVALID', 'OAuth revocation credentials are invalid.');
  }
  const endpoint = secureEndpoint(config.revokeUrl, 'revocation');
  const body = new URLSearchParams({ token, token_type_hint: tokenTypeHint });
  const headers = tokenRequest(config, body);
  try {
    const response = await fetcher(endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new AppError(502, 'OAUTH_REVOCATION_FAILED', 'The provider rejected token revocation.', { retryable: true });
    await response.body?.cancel();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, 'OAUTH_REVOCATION_UNAVAILABLE', 'OAuth provider could not be reached for revocation.', { retryable: true });
  }
}
