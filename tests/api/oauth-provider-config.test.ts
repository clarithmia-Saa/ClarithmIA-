import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOAuthProviderConfigs } from '../../server/lib/oauth-provider-config.ts';

const googleWebClient = {
  web: {
    client_id: 'example.apps.googleusercontent.com',
    project_id: 'clarithmia-test',
    auth_uri: 'https://accounts.google.com/o/oauth2/v2/auth',
    token_uri: 'https://oauth2.googleapis.com/token',
    auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
    client_secret: 'not-a-real-secret',
    redirect_uris: ['https://preview.example.com/api/integrations/oauth/callback/youtube'],
  },
};

describe('OAuth provider configuration normalization', () => {
  it('accepts the native Google downloaded Web OAuth JSON', () => {
    const config = parseOAuthProviderConfigs(JSON.stringify(googleWebClient)).youtube;
    assert.ok(config);
    assert.equal(config.clientId, googleWebClient.web.client_id);
    assert.equal(config.clientSecret, googleWebClient.web.client_secret);
    assert.equal(config.authorizationUrl, googleWebClient.web.auth_uri);
    assert.equal(config.tokenUrl, googleWebClient.web.token_uri);
    assert.equal(config.redirectUri, googleWebClient.web.redirect_uris[0]);
    assert.deepEqual(config.scopes, ['https://www.googleapis.com/auth/youtube.force-ssl']);
    assert.equal(config.extraParams?.access_type, 'offline');
    assert.equal(config.extraParams?.prompt, 'consent');
    assert.equal(config.tokenAuthMethod, 'client_secret_post');
  });

  it('continues accepting ClarithmIA canonical provider maps', () => {
    const canonical = {
      youtube: {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: 'client-id',
        clientSecret: 'client-secret',
        redirectUri: 'https://preview.example.com/api/integrations/oauth/callback/youtube',
        scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'],
        extraParams: { access_type: 'offline' },
      },
    };
    const normalized = parseOAuthProviderConfigs(JSON.stringify(canonical)).youtube;
    assert.equal(normalized.clientId, 'client-id');
    assert.deepEqual(normalized.scopes, ['https://www.googleapis.com/auth/youtube.force-ssl']);
  });

  it('rejects Google JSON without a registered redirect URI with an actionable error', () => {
    const missingRedirect = { web: { ...googleWebClient.web, redirect_uris: [] } };
    assert.throws(
      () => parseOAuthProviderConfigs(JSON.stringify(missingRedirect)),
      (error: unknown) => error instanceof Error && error.message.includes('redirect_uris'),
    );
  });

  it('does not mistake an installed/desktop client for a web client', () => {
    assert.throws(
      () => parseOAuthProviderConfigs(JSON.stringify({ installed: googleWebClient.web })),
      (error: unknown) => error instanceof Error && error.message.includes('supported OAuth provider'),
    );
  });

  it('rejects malformed JSON without echoing its content', () => {
    assert.throws(
      () => parseOAuthProviderConfigs('{invalid secret content'),
      (error: unknown) => error instanceof Error && error.message.includes('valid JSON') && !error.message.includes('secret content'),
    );
  });
});
