import { requireSourcesAuth } from '../lib/auth.ts';
import { encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler, json } from '../lib/http.ts';
import { disconnectIntegration, getIntegration, getIntegrationSecret, isIntegrationId, listIntegrations, sanitizeIntegrationConfig, setIntegrationStatus, updateIntegration } from '../lib/integrations.ts';
import { refreshOAuthAccessToken, revokeOAuthToken } from '../lib/oauth-lifecycle.ts';
import { parseOAuthProviderConfigs, withXEnvironmentConfig } from '../lib/oauth-provider-config.ts';

interface LifecycleProviderConfig {
  refreshUrl?: string;
  revokeUrl?: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenAuthMethod?: 'client_secret_post' | 'client_secret_basic';
}
function providerConfigs(): Record<string, LifecycleProviderConfig> {
  const raw = optionalEnv('OAUTH_PROVIDER_CONFIG');
  const parsed = raw ? parseOAuthProviderConfigs(raw) : {};
  return withXEnvironmentConfig(parsed, {
    clientId: optionalEnv('X_OAUTH_CLIENT_ID'),
    clientSecret: optionalEnv('X_OAUTH_CLIENT_SECRET'),
    redirectUri: optionalEnv('X_OAUTH_REDIRECT_URI'),
  });
}
async function identity(req: Request) {
  const auth = await requireSourcesAuth(req);
  if (auth.source !== 'supabase_token' && auth.source !== 'internal_key') throw unauthorized('A valid organization-scoped credential is required for OAuth management.');
  if (auth.source === 'supabase_token' && !auth.userId) throw unauthorized('A Supabase user session is required for OAuth management.');
  if (auth.role !== 'admin' && auth.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can manage OAuth connections.', { retryable: false });
  return auth;
}
function integrationId(url: URL): string {
  const value = url.searchParams.get('integrationId');
  if (!isIntegrationId(value)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
  return value;
}
function providerConfig(provider: string): LifecycleProviderConfig {
  const config = providerConfigs()[provider];
  if (!config || typeof config.clientId !== 'string' || typeof config.clientSecret !== 'string' || typeof config.redirectUri !== 'string') {
    throw new AppError(503, 'OAUTH_PROVIDER_NOT_CONFIGURED', 'OAuth provider credentials are not configured.', { retryable: false });
  }
  return config;
}
export const refreshOAuthHandler = createHandler({
  name: 'integrations.oauth.refresh', methods: ['POST'], auth: 'none',
  async handle({ req, url }) {
    const auth = await identity(req);
    const id = integrationId(url);
    const integration = await getIntegration(auth.orgId, id);
    if (!integration) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    const config = providerConfig(integration.provider);
    if (!config.refreshUrl) throw new AppError(409, 'OAUTH_REFRESH_UNSUPPORTED', 'This provider does not have a configured refresh endpoint.', { retryable: false });
    const refreshToken = await getIntegrationSecret(auth.orgId, id, 'refresh_token');
    if (!refreshToken) {
      await setIntegrationStatus(auth.orgId, id, 'error');
      throw new AppError(409, 'OAUTH_REAUTH_REQUIRED', 'No refresh token is available. Reconnect this account.', { retryable: false });
    }
    try {
      const tokens = await refreshOAuthAccessToken({
        tokenUrl: config.refreshUrl, refreshUrl: config.refreshUrl, clientId: config.clientId,
        clientSecret: config.clientSecret, redirectUri: config.redirectUri,
        tokenAuthMethod: config.tokenAuthMethod,
      }, refreshToken);
      const context = { organizationId: auth.orgId, integrationId: id };
      const secrets = [{ type: 'access_token', ...await encryptIntegrationSecret(tokens.accessToken, { ...context, secretType: 'access_token' }) }];
      // Preserve the current refresh token when the provider does not rotate it.
      const nextRefreshToken = tokens.refreshToken ?? refreshToken;
      secrets.push({ type: 'refresh_token', ...await encryptIntegrationSecret(nextRefreshToken, { ...context, secretType: 'refresh_token' }) });
      const safeConfig = sanitizeIntegrationConfig(integration.config);
      const previousOAuth = safeConfig.oauth && typeof safeConfig.oauth === 'object' && !Array.isArray(safeConfig.oauth)
        ? safeConfig.oauth as Record<string, unknown> : {};
      const updated = await updateIntegration(auth.orgId, id, {
        config: { ...safeConfig, oauth: {
          ...previousOAuth, token_type: tokens.tokenType,
          expires_at: tokens.expiresAt ?? previousOAuth.expires_at ?? null,
          scope: tokens.scope ?? previousOAuth.scope ?? null,
          refreshed_at: new Date().toISOString(),
        } },
        secrets,
      });
      if (!updated || updated.id !== id) throw new AppError(502, 'OAUTH_TOKEN_STORAGE_FAILED', 'Refreshed credentials could not be stored.', { retryable: true });
      await setIntegrationStatus(auth.orgId, id, 'connected');
      return { body: { integrationId: id, status: 'connected', expiresAt: tokens.expiresAt } };
    } catch (error) {
      if (error instanceof AppError && error.code === 'OAUTH_REAUTH_REQUIRED') {
        await setIntegrationStatus(auth.orgId, id, 'error').catch(() => undefined);
      }
      throw error;
    }
  },
});
export const revokeOAuthHandler = createHandler({
  name: 'integrations.oauth.revoke', methods: ['POST'], auth: 'none',
  async handle({ req, url }) {
    const auth = await identity(req);
    const id = integrationId(url);
    const integration = await getIntegration(auth.orgId, id);
    if (!integration) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Integration was not found.', { retryable: false });
    const config = providerConfig(integration.provider);
    let remoteRevoked = false;
    if (config.revokeUrl) {
      const refreshToken = await getIntegrationSecret(auth.orgId, id, 'refresh_token');
      const accessToken = refreshToken ? null : await getIntegrationSecret(auth.orgId, id, 'access_token');
      const token = refreshToken ?? accessToken;
      if (token) {
        await revokeOAuthToken({
          revokeUrl: config.revokeUrl, clientId: config.clientId,
          clientSecret: config.clientSecret, tokenAuthMethod: config.tokenAuthMethod,
        }, token, refreshToken ? 'refresh_token' : 'access_token');
        remoteRevoked = true;
      }
    }
    const result = await disconnectIntegration(auth.orgId, id);
    if (!result.disconnected) throw new AppError(502, 'INTEGRATION_DISCONNECT_FAILED', 'Local integration credentials could not be removed.', { retryable: true });
    return json({ ok: true, integrationId: id, status: 'disconnected', remoteRevoked,
      message: remoteRevoked ? 'Provider token revoked and local credentials removed.' : 'Local credentials removed. Provider does not expose a configured revocation endpoint.' });
  },
});

/** Scheduled server-to-server sweep. Internal keys are bound to exactly one organization. */
export const refreshDueOAuthHandler = createHandler({
  name: 'integrations.oauth.refresh_due', methods: ['POST'], auth: 'none',
  async handle({ req, log }) {
    const auth = await identity(req);
    if (auth.source !== 'internal_key') throw unauthorized('An organization-scoped internal credential is required for scheduled token refresh.');
    const rows = await listIntegrations(auth.orgId, log);
    const configs = providerConfigs();
    const now = Date.now();
    const due = rows.filter(row => {
      if (row.status !== 'connected') return false;
      const oauth = row.config?.oauth;
      if (!oauth || typeof oauth !== 'object' || Array.isArray(oauth)) return false;
      const expiresAt = Date.parse(String((oauth as Record<string, unknown>).expires_at ?? ''));
      return Number.isFinite(expiresAt) && expiresAt <= now + 10 * 60 * 1000;
    });
    const results: Array<{ integrationId: string; status: string; code?: string }> = [];
    for (const integration of due) {
      try {
        const config = configs[integration.provider];
        if (!config || !config.refreshUrl || typeof config.clientId !== 'string' ||
            typeof config.clientSecret !== 'string' || typeof config.redirectUri !== 'string') {
          results.push({ integrationId: integration.id, status: 'skipped', code: 'OAUTH_REFRESH_UNSUPPORTED' });
          continue;
        }
        const refreshToken = await getIntegrationSecret(auth.orgId, integration.id, 'refresh_token');
        if (!refreshToken) {
          await setIntegrationStatus(auth.orgId, integration.id, 'error');
          results.push({ integrationId: integration.id, status: 'reauth_required', code: 'OAUTH_REAUTH_REQUIRED' });
          continue;
        }
        const tokens = await refreshOAuthAccessToken({
          tokenUrl: config.refreshUrl, refreshUrl: config.refreshUrl, clientId: config.clientId,
          clientSecret: config.clientSecret, redirectUri: config.redirectUri, tokenAuthMethod: config.tokenAuthMethod,
        }, refreshToken);
        const context = { organizationId: auth.orgId, integrationId: integration.id };
        const secrets = [{ type: 'access_token', ...await encryptIntegrationSecret(tokens.accessToken, { ...context, secretType: 'access_token' }) }];
        // Keep the previous refresh token unless the provider explicitly rotates it.
        const nextRefreshToken = tokens.refreshToken ?? refreshToken;
        secrets.push({ type: 'refresh_token', ...await encryptIntegrationSecret(nextRefreshToken, { ...context, secretType: 'refresh_token' }) });
        const safeConfig = sanitizeIntegrationConfig(integration.config);
        const previousOAuth = safeConfig.oauth && typeof safeConfig.oauth === 'object' && !Array.isArray(safeConfig.oauth)
          ? safeConfig.oauth as Record<string, unknown> : {};
        const updated = await updateIntegration(auth.orgId, integration.id, {
          config: { ...safeConfig, oauth: {
            ...previousOAuth, token_type: tokens.tokenType,
            expires_at: tokens.expiresAt ?? previousOAuth.expires_at ?? null,
            scope: tokens.scope ?? previousOAuth.scope ?? null,
            refreshed_at: new Date().toISOString(),
          } }, secrets,
        });
        if (!updated || updated.id !== integration.id) throw new AppError(502, 'OAUTH_TOKEN_STORAGE_FAILED', 'Refreshed credentials could not be stored.', { retryable: true });
        await setIntegrationStatus(auth.orgId, integration.id, 'connected');
        results.push({ integrationId: integration.id, status: 'refreshed' });
      } catch (error) {
        const code = error instanceof AppError ? error.code : 'OAUTH_REFRESH_FAILED';
        if (code === 'OAUTH_REAUTH_REQUIRED') await setIntegrationStatus(auth.orgId, integration.id, 'error').catch(() => undefined);
        results.push({ integrationId: integration.id, status: 'failed', code });
      }
    }
    return { body: { scanned: rows.length, due: due.length, results } };
  },
});
