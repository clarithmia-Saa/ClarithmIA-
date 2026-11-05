import { configError } from './errors.ts';
import { optionalEnv } from './env.ts';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
export interface IntegrationSecretContext { organizationId: string; integrationId: string; secretType: string; }
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer { const copy = new Uint8Array(bytes.byteLength); copy.set(bytes); return copy.buffer; }
function decodeBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Integration encryption keys must be base64 encoded.');
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
function activeKeyVersion(): number {
  const version = Number(optionalEnv('INTEGRATION_ENCRYPTION_KEY_VERSION') ?? '1');
  if (!Number.isSafeInteger(version) || version < 1 || version > 32767) throw new Error('INTEGRATION_ENCRYPTION_KEY_VERSION must be an integer between 1 and 32767.');
  return version;
}
async function encryptionKey(version: number, usage: KeyUsage[]): Promise<CryptoKey> {
  const raw = optionalEnv(`INTEGRATION_ENCRYPTION_KEY_V${version}`) ?? (version === 1 ? optionalEnv('INTEGRATION_ENCRYPTION_KEY') : undefined);
  if (!raw) throw configError(`INTEGRATION_ENCRYPTION_KEY_V${version}`);
  const bytes = decodeBase64(raw);
  if (bytes.length !== 32) throw new Error(`INTEGRATION_ENCRYPTION_KEY_V${version} must decode to exactly 32 bytes.`);
  return crypto.subtle.importKey('raw', toArrayBuffer(bytes), { name: 'AES-GCM' }, false, usage);
}
function toBase64(bytes: Uint8Array): string { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function contextData(context: IntegrationSecretContext): Uint8Array {
  if (!context.organizationId || !context.integrationId || !/^[a-z][a-z0-9_]{0,63}$/.test(context.secretType)) throw new Error('Integration secret encryption context is invalid.');
  return encoder.encode(JSON.stringify(['clarithmia.integration-secret', 1, context.organizationId, context.integrationId, context.secretType]));
}
export async function encryptIntegrationSecret(plaintext: string, context?: IntegrationSecretContext): Promise<{ ciphertext: string; keyVersion: number }> {
  if (!plaintext || plaintext.length > 16384) throw new Error('Integration secret is empty or exceeds the allowed size.');
  const keyVersion = activeKeyVersion();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = context ? toArrayBuffer(contextData(context)) : undefined;
  const algorithm: AesGcmParams = { name: 'AES-GCM', iv: toArrayBuffer(iv), ...(additionalData ? { additionalData } : {}) };
  const encrypted = await crypto.subtle.encrypt(algorithm, await encryptionKey(keyVersion, ['encrypt']), encoder.encode(plaintext));
  return { ciphertext: context ? `v${keyVersion}.a1.${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}` : `v${keyVersion}.${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`, keyVersion };
}
export async function decryptIntegrationSecret(ciphertext: string, keyVersion: number, context?: IntegrationSecretContext): Promise<string> {
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1 || keyVersion > 32767) throw new Error('Unsupported integration secret key version.');
  const parts = ciphertext.split('.');
  const contextBound = parts.length === 4 && parts[1] === 'a1';
  const legacy = parts.length === 3 && parts[0] === `v${keyVersion}`;
  if ((!contextBound && !legacy) || parts[0] !== `v${keyVersion}`) throw new Error('Stored integration secret has an invalid envelope.');
  if (contextBound && !context) throw new Error('Integration secret context is required.');
  const iv = decodeBase64(contextBound ? parts[2]! : parts[1]!);
  const data = decodeBase64(contextBound ? parts[3]! : parts[2]!);
  if (iv.length !== 12 || data.length < 17) throw new Error('Stored integration secret has invalid encrypted data.');
  const additionalData = contextBound ? toArrayBuffer(contextData(context!)) : undefined;
  const algorithm: AesGcmParams = { name: 'AES-GCM', iv: toArrayBuffer(iv), ...(additionalData ? { additionalData } : {}) };
  return decoder.decode(await crypto.subtle.decrypt(algorithm, await encryptionKey(keyVersion, ['decrypt']), toArrayBuffer(data)));
}
export async function rotateIntegrationSecret(ciphertext: string, currentVersion: number, context: IntegrationSecretContext): Promise<{ ciphertext: string; keyVersion: number }> {
  const parts = ciphertext.split('.');
  const plaintext = await decryptIntegrationSecret(ciphertext, currentVersion, context);
  if (parts.length === 4 && parts[1] === 'a1' && currentVersion === activeKeyVersion()) return { ciphertext, keyVersion: currentVersion };
  return encryptIntegrationSecret(plaintext, context);
}
