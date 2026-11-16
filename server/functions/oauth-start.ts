import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { getIntegration, isIntegrationId, type IntegrationProvider } from '../lib/integrations.ts';
import { createOAuthAuthorizationRequest } from '../lib/oauth-core.ts';
import { createOAuthState } from '../lib/oauth-state.ts';

interface ProviderConfig {
  authorizationUrl: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  extraParams?: Record<string, string>;
}
function providerConfigs(): Partial<Record<IntegrationProvider, ProviderConfig>> {
  const raw = optionalEnv('OAUTH_PROVIDER_CONFIG');
  if (!raw) throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_MISSING', 'OAuth providers are not configured.', { retryable: false });
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration is invalid.', { retryable: false }); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration is invalid.', { retryable: false });
  return parsed as Partial<Record<IntegrationProvider, ProviderConfig>>;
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
    if (!config || typeof config.authorizationUrl !== 'string' || typeof config.clientId !== 'string' ||
        typeof config.redirectUri !== 'string' || !Array.isArray(config.scopes)) {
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
