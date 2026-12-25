import { AppState } from 'react-native';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { randomBytes } from '@/crypto/random';
import * as biometric from './biometric';
import * as storage from './secure-storage';

/**
 * «قفل المحادثة»: which chats are locked is on the account (so their
 * notifications say nothing on every device); how they open is on this phone:
 * the fingerprint / face, a secret code, or either of the two.
 */
export interface LockConfig {
  bio: boolean;
  salt?: string;
  hash?: string;
  /** Wrong codes in a row, and until when it waits. */
  fails: number;
  until: number;
}

const FREE_TRIES = 5;
const MAX_WAIT_MS = 15 * 60_000;
/** A photo picker and the like may cover the app this long without locking. */
const OUTSIDE_MS = 5 * 60_000;

const keyOf = (userId: string) => `kayf.chatlock.${userId}`;
const hashOf = (code: string, salt: Uint8Array) =>
  scryptAsync(new TextEncoder().encode(code.normalize('NFKC')), salt, { N: 2 ** 14, r: 8, p: 1, dkLen: 32 });

export async function readLock(userId: string): Promise<LockConfig | null> {
  try {
    const raw = await storage.getItem(keyOf(userId));
    return raw ? (JSON.parse(raw) as LockConfig) : null;
  } catch {
    return null;
  }
}

const write = (userId: string, c: LockConfig) => storage.setItem(keyOf(userId), JSON.stringify(c));

export async function setLock(userId: string, how: { bio: boolean; code?: string }) {
  const salt = randomBytes(16);
  await write(userId, {
    bio: how.bio,
    ...(how.code ? { salt: bytesToHex(salt), hash: bytesToHex(await hashOf(how.code, salt)) } : {}),
    fails: 0,
    until: 0,
  });
}

export type CodeAnswer = { right: true } | { right: false; waitMs: number };

/** After five wrong codes: 30 seconds, then twice as long each time. */
export async function checkCode(userId: string, code: string): Promise<CodeAnswer> {
  const c = await readLock(userId);
  if (!c?.hash || !c.salt) return { right: false, waitMs: 0 };
  const left = c.until - Date.now();
  // (A clock moved back can't make it longer than one wait.)
  if (left > 0) return { right: false, waitMs: Math.min(left, MAX_WAIT_MS) };
  const given = bytesToHex(await hashOf(code, hexToBytes(c.salt)));
  if (given === c.hash) {
    if (c.fails) await write(userId, { ...c, fails: 0, until: 0 });
    return { right: true };
  }
  const fails = c.fails + 1;
  const waitMs = fails < FREE_TRIES ? 0 : Math.min(MAX_WAIT_MS, 30_000 * 2 ** (fails - FREE_TRIES));
  await write(userId, { ...c, fails, until: waitMs ? Date.now() + waitMs : 0 });
  return { right: false, waitMs };
}

export const checkBiometric = () => biometric.authenticate('افتح المحادثة المقفلة');

// ---------------------------------------------------------------- open or not, now

let open = false;
let outside = 0;
let leftAt = 0;
const screens = new Set<object>();
const listeners = new Set<() => void>();
const set = (v: boolean) => {
  if (open === v) return;
  open = v;
  listeners.forEach((fn) => fn());
};

export const chatLock = {
  isOpen: () => open,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
  unlock: () => set(true),
  lock: () => set(false),
  /** A locked chat (or their list) is on the screen; the last one to close locks. */
  enter() {
    const me = {};
    screens.add(me);
    return () => {
      screens.delete(me);
      setTimeout(() => !screens.size && set(false), 400);
    };
  },
  /** Choosing a photo, a file, a contact…: another app is in front for a moment. */
  async away<T>(run: () => Promise<T>): Promise<T> {
    outside += 1;
    try {
      return await run();
    } finally {
      setTimeout(() => (outside -= 1), 1500);
    }
  },
};

AppState.addEventListener('change', (s) => {
  if (s === 'background') {
    leftAt = Date.now();
    if (!outside) set(false);
  } else if (s === 'active') {
    if (leftAt && Date.now() - leftAt > OUTSIDE_MS) set(false);
    leftAt = 0;
  }
});
