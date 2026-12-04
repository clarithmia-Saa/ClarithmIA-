import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { consumeOAuthState, createOAuthState, hashOAuthState, type OAuthStateRecord, type OAuthStateStore } from '../../server/lib/oauth-state.ts';

const ORG = 'org_test_123';
const USER = '123e4567-e89b-42d3-a456-426614174001';
const VERIFIER = 'a'.repeat(43);
function memoryStore(): OAuthStateStore {
  const rows = new Map<string, OAuthStateRecord>();
  return {
    async insert(record) { if (rows.has(record.stateHash)) throw new Error('duplicate'); rows.set(record.stateHash, record); },
    async consume(hash, provider) {
      const row = rows.get(hash);
      if (!row || row.provider !== provider) return null;
      rows.delete(hash);
      return row;
    },
  };
}
describe('OAuth state manager', () => {
  it('stores only a hash and binds the transaction to tenant, user, provider and PKCE', async () => {
    const store = memoryStore();
    let inserted: OAuthStateRecord | undefined;
    const wrapped: OAuthStateStore = {
      async insert(record) { inserted = record; await store.insert(record); },
      consume: (hash, provider) => store.consume(hash, provider),
    };
    const result = await createOAuthState({
      organizationId: ORG, userId: USER, provider: 'youtube',
      redirectUri: 'https://app.example.test/api/integrations/oauth/callback/youtube',
      codeVerifier: VERIFIER, integrationId: '123e4567-e89b-42d3-a456-426614174002',
    }, wrapped, 1_800_000_000_000);
    assert.match(result.state, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(inserted?.stateHash, await hashOAuthState(result.state));
    assert.notEqual(inserted?.stateHash, result.state);
    assert.equal(inserted?.organizationId, ORG);
    assert.equal(inserted?.userId, USER);
    assert.equal(inserted?.codeVerifier, VERIFIER);
    assert.equal(Date.parse(result.expiresAt), 1_800_000_600_000);
  });
  it('persists the exact state supplied by the authorization builder', async () => {
    const store = memoryStore();
    const supplied = 'Q'.repeat(43);
    const created = await createOAuthState({
      organizationId: ORG, userId: USER, provider: 'youtube',
      redirectUri: 'https://app.example.test/callback', codeVerifier: VERIFIER, state: supplied,
    }, store);
    assert.equal(created.state, supplied);
    assert.equal((await consumeOAuthState(supplied, 'youtube', store)).provider, 'youtube');
  });
  it('consumes a valid state once and rejects replay', async () => {
    const store = memoryStore();
    const created = await createOAuthState({ organizationId: ORG, userId: USER, provider: 'x', redirectUri: 'https://app.example.test/callback', codeVerifier: VERIFIER }, store, 1_800_000_000_000);
    const consumed = await consumeOAuthState(created.state, 'x', store, 1_800_000_001_000);
    assert.equal(consumed.organizationId, ORG);
    assert.equal(consumed.userId, USER);
    assert.equal(consumed.codeVerifier, VERIFIER);
    await assert.rejects(() => consumeOAuthState(created.state, 'x', store, 1_800_000_002_000), /invalid or expired/);
  });
  it('does not consume a state under a different provider', async () => {
    const store = memoryStore();
    const created = await createOAuthState({ organizationId: ORG, userId: USER, provider: 'youtube', redirectUri: 'https://app.example.test/callback', codeVerifier: VERIFIER }, store);
    await assert.rejects(() => consumeOAuthState(created.state, 'x', store), /invalid or expired/);
    assert.equal((await consumeOAuthState(created.state, 'youtube', store)).provider, 'youtube');
  });
  it('rejects expired state, invalid verifier, unsafe redirect and excessive lifetime', async () => {
    const store = memoryStore();
    const created = await createOAuthState({ organizationId: ORG, userId: USER, provider: 'youtube', redirectUri: 'https://app.example.test/callback', codeVerifier: VERIFIER }, store, 1_800_000_000_000);
    await assert.rejects(() => consumeOAuthState(created.state, 'youtube', store, 1_800_000_601_000), /invalid or expired/);
    await assert.rejects(() => createOAuthState({ organizationId: ORG, userId: USER, provider: 'youtube', redirectUri: 'http://app.test/callback', codeVerifier: VERIFIER }, store));
    await assert.rejects(() => createOAuthState({ organizationId: ORG, userId: USER, provider: 'youtube', redirectUri: 'https://app.test/callback', codeVerifier: 'bad' }, store));
    await assert.rejects(() => createOAuthState({ organizationId: ORG, userId: USER, provider: 'youtube', redirectUri: 'https://app.test/callback', codeVerifier: VERIFIER, ttlSeconds: 3600 }, store));
  });
});
