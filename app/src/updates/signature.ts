import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

// @noble/ed25519 needs a synchronous SHA-512 (React Native has no WebCrypto).
ed.hashes.sha512 = sha512;

/**
 * Public half of the Ed25519 key GitHub Actions signs updates with.
 * The private key exists only in GitHub Secrets.
 */
const UPDATE_PUBLIC_KEY = ed.etc.hexToBytes('ffe7f492b98ee49dcf41b93d922a73255ab9e4092f40715001edd435366fa900');

/** Exactly what CI signs. Version and size are included so an old build can't be replayed as new. */
export function updateMessage(packageName: string, versionCode: number, sizeBytes: number, sha256: string) {
  return new TextEncoder().encode(`kayf-update-v1\n${packageName}\n${versionCode}\n${sizeBytes}\n${sha256}`);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function isValidUpdateSignature(
  signatureB64: string,
  packageName: string,
  versionCode: number,
  sizeBytes: number,
  sha256: string,
): boolean {
  try {
    const sig = base64ToBytes(signatureB64);
    if (sig.length !== 64) return false;
    // zip215: false = strict RFC 8032 verification.
    return ed.verify(sig, updateMessage(packageName, versionCode, sizeBytes, sha256), UPDATE_PUBLIC_KEY, {
      zip215: false,
    });
  } catch {
    return false;
  }
}
