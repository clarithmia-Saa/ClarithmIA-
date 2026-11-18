import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { getIntegration, isIntegrationId, type IntegrationProvider } from '../lib/integrations.ts';
import { createOAuthAuthorizationRequest } from '../lib/oauth-core.ts';
import { parseOAuthProviderConfigs, withMetaFacebookEnvironmentConfig, withMetaInstagramEnvironmentConfig } from '../lib/oauth-provider-config.ts';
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
    configId: optionalEnv('META_INSTAGRAM_CONFIG_ID'),
    redirectUri: optionalEnv('META_INSTAGRAM_REDIRECT_URI'),
  });
  const configs = withMetaFacebookEnvironmentConfig(instagramConfigs, {
    appId: optionalEnv('META_INSTAGRAM_APP_ID'),
    appSecret: optionalEnv('META_INSTAGRAM_APP_SECRET'),
    redirectUri: optionalEnv('META_FACEBOOK_REDIRECT_URI'),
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
      if (integration.provider === 'instagram' && !config.configId) throw new AppError(503, 'OAUTH_INSTAGRAM_CONFIG_MISSING', 'Meta Login for Business configId is not configured.', { retryable: false });
      const endpoint = new URL(config.authorizationUrl);
      if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'www.facebook.com') {
        throw new AppError(503, 'OAUTH_INSTAGRAM_CONFIG_INVALID', 'Meta authorization endpoint is invalid.', { retryable: false });
      }
      state = randomBase64Url(32);
      // Meta's Login for Business flow does not use the generic PKCE challenge.
      // The state table currently requires a verifier, so persist an unused random value.
      codeVerifier = randomBase64Url(32);
      endpoint.searchParams.set('client_id', config.clientId);
      if (integration.provider === 'instagram' && config.configId) endpoint.searchParams.set('config_id', config.configId);
      endpoint.searchParams.set('display', config.extraParams?.display ?? 'page');
      if (integration.provider === 'facebook') endpoint.searchParams.set('scope', config.scopes.join(','));
      if (integration.provider === 'instagram') endpoint.searchParams.set('override_default_response_type', config.extraParams?.override_default_response_type ?? 'true');
      endpoint.searchParams.set('redirect_uri', config.redirectUri);
      endpoint.searchParams.set('response_type', 'code');
      endpoint.searchParams.set('state', state);
      if (integration.provider === 'instagram') endpoint.searchParams.set('prompt', config.extraParams?.prompt ?? 'login');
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
