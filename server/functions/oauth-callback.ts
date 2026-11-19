import { AppError, badRequest } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { createHandler, json } from '../lib/http.ts';
import { getIntegration, sanitizeIntegrationConfig, setIntegrationStatus, updateIntegration } from '../lib/integrations.ts';
import { exchangeOAuthAuthorizationCode } from '../lib/oauth-exchange.ts';
import { consumeOAuthState } from '../lib/oauth-state.ts';
import { parseOAuthProviderConfigs, withMetaFacebookEnvironmentConfig, withMetaInstagramEnvironmentConfig, withXEnvironmentConfig } from '../lib/oauth-provider-config.ts';
import { toAppError } from '../lib/errors.ts';

function providerConfigs() {
  const raw = optionalEnv('OAUTH_PROVIDER_CONFIG');
  const baseConfigs = raw ? parseOAuthProviderConfigs(raw) : {};
  const instagramConfigs = withMetaInstagramEnvironmentConfig(baseConfigs, {
    appId: optionalEnv('META_INSTAGRAM_APP_ID'),
    appSecret: optionalEnv('META_INSTAGRAM_APP_SECRET'),
    redirectUri: optionalEnv('META_INSTAGRAM_REDIRECT_URI'),
    configId: optionalEnv('META_INSTAGRAM_CONFIG_ID'),
    businessConfigId: optionalEnv('META_BUSINESS_LOGIN_CONFIG_ID') ?? optionalEnv('META_INSTAGRAM_CONFIG_ID'),
    instagramAppId: optionalEnv('META_INSTAGRAM_LOGIN_APP_ID'),
    instagramAppSecret: optionalEnv('META_INSTAGRAM_LOGIN_APP_SECRET'),
  });
  const xConfigs = withXEnvironmentConfig(instagramConfigs, {
    clientId: optionalEnv('X_OAUTH_CLIENT_ID'),
    clientSecret: optionalEnv('X_OAUTH_CLIENT_SECRET'),
    redirectUri: optionalEnv('X_OAUTH_REDIRECT_URI'),
  });
  const configs = withMetaFacebookEnvironmentConfig(xConfigs, {
    appId: optionalEnv('META_BUSINESS_APP_ID') ?? optionalEnv('META_INSTAGRAM_APP_ID') ?? optionalEnv('META_FACEBOOK_APP_ID'),
    appSecret: optionalEnv('META_BUSINESS_APP_SECRET') ?? optionalEnv('META_INSTAGRAM_APP_SECRET') ?? optionalEnv('META_FACEBOOK_APP_SECRET'),
    redirectUri: optionalEnv('META_FACEBOOK_REDIRECT_URI'),
    configId: optionalEnv('META_BUSINESS_LOGIN_CONFIG_ID') ?? optionalEnv('META_INSTAGRAM_CONFIG_ID'),
  });
  if (!Object.keys(configs).length) throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_MISSING', 'OAuth providers are not configured.', { retryable: false });
  return configs;
}
function oauthResultRedirect(callbackUri: string, provider: string, status: 'success' | 'error'): Response {
  const destination = new URL(callbackUri);
  destination.pathname = '/';
  destination.search = '';
  destination.hash = '';
  destination.searchParams.set('connect_oauth', status);
  destination.searchParams.set('provider', provider);
  return new Response(null, {
    status: 303,
    headers: {
      location: destination.toString(),
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  });
}

async function exchangeMetaLoginCode(config: ReturnType<typeof parseOAuthProviderConfigs>[string], code: string) {
  const endpoint = new URL(config.tokenUrl);
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'graph.facebook.com' || !endpoint.pathname.endsWith('/oauth/access_token')) {
    throw new AppError(503, 'OAUTH_META_TOKEN_ENDPOINT_INVALID', 'Meta token endpoint is invalid.', { retryable: false });
  }
  endpoint.searchParams.set('client_id', config.clientId);
  endpoint.searchParams.set('client_secret', config.clientSecret);
  endpoint.searchParams.set('redirect_uri', config.redirectUri);
  endpoint.searchParams.set('code', code);
  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'GET', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new AppError(503, 'OAUTH_TOKEN_EXCHANGE_UNAVAILABLE', 'Meta could not be reached to exchange the authorization code.', { retryable: true });
  }
  const raw = await response.text();
  if (raw.length > 65536) throw new AppError(502, 'OAUTH_TOKEN_RESPONSE_INVALID', 'Meta returned an oversized token response.', { retryable: false });
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid');
    payload = parsed as Record<string, unknown>;
  } catch {
    throw new AppError(502, 'OAUTH_TOKEN_RESPONSE_INVALID', 'Meta returned an invalid token response.', { retryable: true });
  }
  if (!response.ok || typeof payload.access_token !== 'string' || !payload.access_token || payload.access_token.length > 16384) {
    throw new AppError(502, 'OAUTH_TOKEN_EXCHANGE_FAILED', 'Meta rejected the authorization code.', { retryable: false });
  }
  const expiresIn = typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0
    ? Math.min(payload.expires_in, 31_536_000) : null;
  return {
    accessToken: payload.access_token,
    refreshToken: null as string | null,
    tokenType: typeof payload.token_type === 'string' ? payload.token_type.slice(0, 64) : 'Bearer',
    expiresAt: expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000).toISOString(),
    scope: null as string | null,
  };
}

async function exchangeInstagramLoginCode(config: ReturnType<typeof parseOAuthProviderConfigs>[string], code: string) {
  const endpoint = new URL(config.tokenUrl);
  if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'api.instagram.com' || endpoint.pathname !== '/oauth/access_token') {
    throw new AppError(503, 'OAUTH_INSTAGRAM_TOKEN_ENDPOINT_INVALID', 'Instagram token endpoint is invalid.', { retryable: false });
  }
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'authorization_code',
    redirect_uri: config.redirectUri,
    code,
  });
  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new AppError(503, 'OAUTH_TOKEN_EXCHANGE_UNAVAILABLE', 'Instagram could not be reached to exchange the authorization code.', { retryable: true });
  }
  const payload = await response.json().catch(() => null) as { access_token?: string; user_id?: number | string; token_type?: string } | null;
  if (!response.ok || typeof payload?.access_token !== 'string' || !payload.access_token || payload.access_token.length > 16384) {
    throw new AppError(502, 'OAUTH_TOKEN_EXCHANGE_FAILED', 'Instagram rejected the authorization code.', { retryable: false });
  }
  return { accessToken: payload.access_token, userId: payload.user_id == null ? null : String(payload.user_id), tokenType: typeof payload.token_type === 'string' ? payload.token_type.slice(0, 64) : 'Bearer' };
}

async function exchangeInstagramLongLivedToken(accessToken: string, clientSecret: string) {
  const endpoint = new URL('https://graph.instagram.com/access_token');
  endpoint.searchParams.set('grant_type', 'ig_exchange_token');
  endpoint.searchParams.set('client_secret', clientSecret);
  endpoint.searchParams.set('access_token', accessToken);
  let response: Response;
  try {
    response = await fetch(endpoint, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new AppError(503, 'OAUTH_TOKEN_EXCHANGE_UNAVAILABLE', 'Instagram could not issue a long-lived access token.', { retryable: true });
  }
  const payload = await response.json().catch(() => null) as { access_token?: string; token_type?: string; expires_in?: number } | null;
  if (!response.ok || typeof payload?.access_token !== 'string' || !payload.access_token) {
    throw new AppError(502, 'OAUTH_INSTAGRAM_LONG_LIVED_TOKEN_FAILED', 'Instagram could not issue a long-lived access token.', { retryable: true });
  }
  const expiresIn = typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0 ? Math.min(payload.expires_in, 31_536_000) : null;
  return { accessToken: payload.access_token, expiresAt: expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000).toISOString(), tokenType: typeof payload.token_type === 'string' ? payload.token_type.slice(0, 64) : 'Bearer' };
}

async function exchangeFacebookLongLivedToken(config: ReturnType<typeof parseOAuthProviderConfigs>[string], accessToken: string) {
  const endpoint = new URL(config.tokenUrl);
  endpoint.search = '';
  endpoint.searchParams.set('grant_type', 'fb_exchange_token');
  endpoint.searchParams.set('client_id', config.clientId);
  endpoint.searchParams.set('client_secret', config.clientSecret);
  endpoint.searchParams.set('fb_exchange_token', accessToken);
  const response = await fetch(endpoint, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  const payload = await response.json().catch(() => null) as { access_token?: string; expires_in?: number } | null;
  if (!response.ok || typeof payload?.access_token !== 'string' || !payload.access_token) {
    throw new AppError(502, 'FACEBOOK_LONG_LIVED_TOKEN_FAILED', 'Meta could not issue a long-lived Facebook access token.', { retryable: true });
  }
  const expiresIn = typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0 ? Math.min(payload.expires_in, 31_536_000) : null;
  return { accessToken: payload.access_token, expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null };
}

async function resolveInstagramIdentity(accessToken: string) {
  const version = optionalEnv('META_GRAPH_API_VERSION') ?? 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new AppError(503, 'META_GRAPH_VERSION_INVALID', 'Meta Graph API version is invalid.', { retryable: false });
  const endpoint = new URL(`https://graph.instagram.com/${version}/me`);
  endpoint.searchParams.set('fields', 'user_id,username');
  endpoint.searchParams.set('access_token', accessToken);
  const response = await fetch(endpoint, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const payload = await response.json() as { user_id?: string | number; id?: string | number; username?: string };
  const id = payload.user_id ?? payload.id;
  if (id === undefined || id === null || !String(id)) return null;
  return { id: String(id), username: payload.username ?? null };
}

async function resolveInstagramIdentityViaMeta(accessToken: string) {
  const version = optionalEnv('META_GRAPH_API_VERSION') ?? 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new AppError(503, 'META_GRAPH_VERSION_INVALID', 'Meta Graph API version is invalid.', { retryable: false });
  const endpoint = new URL(`https://graph.facebook.com/${version}/me/assigned_instagram_accounts`);
  endpoint.searchParams.set('fields', 'id,username');
  endpoint.searchParams.set('access_token', accessToken);
  const response = await fetch(endpoint, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const payload = await response.json() as { data?: Array<{ id?: string | number; username?: string }> };
  // Never attach the first account returned by Meta when the authorizing user
  // has access to multiple Instagram professional accounts. The OAuth result
  // must identify one unambiguous account or remain pending for explicit selection.
  const accounts = (payload.data ?? []).filter((item) => item.id !== undefined && item.id !== null && String(item.id));
  if (accounts.length !== 1) return null;
  const account = accounts[0];
  if (!account) return null;
  return { id: String(account.id), username: account.username ?? null };
}

function safeProvider(value: string): string {
  if (!/^(x|zendesk|instagram|facebook|tiktok|youtube|linkedin|appstore|playstore)$/.test(value)) {
    throw badRequest('OAUTH_PROVIDER_INVALID', 'OAuth provider is not supported.');
  }
  return value;
}
export default createHandler({
  name: 'integrations.oauth.callback',
  methods: ['GET'],
  auth: 'none',
  async handle({ url, log }) {
    const provider = safeProvider(decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? ''));
    const state = url.searchParams.get('state') ?? '';
    const code = url.searchParams.get('code');
    const providerError = url.searchParams.get('error');
    if (url.searchParams.has('error_description')) {
      // Provider descriptions are untrusted and may contain secrets or markup; never echo or log them.
    }
    const transaction = await consumeOAuthState(state, provider);
    if (providerError || !code) {
      if (transaction.integrationId) await setIntegrationStatus(transaction.organizationId, transaction.integrationId, 'error');
      return oauthResultRedirect(transaction.redirectUri, provider, 'error');
    }
    const config = providerConfigs()[provider];
    if (!config) {
      throw new AppError(503, 'OAUTH_PROVIDER_NOT_CONFIGURED', 'OAuth token exchange is not configured for this provider.', { retryable: false });
    }
    if (config.redirectUri !== transaction.redirectUri) {
      throw new AppError(400, 'OAUTH_REDIRECT_MISMATCH', 'OAuth callback does not match the authorization request.');
    }
    const configuredCallback = new URL(transaction.redirectUri);
    if (configuredCallback.origin !== url.origin || configuredCallback.pathname !== url.pathname) {
      throw new AppError(400, 'OAUTH_CALLBACK_MISMATCH', 'OAuth response arrived at an unexpected callback URL.');
    }
    if (!transaction.integrationId) throw new AppError(400, 'OAUTH_INTEGRATION_MISSING', 'OAuth transaction has no integration target.');
    const integration = await getIntegration(transaction.organizationId, transaction.integrationId);
    if (!integration || integration.provider !== provider) {
      throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'The integration associated with this OAuth request no longer exists.');
    }
    try {
      const instagramUsesMetaUnifiedLogin = provider === 'instagram' && new URL(config.authorizationUrl).hostname === 'www.facebook.com';
      let tokens = provider === 'instagram' && !instagramUsesMetaUnifiedLogin
        ? await (async () => {
            const shortLived = await exchangeInstagramLoginCode(config, code);
            const longLived = await exchangeInstagramLongLivedToken(shortLived.accessToken, config.clientSecret);
            return { accessToken: longLived.accessToken, refreshToken: null, tokenType: longLived.tokenType, expiresAt: longLived.expiresAt, scope: config.scopes.join(','), instagramUserId: shortLived.userId };
          })()
        : provider === 'facebook' || instagramUsesMetaUnifiedLogin
          ? await exchangeMetaLoginCode(config, code)
          : await exchangeOAuthAuthorizationCode(config, { code, codeVerifier: transaction.codeVerifier });
      if (provider === 'facebook' || instagramUsesMetaUnifiedLogin) {
        const longLived = await exchangeFacebookLongLivedToken(config, tokens.accessToken);
        tokens = { ...tokens, accessToken: longLived.accessToken, expiresAt: longLived.expiresAt };
      }
      const context = { organizationId: transaction.organizationId, integrationId: integration.id };
      const secrets = [await encryptIntegrationSecret(tokens.accessToken, { ...context, secretType: 'access_token' })]
        .map(value => ({ type: 'access_token', ...value }));
      if (tokens.refreshToken) {
        const refresh = await encryptIntegrationSecret(tokens.refreshToken, { ...context, secretType: 'refresh_token' });
        secrets.push({ type: 'refresh_token', ...refresh });
      }
      const safeConfig = sanitizeIntegrationConfig(integration.config);
      let providerIdentity: Record<string, unknown> = {};
      let resolvedDisplayName = integration.display_name;
      let externalAccountId: string | undefined;
      let integrationStatus: 'connected' | 'pending' = 'connected';
      if (provider === 'x') {
        try {
          const response = await fetch('https://api.x.com/2/users/me?user.fields=id,name,username,profile_image_url,public_metrics,verified', {
            headers: { authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          const payload = await response.json().catch(() => null) as {
            data?: { id?: string; name?: string; username?: string; profile_image_url?: string; verified?: boolean;
              public_metrics?: { followers_count?: number; following_count?: number; tweet_count?: number } };
          } | null;
          const user = payload?.data;
          if (!response.ok || !user?.id || !/^\d{1,25}$/.test(user.id) || !user.username) throw new Error('X user identity unavailable');
          externalAccountId = user.id;
          resolvedDisplayName = `@${user.username}`;
          providerIdentity = {
            x_username: user.username,
            x_name: typeof user.name === 'string' ? user.name.slice(0, 100) : null,
            x_profile_image_url: typeof user.profile_image_url === 'string' ? user.profile_image_url : null,
            x_verified: user.verified === true,
            x_followers_count: Number.isFinite(user.public_metrics?.followers_count) ? user.public_metrics?.followers_count : null,
            x_following_count: Number.isFinite(user.public_metrics?.following_count) ? user.public_metrics?.following_count : null,
            x_tweet_count: Number.isFinite(user.public_metrics?.tweet_count) ? user.public_metrics?.tweet_count : null,
          };
        } catch {
          throw new AppError(502, 'X_IDENTITY_LOOKUP_FAILED', 'X authorization succeeded, but the authorized profile could not be identified.', { retryable: true });
        }
      }
      if (provider === 'facebook') {
        // Store the authorizing Meta user token temporarily; Page tokens are
        // fetched and stored separately only after an explicit Page selection.
        try {
          const version = optionalEnv('META_GRAPH_API_VERSION') ?? 'v27.0';
          if (!/^v\d+\.\d+$/.test(version)) throw new Error('invalid version');
          const endpoint = new URL(`https://graph.facebook.com/${version}/me`);
          endpoint.searchParams.set('fields', 'id,name');
          endpoint.searchParams.set('access_token', tokens.accessToken);
          const response = await fetch(endpoint, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error('identity unavailable');
          const identity = await response.json() as { id?: string; name?: string };
          if (!identity.id || !/^\d{5,30}$/.test(identity.id)) throw new Error('invalid identity');
          externalAccountId = `meta-user:${identity.id}`;
          resolvedDisplayName = identity.name ? `Meta: ${identity.name}` : 'Meta account — select Pages';
          providerIdentity = { facebook_meta_user_id: identity.id, facebook_page_selection_required: true };
          integrationStatus = 'pending';
        } catch {
          throw new AppError(502, 'FACEBOOK_IDENTITY_LOOKUP_FAILED', 'Meta authorization succeeded, but the Facebook account could not be identified.', { retryable: true });
        }
      }
      if (provider === 'instagram') {
        try {
          const account = instagramUsesMetaUnifiedLogin
            ? await resolveInstagramIdentityViaMeta(tokens.accessToken)
            : await resolveInstagramIdentity(tokens.accessToken);
          if (account) {
            externalAccountId = account.id;
            if (account.username) resolvedDisplayName = `@${account.username}`;
            providerIdentity = { instagram_username: account.username, instagram_login_type: instagramUsesMetaUnifiedLogin ? 'instagram_unified_login' : 'instagram_login' };
          } else {
            integrationStatus = 'pending';
            providerIdentity = { instagram_identity_pending: true, instagram_login_type: instagramUsesMetaUnifiedLogin ? 'instagram_unified_login' : 'instagram_login' };
            log.warn('integrations.instagram.identity_pending', { integrationId: integration.id, reason: 'no_unique_linked_professional_account' });
          }
        } catch {
          integrationStatus = 'pending';
          providerIdentity = { instagram_identity_pending: true };
          log.warn('integrations.instagram.identity_pending', { integrationId: integration.id, reason: 'identity_lookup_failed' });
        }
      }
      if (provider === 'youtube') {
        // Resolve the authorized channel immediately so the account manager can
        // display the real channel identity instead of the generic "YouTube" label.
        try {
          const channelResponse = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet%2Cid&mine=true', {
            headers: { authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          if (channelResponse.ok) {
            const payload = await channelResponse.json() as {
              items?: Array<{ id?: string; snippet?: { title?: string; customUrl?: string; thumbnails?: Record<string, { url?: string }> } }>;
            };
            const channel = payload.items?.[0];
            if (channel?.id) {
              const thumbnails = channel.snippet?.thumbnails ?? {};
              const avatar = thumbnails.high?.url ?? thumbnails.medium?.url ?? thumbnails.default?.url;
              const title = typeof channel.snippet?.title === 'string' ? channel.snippet.title.trim().slice(0, 100) : '';
              if (title) resolvedDisplayName = title;
              providerIdentity = {
                youtube_channel_id: channel.id,
                youtube_channel_title: title || null,
                youtube_channel_custom_url: channel.snippet?.customUrl ?? null,
                youtube_channel_avatar_url: avatar ?? null,
              };
            } else {
              log.warn('integrations.youtube.identity_unavailable', { integrationId: integration.id, reason: 'channel_not_returned' });
            }
          } else {
            log.warn('integrations.youtube.identity_unavailable', { integrationId: integration.id, upstreamStatus: channelResponse.status });
          }
        } catch {
          log.warn('integrations.youtube.identity_unavailable', { integrationId: integration.id, reason: 'lookup_failed' });
        }
      }
      const updated = await updateIntegration(transaction.organizationId, integration.id, {
        displayName: resolvedDisplayName,
        ...(externalAccountId ? { externalAccountId } : {}),
        config: {
          ...safeConfig,
          ...providerIdentity,
          oauth: {
            token_type: tokens.tokenType,
            expires_at: tokens.expiresAt,
            scope: tokens.scope,
            connected_at: new Date().toISOString(),
          },
        },
        secrets,
      });
      if (!updated || updated.id !== integration.id) {
        throw new AppError(502, 'OAUTH_TOKEN_STORAGE_FAILED', 'OAuth credentials could not be stored.', { retryable: true });
      }
      await setIntegrationStatus(transaction.organizationId, integration.id, integrationStatus);
      return oauthResultRedirect(transaction.redirectUri, provider, 'success');
    } catch (error) {
      const appError = toAppError(error);
      log.error('integrations.oauth.callback.failed', {
        provider,
        integrationId: integration.id,
        code: appError.code,
        status: appError.status,
      });
      await setIntegrationStatus(transaction.organizationId, integration.id, 'error').catch(() => undefined);
      return oauthResultRedirect(transaction.redirectUri, provider, 'error');
    }
  },
});
