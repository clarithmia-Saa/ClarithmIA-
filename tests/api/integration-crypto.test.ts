import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { decryptIntegrationSecret, encryptIntegrationSecret, rotateIntegrationSecret, type IntegrationSecretContext } from '../../server/lib/integration-crypto.ts';
import { setEnv } from './helpers.ts';

let restore: () => void = () => {};
beforeEach(() => { restore = setEnv({ INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), INTEGRATION_ENCRYPTION_KEY_VERSION: '1' }); });
afterEach(() => restore());

const context: IntegrationSecretContext = { organizationId: 'org-a', integrationId: '123e4567-e89b-42d3-a456-426614174001', secretType: 'access_token' };
describe('integration secret encryption', () => {
  it('encrypts and decrypts with AES-GCM', async () => {
    const encrypted = await encryptIntegrationSecret('private-token');
    assert.notEqual(encrypted.ciphertext, 'private-token');
    assert.equal(encrypted.keyVersion, 1);
    assert.equal(await decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion), 'private-token');
  });
  it('uses a fresh IV for every encryption', async () => {
    const a = await encryptIntegrationSecret('same-token');
    const b = await encryptIntegrationSecret('same-token');
    assert.notEqual(a.ciphertext, b.ciphertext);
  });
  it('fails closed when the active encryption key is missing', async () => {
    const restoreMissing = setEnv({ INTEGRATION_ENCRYPTION_KEY: undefined, INTEGRATION_ENCRYPTION_KEY_V1: undefined });
    try { await assert.rejects(() => encryptIntegrationSecret('token'), (error: any) => error.code === 'CONFIG_MISSING'); }
    finally { restoreMissing(); }
  });
  it('decrypts old versions and re-encrypts with the active key during rotation', async () => {
    const old = await encryptIntegrationSecret('rotating-secret');
    const restoreV2 = setEnv({
      INTEGRATION_ENCRYPTION_KEY_VERSION: '2',
      INTEGRATION_ENCRYPTION_KEY_V2: Buffer.alloc(32, 8).toString('base64'),
    });
    try {
      const rotated = await rotateIntegrationSecret(old.ciphertext, old.keyVersion, context);
      assert.equal(rotated.keyVersion, 2);
      assert.match(rotated.ciphertext, /^v2\./);
      assert.equal(await decryptIntegrationSecret(rotated.ciphertext, rotated.keyVersion, context), 'rotating-secret');
      assert.equal(await decryptIntegrationSecret(old.ciphertext, old.keyVersion), 'rotating-secret');
    } finally { restoreV2(); }
  });
  it('rejects unsupported key versions and tampered ciphertext', async () => {
    const encrypted = await encryptIntegrationSecret('private-token');
    await assert.rejects(() => decryptIntegrationSecret(encrypted.ciphertext, 2));
    const tampered = encrypted.ciphertext.slice(0, -2) + 'AA';
    await assert.rejects(() => decryptIntegrationSecret(tampered, 1));
  });
  it('rejects oversized or empty secrets', async () => {
    await assert.rejects(() => encryptIntegrationSecret(''));
    await assert.rejects(() => encryptIntegrationSecret('x'.repeat(16385)));
  });
  it('binds ciphertext to organization, integration and secret type', async () => {
    const encrypted = await encryptIntegrationSecret('bound-secret', context);
    assert.match(encrypted.ciphertext, /^v1\.a1\./);
    assert.equal(await decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, context), 'bound-secret');
    await assert.rejects(() => decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, { ...context, organizationId: 'org-b' }));
    await assert.rejects(() => decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, { ...context, integrationId: '123e4567-e89b-42d3-a456-426614174002' }));
    await assert.rejects(() => decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, { ...context, secretType: 'refresh_token' }));
  });
  it('upgrades legacy envelopes to AAD-bound envelopes', async () => {
    const legacy = await encryptIntegrationSecret('legacy-secret');
    const upgraded = await rotateIntegrationSecret(legacy.ciphertext, legacy.keyVersion, context);
    assert.match(upgraded.ciphertext, /^v1\.a1\./);
    assert.equal(await decryptIntegrationSecret(upgraded.ciphertext, upgraded.keyVersion, context), 'legacy-secret');
  });

});
