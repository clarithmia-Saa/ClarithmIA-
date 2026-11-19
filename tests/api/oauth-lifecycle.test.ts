import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { refreshOAuthAccessToken, revokeOAuthToken } from '../../server/lib/oauth-lifecycle.ts';

const config = {
  tokenUrl: 'https://provider.example.test/oauth/token',
  refreshUrl: 'https://provider.example.test/oauth/token',
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://app.example.test/callback',
};
describe('OAuth token lifecycle', () => {
  it('refreshes access token and returns a rotated refresh token', async () => {
    let request: RequestInit | undefined;
    const result = await refreshOAuthAccessToken(config, 'old-refresh-token', async (_input, init) => {
      request = init;
      return new Response(JSON.stringify({
        access_token: 'new-access-token', refresh_token: 'new-refresh-token',
        token_type: 'Bearer', expires_in: 1800, scope: 'read',
      }), { status: 200 });
    });
    const body = new URLSearchParams(String(request?.body));
    assert.equal(body.get('grant_type'), 'refresh_token');
    assert.equal(body.get('refresh_token'), 'old-refresh-token');
    assert.equal(body.get('client_id'), 'client-id');
    assert.equal(result.accessToken, 'new-access-token');
    assert.equal(result.refreshToken, 'new-refresh-token');
    assert.ok(result.expiresAt);
  });

  it('uses confidential-client Basic authentication for X refresh without a body client_id', async () => {
    let request: RequestInit | undefined;
    await refreshOAuthAccessToken({ ...config, tokenAuthMethod: 'client_secret_basic' }, 'x-refresh-token', async (_input, init) => {
      request = init;
      return new Response(JSON.stringify({ access_token: 'new-access', refresh_token: 'rotated-refresh', expires_in: 7200 }), { status: 200 });
    });
    const body = new URLSearchParams(String(request?.body));
    assert.equal(body.get('grant_type'), 'refresh_token');
    assert.equal(body.get('refresh_token'), 'x-refresh-token');
    assert.equal(body.has('client_id'), false);
    assert.equal(body.has('client_secret'), false);
    assert.match(new Headers(request?.headers).get('authorization') ?? '', /^Basic /);
  });
  it('signals that the user must reconnect after invalid_grant', async () => {
    await assert.rejects(() => refreshOAuthAccessToken(config, 'expired-refresh-token',
      async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error &&
        (error as { code: string }).code === 'OAUTH_REAUTH_REQUIRED'));
  });
  it('revokes refresh tokens and uses HTTP Basic when configured', async () => {
    let request: RequestInit | undefined;
    await revokeOAuthToken({
      revokeUrl: 'https://provider.example.test/oauth/revoke',
      clientId: 'client-id', clientSecret: 'client-secret', tokenAuthMethod: 'client_secret_basic',
    }, 'refresh-token', 'refresh_token', async (_input, init) => {
      request = init;
      return new Response(null, { status: 200 });
    });
    assert.match(new Headers(request?.headers).get('authorization') ?? '', /^Basic /);
    const body = new URLSearchParams(String(request?.body));
    assert.equal(body.get('token'), 'refresh-token');
    assert.equal(body.get('token_type_hint'), 'refresh_token');
    assert.equal(body.has('client_secret'), false);
  });
  it('rejects insecure revocation endpoints and failed revocation', async () => {
    await assert.rejects(() => revokeOAuthToken({
      revokeUrl: 'http://provider.example.test/revoke', clientId: 'id', clientSecret: 'secret',
    }, 'token'), /HTTPS/);
    await assert.rejects(() => revokeOAuthToken({
      revokeUrl: 'https://provider.example.test/revoke', clientId: 'id', clientSecret: 'secret',
    }, 'token', 'access_token', async () => new Response(null, { status: 503 })), /rejected/);
  });
});
