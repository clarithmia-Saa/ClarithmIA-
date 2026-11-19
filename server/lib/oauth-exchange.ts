import { AppError, badRequest } from './errors.ts';

export interface OAuthTokenExchangeConfig {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic';
}
export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  expiresAt: string | null;
  scope: string | null;
}
function safeTokenEndpoint(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth token endpoint is invalid.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth token endpoint must use HTTPS without credentials or fragments.');
  }
  return url;
}
function encodeBasic(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Exchanges an authorization code using the PKCE verifier from the consumed state record. */
export async function exchangeOAuthAuthorizationCode(
  config: OAuthTokenExchangeConfig,
  input: { code: string; codeVerifier: string },
  fetcher: typeof fetch = fetch,
): Promise<OAuthTokenSet> {
  if (!input.code || input.code.length > 4096 || !/^[A-Za-z0-9_-]{43,128}$/.test(input.codeVerifier)) {
    throw badRequest('OAUTH_CALLBACK_INVALID', 'OAuth authorization response is invalid.');
  }
  if (!config.clientId?.trim() || !config.clientSecret?.trim() || config.clientSecret.length > 4096) {
    throw new AppError(503, 'OAUTH_PROVIDER_NOT_CONFIGURED', 'OAuth client credentials are not configured.', { retryable: false });
  }
  const endpoint = safeTokenEndpoint(config.tokenUrl);
  const redirect = safeTokenEndpoint(config.redirectUri);
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: redirect.toString(),
    code_verifier: input.codeVerifier,
  });
  const headers = new Headers({ 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' });
  if (config.tokenAuthMethod === 'client_secret_basic') {
    headers.set('authorization', 'Basic ' + encodeBasic(encodeURIComponent(config.clientId) + ':' + encodeURIComponent(config.clientSecret)));
  } else {
    body.set('client_id', config.clientId);
    body.set('client_secret', config.clientSecret);
  }
  let response: Response;
  try {
    response = await fetcher(endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new AppError(503, 'OAUTH_TOKEN_EXCHANGE_UNAVAILABLE', 'OAuth provider could not be reached.', { retryable: true });
  }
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
    throw new AppError(502, 'OAUTH_TOKEN_EXCHANGE_FAILED', 'OAuth provider rejected the authorization code.', { retryable: false });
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
