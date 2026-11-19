import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { getIntegration, isIntegrationId, type IntegrationProvider } from '../lib/integrations.ts';
import { createOAuthAuthorizationRequest } from '../lib/oauth-core.ts';
import { parseOAuthProviderConfigs, withMetaFacebookEnvironmentConfig, withMetaInstagramEnvironmentConfig, withXEnvironmentConfig } from '../lib/oauth-provider-config.ts';
import { createOAuthState } from '../lib/oauth-state.ts';

function randomBase64Url(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replaceAll('+', '-').replaceAll('/', '_');
}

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
export default createHandler({
  name: 'integrations.oauth.start',
  methods: ['GET'],
  auth: 'none',
  async handle({ req, url }) {
    const identity = await requireSourcesAuth(req);
    if (identity.source !== 'supabase_token' || !identity.userId) throw unauthorized('A Supabase user session is required to connect an OAuth provider.');
    if (identity.role !== 'admin' && identity.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can connect integrations.', { retryable: false });
    const integrationId = url.searchParams.get('integrationId');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
    const integration = await getIntegration(identity.orgId, integrationId);
    if (!integration) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    if (integration.provider === 'webhook') throw badRequest('OAUTH_PROVIDER_UNSUPPORTED', 'Webhook integrations do not use OAuth.');
    const config = providerConfigs()[integration.provider];
    if (!config) {
      throw new AppError(503, 'OAUTH_PROVIDER_NOT_CONFIGURED', 'This provider is not configured for OAuth.', { retryable: false });
    }
    let authorizationUrl: string;
    let state: string;
    let codeVerifier: string;
    if (integration.provider === 'instagram' || integration.provider === 'facebook') {
      const endpoint = new URL(config.authorizationUrl);
      const validInstagramEndpoint = endpoint.hostname === 'www.instagram.com' && endpoint.pathname === '/oauth/authorize' || endpoint.hostname === 'www.facebook.com' && endpoint.pathname === '/dialog/oauth';
      const validFacebookEndpoint = endpoint.hostname === 'www.facebook.com' && endpoint.pathname === '/dialog/oauth';
      if (endpoint.protocol !== 'https:' || (integration.provider === 'instagram' ? !validInstagramEndpoint : !validFacebookEndpoint)) {
        throw new AppError(503, 'OAUTH_META_AUTHORIZATION_ENDPOINT_INVALID', 'Meta authorization endpoint is invalid for this provider.', { retryable: false });
      }
      state = randomBase64Url(32);
      // Meta provider OAuth uses state; persist an unused verifier because the shared state store requires one.
      codeVerifier = randomBase64Url(32);
      endpoint.searchParams.set('client_id', config.clientId);
      if (integration.provider === 'instagram') {
        // Unified Login uses the saved Facebook Login for Business configuration
        // as the source of truth for permissions. Sending an explicit scope list
        // alongside config_id can invalidate the configured permission bundle.
        if (config.configId) {
          endpoint.searchParams.set('config_id', config.configId);
          if (config.extraParams?.override_default_response_type) endpoint.searchParams.set('override_default_response_type', config.extraParams.override_default_response_type);
        } else {
          endpoint.searchParams.set('scope', config.scopes.join(','));
        }
        if (endpoint.hostname === 'www.instagram.com') endpoint.searchParams.set('enable_fb_login', '0');
      }
      if (integration.provider === 'facebook') {
        endpoint.searchParams.set('display', config.extraParams?.display ?? 'page');
        if (config.configId) {
          endpoint.searchParams.set('config_id', config.configId);
          if (config.extraParams?.override_default_response_type) endpoint.searchParams.set('override_default_response_type', config.extraParams.override_default_response_type);
        } else {
          endpoint.searchParams.set('scope', config.scopes.join(','));
        }
      }
      endpoint.searchParams.set('redirect_uri', config.redirectUri);
      endpoint.searchParams.set('response_type', 'code');
      endpoint.searchParams.set('state', state);
      authorizationUrl = endpoint.toString();
    } else {
      const request = await createOAuthAuthorizationRequest(config);
      authorizationUrl = request.authorizationUrl;
      state = request.state;
      codeVerifier = request.codeVerifier;
    }
    const stateRecord = await createOAuthState({
      organizationId: identity.orgId,
      userId: identity.userId,
      provider: integration.provider,
      integrationId,
      redirectUri: config.redirectUri,
      codeVerifier,
      state,
    });
    if (url.searchParams.get('response') === 'json') {
      return { body: { authorizationUrl, expiresAt: stateRecord.expiresAt }, headers: { 'cache-control': 'no-store' } };
    }
    return new Response(null, { status: 302, headers: { location: authorizationUrl, 'cache-control': 'no-store' } });
  },
});
