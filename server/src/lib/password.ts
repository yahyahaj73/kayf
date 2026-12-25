import argon2 from "argon2";
import { randomInt } from "crypto";

/**
 * argon2id with OWASP-recommended parameters (64 MiB memory, 3 passes).
 * Hashes are salted automatically and cannot be reversed — nobody, including
 * the owner, can read a user's password.
 */
const HASH_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, HASH_OPTIONS);
}

export async function verifyPassword(
  hash: string,
  plain: string,
): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

/**
 * A precomputed hash used when the username does not exist, so a login for an
 * unknown user takes as long as one for a real user (prevents user discovery
 * by timing).
 */
let dummyHash: Promise<string> | null = null;
export function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = hashPassword("dummy-password-for-timing");
  return dummyHash;
}

/** Readable temporary password, e.g. "Kp7m-Wx3q-Rt9z". No ambiguous characters. */
export function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const group = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join(
      "",
    );
  return `${group()}-${group()}-${group()}`;
}
