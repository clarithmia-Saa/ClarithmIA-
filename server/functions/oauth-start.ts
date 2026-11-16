import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { getIntegration, isIntegrationId, type IntegrationProvider } from '../lib/integrations.ts';
import { createOAuthAuthorizationRequest } from '../lib/oauth-core.ts';
import { parseOAuthProviderConfigs } from '../lib/oauth-provider-config.ts';
import { createOAuthState } from '../lib/oauth-state.ts';

function providerConfigs() {
  const raw = optionalEnv('OAUTH_PROVIDER_CONFIG');
  if (!raw) throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_MISSING', 'OAuth providers are not configured.', { retryable: false });
  return parseOAuthProviderConfigs(raw);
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
    const request = await createOAuthAuthorizationRequest(config);
    const stateRecord = await createOAuthState({
      organizationId: identity.orgId,
      userId: identity.userId,
      provider: integration.provider,
      integrationId,
      redirectUri: config.redirectUri,
      codeVerifier: request.codeVerifier,
      state: request.state,
    });
    if (url.searchParams.get('response') === 'json') {
      return { body: { authorizationUrl: request.authorizationUrl, expiresAt: stateRecord.expiresAt }, headers: { 'cache-control': 'no-store' } };
    }
    return new Response(null, { status: 302, headers: { location: request.authorizationUrl, 'cache-control': 'no-store' } });
  },
});
