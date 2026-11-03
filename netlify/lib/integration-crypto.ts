import { configError } from './errors.ts';
import { optionalEnv } from './env.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
function decodeBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Integration encryption keys must be base64 encoded.');
  }
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function activeKeyVersion(): number {
  const raw = optionalEnv('INTEGRATION_ENCRYPTION_KEY_VERSION') ?? '1';
  const version = Number(raw);
  if (!Number.isSafeInteger(version) || version < 1 || version > 32767) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY_VERSION must be an integer between 1 and 32767.');
  }
  return version;
}
async function encryptionKey(version: number, usage: KeyUsage[]): Promise<CryptoKey> {
  const versioned = optionalEnv(`INTEGRATION_ENCRYPTION_KEY_V${version}`);
  const legacy = version === 1 ? optionalEnv('INTEGRATION_ENCRYPTION_KEY') : undefined;
  const raw = versioned ?? legacy;
  if (!raw) throw configError(`INTEGRATION_ENCRYPTION_KEY_V${version}`);
  const bytes = decodeBase64(raw);
  if (bytes.length !== 32) throw new Error(`INTEGRATION_ENCRYPTION_KEY_V${version} must decode to exactly 32 bytes.`);
  return crypto.subtle.importKey('raw', toArrayBuffer(bytes), { name: 'AES-GCM' }, false, usage);
}
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export async function encryptIntegrationSecret(plaintext: string): Promise<{ ciphertext: string; keyVersion: number }> {
  if (!plaintext || plaintext.length > 16384) throw new Error('Integration secret is empty or exceeds the allowed size.');
  const keyVersion = activeKeyVersion();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, await encryptionKey(keyVersion, ['encrypt']), encoder.encode(plaintext));
  return { ciphertext: `v${keyVersion}.${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`, keyVersion };
}
export async function decryptIntegrationSecret(ciphertext: string, keyVersion: number): Promise<string> {
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1 || keyVersion > 32767) throw new Error('Unsupported integration secret key version.');
  const parts = ciphertext.split('.');
  if (parts.length !== 3 || parts[0] !== `v${keyVersion}`) throw new Error('Stored integration secret has an invalid envelope.');
  const iv = decodeBase64(parts[1]!);
  const data = decodeBase64(parts[2]!);
  if (iv.length !== 12 || data.length < 17) throw new Error('Stored integration secret has invalid encrypted data.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, await encryptionKey(keyVersion, ['decrypt']), toArrayBuffer(data));
  return decoder.decode(plain);
}
export async function rotateIntegrationSecret(ciphertext: string, currentVersion: number): Promise<{ ciphertext: string; keyVersion: number }> {
  const plaintext = await decryptIntegrationSecret(ciphertext, currentVersion);
  if (currentVersion === activeKeyVersion()) return { ciphertext, keyVersion: currentVersion };
  return encryptIntegrationSecret(plaintext);
}
