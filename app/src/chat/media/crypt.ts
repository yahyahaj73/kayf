import { gcm } from '@noble/ciphers/aes.js';
import { fromBase64, randomBytes, toBase64 } from '@/crypto/random';

/**
 * Attachment encryption: AES-256-GCM with a fresh random key per file. The
 * key travels only inside the end-to-end encrypted message.
 * (Web: crypt.web.ts uses the browser's WebCrypto, same format.)
 */
export async function encryptFile(plain: Uint8Array) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  return { cipher: gcm(key, iv).encrypt(plain), key: toBase64(key), iv: toBase64(iv) };
}

/** Throws if the file was changed (GCM authentication). */
export async function decryptFile(cipher: Uint8Array, key: string, iv: string) {
  return gcm(fromBase64(key), fromBase64(iv)).decrypt(cipher);
}
