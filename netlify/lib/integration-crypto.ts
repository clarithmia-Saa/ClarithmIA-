import { configError } from './errors.ts';
import { optionalEnv } from './env.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const KEY_VERSION = 1;

function decodeBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY must be base64 encoded.');
  }
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function encryptionKey(): Promise<CryptoKey> {
  const raw = optionalEnv('INTEGRATION_ENCRYPTION_KEY');
  if (!raw) throw configError('INTEGRATION_ENCRYPTION_KEY');
  const bytes = decodeBase64(raw);
  if (bytes.length !== 32) throw new Error('INTEGRATION_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export async function encryptIntegrationSecret(plaintext: string): Promise<{ ciphertext: string; keyVersion: number }> {
  if (!plaintext || plaintext.length > 16384) throw new Error('Integration secret is empty or exceeds the allowed size.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(), encoder.encode(plaintext));
  return { ciphertext: `v${KEY_VERSION}.${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`, keyVersion: KEY_VERSION };
}
export async function decryptIntegrationSecret(ciphertext: string, keyVersion: number): Promise<string> {
  if (keyVersion !== KEY_VERSION) throw new Error('Unsupported integration secret key version.');
  const parts = ciphertext.split('.');
  if (parts.length !== 3 || parts[0] !== `v${KEY_VERSION}`) throw new Error('Stored integration secret has an invalid envelope.');
  const iv = decodeBase64(parts[1]!);
  const data = decodeBase64(parts[2]!);
  if (iv.length !== 12 || data.length < 17) throw new Error('Stored integration secret has invalid encrypted data.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await encryptionKey(), data);
  return decoder.decode(plain);
}
