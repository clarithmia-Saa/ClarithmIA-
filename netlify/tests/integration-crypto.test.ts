import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { decryptIntegrationSecret, encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { setEnv } from './helpers.ts';

let restore: () => void = () => {};
beforeEach(() => { restore = setEnv({ INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }); });
afterEach(() => restore());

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
  it('fails closed when the encryption key is missing', async () => {
    const restoreMissing = setEnv({ INTEGRATION_ENCRYPTION_KEY: undefined });
    try { await assert.rejects(() => encryptIntegrationSecret('token'), (error: any) => error.code === 'CONFIG_MISSING'); }
    finally { restoreMissing(); }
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
});
