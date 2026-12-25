import { sha256 } from '@noble/hashes/sha2.js';

/** The 60-digit safety code two friends compare (same on both phones). */
export function safetyCode(myIdentityKey: string, theirIdentityKey: string): string {
  // SHA-256 of both public identity keys (sorted), shown as 12 groups of 5 digits.
  const keys = [myIdentityKey, theirIdentityKey].sort().join('|');
  let out = '';
  for (let round = 0; out.length < 60; round += 1) {
    const h = sha256(new TextEncoder().encode(`kayf-safety-v1|${round}|${keys}`));
    for (let i = 0; i + 4 <= h.length && out.length < 60; i += 4) {
      const n = ((h[i]! << 24) | (h[i + 1]! << 16) | (h[i + 2]! << 8) | h[i + 3]!) >>> 0;
      out += String(n % 100000).padStart(5, '0');
    }
  }
  return out.replace(/(\d{5})/g, '$1 ').trim();
}
