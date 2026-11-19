import { AppError } from './errors.ts';

export interface NormalizedOAuthProviderConfig {
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
  extraParams?: Record<string, string>;
  tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic';
  refreshUrl?: string;
  revokeUrl?: string;
  /** Legacy Facebook Login for Business config ID; unused by native Instagram Login. */
  configId?: string;
}

type JsonObject = Record<string, unknown>;

const YOUTUBE_COMMENT_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) {
    throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_INVALID', `OAuth configuration field "${field}" is missing or invalid.`, { retryable: false });
  }
  return value.trim();
}

function validateRedirect(value: unknown): string {
  const redirectUri = requiredString(value, 'redirectUri');
  let url: URL;
  try { url = new URL(redirectUri); } catch {
    throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth redirect URI must be a valid URL.', { retryable: false });
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth redirect URI must use HTTPS and contain no credentials or fragment.', { retryable: false });
  }
  return url.toString();
}

function parseScopes(value: unknown, fallback?: string[]): string[] {
  if (value === undefined && fallback) return fallback;
  if (!Array.isArray(value) || value.length === 0 || value.length > 100 ||
      value.some((scope) => typeof scope !== 'string' || !scope.trim() || scope.length > 200)) {
    throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth scopes are missing or invalid.', { retryable: false });
  }
  return value as string[];
}

function normalizeCanonical(value: unknown): NormalizedOAuthProviderConfig | null {
  if (!isObject(value)) return null;
  const authorizationUrl = value.authorizationUrl;
  const tokenUrl = value.tokenUrl;
  const clientId = value.clientId;
  const clientSecret = value.clientSecret;
  const redirectUri = value.redirectUri;
  if ([authorizationUrl, tokenUrl, clientId, clientSecret, redirectUri].some((field) => typeof field !== 'string')) return null;

  return {
    authorizationUrl: requiredString(authorizationUrl, 'authorizationUrl'),
    tokenUrl: requiredString(tokenUrl, 'tokenUrl'),
    clientId: requiredString(clientId, 'clientId'),
    clientSecret: requiredString(clientSecret, 'clientSecret'),
    redirectUri: validateRedirect(redirectUri),
    scopes: parseScopes(value.scopes, typeof value.configId === 'string'
      ? ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages']
      : new URL(requiredString(authorizationUrl, 'authorizationUrl')).hostname === 'www.instagram.com'
        ? ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages']
        : undefined),
    ...(typeof value.configId === 'string' && value.configId.trim() ? { configId: requiredString(value.configId, 'configId') } : {}),
    ...(isObject(value.extraParams) ? { extraParams: Object.fromEntries(
      Object.entries(value.extraParams).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    ) } : {}),
    tokenAuthMethod: value.tokenAuthMethod === 'client_secret_basic' ? 'client_secret_basic' : 'client_secret_post',
    ...(typeof value.refreshUrl === 'string' ? { refreshUrl: value.refreshUrl } : {}),
    ...(typeof value.revokeUrl === 'string' ? { revokeUrl: value.revokeUrl } : {}),
  };
}

function normalizeGoogleWebClient(value: unknown): NormalizedOAuthProviderConfig | null {
  if (!isObject(value)) return null;
  const clientId = value.client_id;
  const clientSecret = value.client_secret;
  const authorizationUrl = value.auth_uri;
  const tokenUrl = value.token_uri;
  const redirectUris = value.redirect_uris;
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string' ||
      typeof authorizationUrl !== 'string' || typeof tokenUrl !== 'string') return null;

  // Only interpret Google's native downloaded Web client format as YouTube OAuth.
  let authHost = '';
  let tokenHost = '';
  try {
    authHost = new URL(authorizationUrl).hostname;
    tokenHost = new URL(tokenUrl).hostname;
  } catch { return null; }
  if (authHost !== 'accounts.google.com' || tokenHost !== 'oauth2.googleapis.com') return null;

  const validRedirects = Array.isArray(redirectUris)
    ? redirectUris.filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
    : [];
  const matchingCallback = validRedirects.find((entry) => {
    try { return new URL(entry).pathname === '/api/integrations/oauth/callback/youtube'; }
    catch { return false; }
  });
  const redirectUri = matchingCallback ?? (validRedirects.length === 1 ? validRedirects[0] : undefined);
  if (typeof redirectUri !== 'string') {
    throw new AppError(503, 'OAUTH_GOOGLE_REDIRECT_URI_MISSING', 'The downloaded Google Web OAuth JSON must contain exactly one ClarithmIA YouTube callback URI, or a matching callback among multiple redirect_uris. Add https://<preview-host>/api/integrations/oauth/callback/youtube in Google Cloud Console and download the client JSON again.', { retryable: false });
  }

  return {
    authorizationUrl,
    tokenUrl,
    clientId,
    clientSecret,
    redirectUri: validateRedirect(redirectUri),
    scopes: [YOUTUBE_COMMENT_SCOPE],
    extraParams: {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    },
    tokenAuthMethod: 'client_secret_post',
    refreshUrl: tokenUrl,
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
  };
}


/** Adds X OAuth 2.0 Authorization Code + PKCE credentials. */
export function withXEnvironmentConfig(configs: Record<string, NormalizedOAuthProviderConfig>, input: { clientId?: string; clientSecret?: string; redirectUri?: string }): Record<string, NormalizedOAuthProviderConfig> {
  const supplied = [input.clientId, input.clientSecret, input.redirectUri].filter(Boolean).length;
  if (supplied === 0) return configs;
  if (!input.clientId || !input.clientSecret || !input.redirectUri) throw new AppError(503, 'OAUTH_X_CONFIG_INCOMPLETE', 'X OAuth requires X_OAUTH_CLIENT_ID, X_OAUTH_CLIENT_SECRET and X_OAUTH_REDIRECT_URI.', { retryable: false });
  if (input.clientId.length > 512 || input.clientSecret.length > 4096) throw new AppError(503, 'OAUTH_X_CONFIG_INVALID', 'X OAuth credentials are invalid.', { retryable: false });
  configs.x = { authorizationUrl: 'https://twitter.com/i/oauth2/authorize', tokenUrl: 'https://api.x.com/2/oauth2/token', clientId: requiredString(input.clientId, 'X_OAUTH_CLIENT_ID'), clientSecret: requiredString(input.clientSecret, 'X_OAUTH_CLIENT_SECRET'), redirectUri: validateRedirect(input.redirectUri), scopes: ['users.read', 'tweet.read', 'offline.access'], tokenAuthMethod: 'client_secret_basic', refreshUrl: 'https://api.x.com/2/oauth2/token', revokeUrl: 'https://api.x.com/2/oauth2/revoke' };
  return configs;
}
/** Adds native Instagram Login credentials without replacing other provider config. */
export function withMetaInstagramEnvironmentConfig(
  configs: Record<string, NormalizedOAuthProviderConfig>,
  input: { appId?: string; appSecret?: string; redirectUri?: string; configId?: string; businessConfigId?: string; instagramAppId?: string; instagramAppSecret?: string },
): Record<string, NormalizedOAuthProviderConfig> {
  if (!input.appId || !input.appSecret || !input.redirectUri) return configs;
  const redirectUri = validateRedirect(input.redirectUri);
  if (input.appId.length > 512 || input.appSecret.length > 4096) {
    throw new AppError(503, 'OAUTH_INSTAGRAM_CONFIG_INVALID', 'Instagram Login credentials are invalid.', { retryable: false });
  }
  const clientId = requiredString(input.appId, 'META_INSTAGRAM_APP_ID');
  const clientSecret = requiredString(input.appSecret, 'META_INSTAGRAM_APP_SECRET');
  if (Boolean(input.instagramAppId) !== Boolean(input.instagramAppSecret)) {
    throw new AppError(503, 'OAUTH_INSTAGRAM_LOGIN_CREDENTIALS_INCOMPLETE', 'Both Instagram Login App ID and App Secret must be configured together.', { retryable: false });
  }
  if (input.instagramAppId && input.instagramAppSecret) {
    configs.instagram = {
      authorizationUrl: 'https://www.instagram.com/oauth/authorize',
      tokenUrl: 'https://api.instagram.com/oauth/access_token',
      clientId: requiredString(input.instagramAppId, 'META_INSTAGRAM_LOGIN_APP_ID'),
      clientSecret: requiredString(input.instagramAppSecret, 'META_INSTAGRAM_LOGIN_APP_SECRET'),
      redirectUri,
      scopes: ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages'],
      extraParams: { response_type: 'code' },
    };
  } else if (input.configId?.trim()) {
    // This app is configured for Meta Login for Business / Instagram Unified Login.
    // Do not send its Meta App ID to instagram.com/oauth/authorize: that endpoint
    // requires the separate Instagram Login product credentials.
    configs.instagram = {
      authorizationUrl: 'https://www.facebook.com/dialog/oauth',
      tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
      clientId,
      clientSecret,
      redirectUri,
      scopes: ['instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'],
      configId: requiredString(input.businessConfigId ?? input.configId, input.businessConfigId ? 'META_BUSINESS_LOGIN_CONFIG_ID' : 'META_INSTAGRAM_CONFIG_ID'),
      extraParams: { override_default_response_type: 'true' },
    };
  } else {
    configs.instagram = {
      authorizationUrl: 'https://www.instagram.com/oauth/authorize',
      tokenUrl: 'https://api.instagram.com/oauth/access_token',
      clientId,
      clientSecret,
      redirectUri,
      scopes: ['instagram_business_basic', 'instagram_business_manage_comments', 'instagram_business_manage_messages'],
      extraParams: { response_type: 'code' },
    };
  }
  return configs;
}

/** Facebook Page OAuth uses the same Meta app credentials but a separate callback and Page permissions. */
export function withMetaFacebookEnvironmentConfig(
  configs: Record<string, NormalizedOAuthProviderConfig>,
  input: { appId?: string; appSecret?: string; redirectUri?: string; configId?: string },
): Record<string, NormalizedOAuthProviderConfig> {
  if (!input.appId || !input.appSecret || !input.redirectUri) return configs;
  if (input.appId.length > 512 || input.appSecret.length > 4096) {
    throw new AppError(503, 'OAUTH_FACEBOOK_CONFIG_INVALID', 'Meta Facebook OAuth credentials are invalid.', { retryable: false });
  }
  configs.facebook = {
    authorizationUrl: 'https://www.facebook.com/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
    clientId: requiredString(input.appId, 'META_FACEBOOK_APP_ID'),
    clientSecret: requiredString(input.appSecret, 'META_FACEBOOK_APP_SECRET'),
    redirectUri: validateRedirect(input.redirectUri),
    scopes: input.configId ? [] : ['pages_show_list', 'pages_read_engagement', 'pages_read_user_content'],
    ...(input.configId ? { configId: requiredString(input.configId, 'META_BUSINESS_LOGIN_CONFIG_ID') } : {}),
    extraParams: { display: 'page', ...(input.configId ? { override_default_response_type: 'true' } : {}) },
  };
  return configs;
}

/**
 * Accepts ClarithmIA's canonical provider map and Google's downloaded OAuth
 * Web-client JSON. Native provider formats are normalized here, never in UI
 * code or individual endpoint handlers.
 */
export function parseOAuthProviderConfigs(raw: string): Record<string, NormalizedOAuthProviderConfig> {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch {
    throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration is not valid JSON.', { retryable: false });
  }
  if (!isObject(parsed)) {
    throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration must be a JSON object.', { retryable: false });
  }

  const result: Record<string, NormalizedOAuthProviderConfig> = {};
  const providerMap = isObject(parsed.providers) ? parsed.providers : parsed;
  for (const [provider, value] of Object.entries(providerMap)) {
    if (provider === 'web' || provider === 'installed' || provider === 'providers') continue;
    const canonical = normalizeCanonical(value);
    if (canonical) {
      if (provider === 'instagram' && (new URL(canonical.authorizationUrl).hostname !== 'www.instagram.com' || new URL(canonical.tokenUrl).hostname !== 'api.instagram.com' || new URL(canonical.authorizationUrl).pathname !== '/oauth/authorize' || new URL(canonical.tokenUrl).pathname !== '/oauth/access_token')) {
        throw new AppError(503, 'OAUTH_INSTAGRAM_CONFIG_INVALID', 'Instagram Login requires instagram.com/oauth/authorize and api.instagram.com/oauth/access_token.', { retryable: false });
      }
      result[provider] = provider === 'youtube' ? { ...canonical, scopes: [YOUTUBE_COMMENT_SCOPE] } : canonical;
    }
  }

  const googleWeb = isObject(parsed.web)
    ? parsed.web
    : isObject(parsed.youtube) && isObject(parsed.youtube.web)
      ? parsed.youtube.web
      : null;
  if (googleWeb && !result.youtube) {
    const normalized = normalizeGoogleWebClient(googleWeb);
    if (normalized) result.youtube = normalized;
  }

  if (!Object.keys(result).length) {
    throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_UNRECOCOGNIZED', 'No supported OAuth provider configuration was found. Use a Google OAuth Web client JSON or the ClarithmIA provider format.', { retryable: false });
  }
  return result;
}
