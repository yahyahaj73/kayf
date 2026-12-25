import { fromBase64, toBase64 } from '@/crypto/random';

/** Attachment encryption in the browser: WebCrypto AES-256-GCM (same format as crypt.ts). */
export async function encryptFile(plain: Uint8Array) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain as BufferSource));
  return { cipher, key: toBase64(raw), iv: toBase64(iv) };
}

export async function decryptFile(cipher: Uint8Array, key: string, iv: string) {
  const k = await crypto.subtle.importKey('raw', fromBase64(key) as BufferSource, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) as BufferSource }, k, cipher as BufferSource),
  );
}
