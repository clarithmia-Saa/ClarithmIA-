import { badRequest } from './errors.ts';

const encoder = new TextEncoder();
const RESERVED_AUTH_PARAMS = new Set([
  'client_id', 'redirect_uri', 'response_type', 'scope', 'state',
  'code_challenge', 'code_challenge_method',
]);

export interface OAuthProviderAuthorizationConfig {
  authorizationUrl: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  /** Provider-specific non-security parameters, e.g. access_type=offline. */
  extraParams?: Record<string, string>;
  /** Caller-provided state that must be persisted before redirect. */
  state?: string;
}

export interface OAuthAuthorizationRequest {
  authorizationUrl: string;
  state: string;
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

/** Base64url without padding, suitable for OAuth state and PKCE values. */
function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replaceAll('+', '-').replaceAll('/', '_');
}

function randomBase64Url(byteLength: number): string {
  if (!Number.isSafeInteger(byteLength) || byteLength < 32 || byteLength > 64) {
    throw new Error('OAuth random material must be between 32 and 64 bytes.');
  }
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

function validateHttpsUrl(value: string, field: string): URL {
  let url: URL;
  try { url = new URL(value); }
  catch { throw badRequest('OAUTH_CONFIG_INVALID', `${field} must be a valid URL.`); }
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHost)) {
    throw badRequest('OAUTH_CONFIG_INVALID', `${field} must use HTTPS.`);
  }
  if (url.username || url.password || url.hash) {
    throw badRequest('OAUTH_CONFIG_INVALID', `${field} cannot contain credentials or a fragment.`);
  }
  return url;
}

/** Creates a fresh PKCE S256 verifier/challenge pair using cryptographic randomness. */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomBase64Url(32);
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/**
 * Builds a provider authorization URL with fresh state and PKCE.
 *
 * SECURITY CONTRACT: the caller MUST persist a hash of state, the verifier,
 * provider, tenant/user identity, redirect URI and a short expiry in a
 * server-side, tenant-bound, single-use store BEFORE redirecting the browser.
 * This helper intentionally does not persist or validate callbacks itself.
 */
export async function createOAuthAuthorizationRequest(
  config: OAuthProviderAuthorizationConfig,
): Promise<OAuthAuthorizationRequest> {
  if (!config.clientId?.trim() || config.clientId.length > 512) {
    throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth client ID is missing or invalid.');
  }
  const authorizationUrl = validateHttpsUrl(config.authorizationUrl, 'authorizationUrl');
  const redirectUri = validateHttpsUrl(config.redirectUri, 'redirectUri');
  if (!Array.isArray(config.scopes) || config.scopes.length === 0 ||
      config.scopes.length > 100 ||
      config.scopes.some((scope) => typeof scope !== 'string' || !scope.trim() || scope.length > 200)) {
    throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth scopes are missing or invalid.');
  }

  const extraParams = config.extraParams ?? {};
  for (const [key, value] of Object.entries(extraParams)) {
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key) ||
        RESERVED_AUTH_PARAMS.has(key.toLowerCase()) ||
        typeof value !== 'string' || value.length > 1000) {
      throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth provider parameters contain an invalid or reserved field.');
    }
  }

  const state = config.state ?? randomBase64Url(32);
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) {
    throw badRequest('OAUTH_CONFIG_INVALID', 'OAuth state must be a 256-bit base64url value.');
  }
  const pkce = await createPkcePair();
  authorizationUrl.searchParams.set('client_id', config.clientId);
  authorizationUrl.searchParams.set('redirect_uri', redirectUri.toString());
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('scope', config.scopes.join(' '));
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('code_challenge', pkce.challenge);
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  for (const [key, value] of Object.entries(extraParams)) authorizationUrl.searchParams.set(key, value);

  return {
    authorizationUrl: authorizationUrl.toString(),
    state,
    codeVerifier: pkce.verifier,
    codeChallenge: pkce.challenge,
    codeChallengeMethod: 'S256',
  };
}
