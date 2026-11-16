import { AppError, badRequest } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { createHandler, json } from '../lib/http.ts';
import { getIntegration, sanitizeIntegrationConfig, setIntegrationStatus, updateIntegration } from '../lib/integrations.ts';
import { exchangeOAuthAuthorizationCode } from '../lib/oauth-exchange.ts';
import { consumeOAuthState } from '../lib/oauth-state.ts';

interface ProviderConfig {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic';
}
function providerConfigs(): Record<string, ProviderConfig> {
  const raw = optionalEnv('OAUTH_PROVIDER_CONFIG');
  if (!raw) throw new AppError(503, 'OAUTH_PROVIDER_CONFIG_MISSING', 'OAuth providers are not configured.', { retryable: false });
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration is invalid.', { retryable: false }); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new AppError(500, 'OAUTH_PROVIDER_CONFIG_INVALID', 'OAuth provider configuration is invalid.', { retryable: false });
  return parsed as Record<string, ProviderConfig>;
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
  async handle({ url }) {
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
    if (!config || typeof config.tokenUrl !== 'string' || typeof config.clientId !== 'string' ||
        typeof config.clientSecret !== 'string' || typeof config.redirectUri !== 'string') {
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
      const tokens = await exchangeOAuthAuthorizationCode(config, { code, codeVerifier: transaction.codeVerifier });
      const context = { organizationId: transaction.organizationId, integrationId: integration.id };
      const secrets = [await encryptIntegrationSecret(tokens.accessToken, { ...context, secretType: 'access_token' })]
        .map(value => ({ type: 'access_token', ...value }));
      if (tokens.refreshToken) {
        const refresh = await encryptIntegrationSecret(tokens.refreshToken, { ...context, secretType: 'refresh_token' });
        secrets.push({ type: 'refresh_token', ...refresh });
      }
      const safeConfig = sanitizeIntegrationConfig(integration.config);
      const updated = await updateIntegration(transaction.organizationId, integration.id, {
        config: {
          ...safeConfig,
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
      await setIntegrationStatus(transaction.organizationId, integration.id, 'connected');
      return oauthResultRedirect(transaction.redirectUri, provider, 'success');
    } catch (error) {
      await setIntegrationStatus(transaction.organizationId, integration.id, 'error').catch(() => undefined);
      return oauthResultRedirect(transaction.redirectUri, provider, 'error');
    }
  },
});
