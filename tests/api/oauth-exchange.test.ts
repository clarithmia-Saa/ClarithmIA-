import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exchangeOAuthAuthorizationCode } from '../../server/lib/oauth-exchange.ts';

const config = {
  tokenUrl: 'https://provider.example.test/oauth/token',
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://app.example.test/api/integrations/oauth/callback/youtube',
};
const verifier = 'v'.repeat(43);

describe('OAuth authorization code exchange', () => {
  it('exchanges code using PKCE and stores only normalized token fields in the result', async () => {
    let received: RequestInit | undefined;
    const result = await exchangeOAuthAuthorizationCode(config, { code: 'authorization-code', codeVerifier: verifier }, async (_input, init) => {
      received = init;
      return new Response(JSON.stringify({
        access_token: 'access-token-value', refresh_token: 'refresh-token-value',
        token_type: 'Bearer', expires_in: 3600, scope: 'read write',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const body = new URLSearchParams(String(received?.body));
    assert.equal(body.get('grant_type'), 'authorization_code');
    assert.equal(body.get('code'), 'authorization-code');
    assert.equal(body.get('code_verifier'), verifier);
    assert.equal(body.get('redirect_uri'), config.redirectUri);
    assert.equal(result.accessToken, 'access-token-value');
    assert.equal(result.refreshToken, 'refresh-token-value');
    assert.equal(result.tokenType, 'Bearer');
    assert.equal(result.scope, 'read write');
    assert.ok(result.expiresAt);
  });

  it('supports client_secret_basic without putting the client secret in the body', async () => {
    let received: RequestInit | undefined;
    await exchangeOAuthAuthorizationCode({ ...config, tokenAuthMethod: 'client_secret_basic' }, {
      code: 'authorization-code', codeVerifier: verifier,
    }, async (_input, init) => {
      received = init;
      return new Response(JSON.stringify({ access_token: 'access' }), { status: 200 });
    });
    assert.match(new Headers(received?.headers).get('authorization') ?? '', /^Basic /);
    const body = new URLSearchParams(String(received?.body));
    assert.equal(body.has('client_secret'), false);
    assert.equal(body.has('client_id'), false);
  });

  it('rejects invalid provider token responses and insecure endpoints', async () => {
    await assert.rejects(() => exchangeOAuthAuthorizationCode(config, {
      code: 'authorization-code', codeVerifier: verifier,
    }, async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })), /rejected/);
    await assert.rejects(() => exchangeOAuthAuthorizationCode({ ...config, tokenUrl: 'http://provider.example.test/token' }, {
      code: 'authorization-code', codeVerifier: verifier,
    }, async () => new Response('{}')), /HTTPS/);
  });
});
