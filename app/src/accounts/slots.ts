import * as storage from '@/security/secure-storage';
import { tappedAccount } from './tapped';

/**
 * Up to two accounts on one phone. Each has its own place («slot») in the
 * secure storage; one is open. Changing the account restarts the app's
 * JavaScript, so nothing of one account can end up in the other.
 */
export type Slot = 0 | 1;

const ACTIVE = 'devchat.active';
/** One start only: show the sign-in screen for the second account. */
const ADDING = 'devchat.adding';
const REFRESH = 'devchat.refreshToken';
const USER = 'devchat.user';

export const refreshKey = (s: Slot) => (s ? `${REFRESH}.2` : REFRESH);
export const userKey = (s: Slot) => (s ? `${USER}.2` : USER);
export const otherSlot = (s: Slot): Slot => (s ? 0 : 1);

export interface OpenSlot {
  slot: Slot;
  /** Opened to sign in with a second account. */
  adding: boolean;
}

async function idIn(s: Slot): Promise<string | null> {
  if (!(await storage.getItem(refreshKey(s)))) return null;
  try {
    return (JSON.parse((await storage.getItem(userKey(s))) ?? '{}') as { id?: string }).id ?? '';
  } catch {
    return '';
  }
}

async function decide(): Promise<OpenSlot> {
  const slot: Slot = (await storage.getItem(ACTIVE)) === '1' ? 1 : 0;
  const other = await idIn(otherSlot(slot));
  if ((await storage.getItem(ADDING)) === '1') {
    await storage.removeItem(ADDING);
    if (other !== null) return { slot, adding: true };
  }
  if (other === null) return { slot, adding: false };
  // Signed out here, or a notification / call for the other account opened the app.
  const wanted = await tappedAccount();
  if ((await idIn(slot)) === null || (wanted && wanted === other)) {
    await storage.setItem(ACTIVE, String(otherSlot(slot)));
    return { slot: otherSlot(slot), adding: false };
  }
  return { slot, adding: false };
}

let opened: Promise<OpenSlot> | null = null;
/** Which account this start is for (decided once). */
export const openSlot = () => (opened ??= decide());

/** The next start opens `s`. */
export async function openNext(s: Slot, adding = false) {
  await storage.setItem(ACTIVE, String(s));
  if (adding) await storage.setItem(ADDING, '1');
}
