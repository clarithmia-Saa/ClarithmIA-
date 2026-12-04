import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createOAuthAuthorizationRequest, createPkcePair } from '../../server/lib/oauth-core.ts';

describe('OAuth protocol foundation', () => {
  it('creates a valid PKCE S256 pair with verifier/challenge separation', async () => {
    const first = await createPkcePair();
    const second = await createPkcePair();
    assert.match(first.verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.match(first.challenge, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(first.verifier, first.challenge);
    assert.notEqual(first.verifier, second.verifier);
    assert.notEqual(first.challenge, second.challenge);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(first.verifier));
    const expected = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/=/g, '').replaceAll('+', '-').replaceAll('/', '_');
    assert.equal(first.challenge, expected);
  });

  it('builds an authorization URL with unique state and PKCE S256', async () => {
    const config = {
      authorizationUrl: 'https://accounts.example.test/oauth/authorize',
      clientId: 'clarithmia-client',
      redirectUri: 'https://app.example.test/api/integrations/oauth/callback/example',
      scopes: ['profile.read', 'feedback.read'],
      extraParams: { access_type: 'offline', prompt: 'consent' },
    };
    const first = await createOAuthAuthorizationRequest(config);
    const second = await createOAuthAuthorizationRequest(config);
    const url = new URL(first.authorizationUrl);
    assert.equal(url.searchParams.get('client_id'), config.clientId);
    assert.equal(url.searchParams.get('redirect_uri'), config.redirectUri);
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('scope'), config.scopes.join(' '));
    assert.equal(url.searchParams.get('state'), first.state);
    assert.equal(url.searchParams.get('code_challenge'), first.codeChallenge);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('prompt'), 'consent');
    assert.notEqual(first.state, second.state);
    assert.notEqual(first.codeVerifier, second.codeVerifier);
  });

  it('rejects insecure endpoints and redirect URIs', async () => {
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'http://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: ['profile.read'],
    }), /HTTPS/);
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'https://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'http://app.example.test/callback',
      scopes: ['profile.read'],
    }), /HTTPS/);
  });

  it('rejects provider overrides of security-sensitive OAuth parameters', async () => {
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'https://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: ['profile.read'],
      extraParams: { state: 'attacker-controlled' },
    }), /reserved field/);
  });

  it('rejects empty scopes and URLs containing credentials', async () => {
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'https://user:pass@provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: ['profile.read'],
    }), /credentials/);
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'https://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: [],
    }), /scopes/);
  });
  it('uses a caller-supplied state so the exact value can be persisted before redirect', async () => {
    const state = 'S'.repeat(43);
    const request = await createOAuthAuthorizationRequest({
      authorizationUrl: 'https://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: ['profile.read'],
      state,
    });
    assert.equal(request.state, state);
    assert.equal(new URL(request.authorizationUrl).searchParams.get('state'), state);
  });

  it('rejects a malformed caller-supplied state', async () => {
    await assert.rejects(() => createOAuthAuthorizationRequest({
      authorizationUrl: 'https://provider.example.test/oauth',
      clientId: 'client',
      redirectUri: 'https://app.example.test/callback',
      scopes: ['profile.read'],
      state: 'not-random-enough',
    }), /256-bit/);
  });
});
