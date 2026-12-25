import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Calls answered from the notification or the lock screen (kayf-call,
 * IncomingCall.kt). While the «gate» is open the app shows that call and
 * nothing else, above the phone's lock screen and the app's own lock.
 */
interface Native {
  takeAnswer(): Answered | null;
  returnAnswer(id: string, video: boolean, to: string): void;
  setAccount(id: string): void;
  isOverLock(): boolean;
  leaveLockScreen(): void;
  canFullScreen(): boolean;
  openFullScreenSettings(): void;
  addListener(event: 'onAnswer', fn: () => void): { remove(): void };
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('KayfCall') : null;

/** Tells the server to let this build draw incoming calls itself. */
export const hasNativeCalls = !!native?.takeAnswer;

export interface Answered {
  id: string;
  video: boolean;
  /** The account that was called (two accounts on one phone). */
  to?: string;
}

let answered: Answered | null = null;
let gate = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

function check() {
  try {
    const a = native?.takeAnswer?.();
    if (!a) return;
    answered = a;
    gate = true;
    emit();
  } catch {
    /* the call simply rings in the app */
  }
}

check(); // the app was started by «رد»
try {
  native?.addListener('onAnswer', check);
} catch {
  /* older native side */
}
AppState.addEventListener('change', (s) => s === 'active' && check());

/** The call to pick up as soon as it arrives. */
export const useAnswered = () =>
  useSyncExternalStore(
    subscribe,
    () => answered,
    () => null,
  );

export const useCallGate = () =>
  useSyncExternalStore(
    subscribe,
    () => gate,
    () => false,
  );

export const answeredAccount = () => answered?.to || null;

/** The answered call is for my other account: kept for after the restart. */
export function returnAnswer(a: Answered) {
  try {
    native?.returnAnswer(a.id, a.video, a.to ?? '');
  } catch {
    /* the call rings again in the app */
  }
}

/** Which account is open: only its calls are left to the open app. */
export function setCallAccount(id: string) {
  try {
    native?.setAccount(id);
  } catch {
    /* older native side */
  }
}

export function answerUsed() {
  answered = null;
  emit();
}

/** The call ended or left the screen: the phone's lock screen covers the app again. */
export function closeGate() {
  if (!gate) return;
  gate = false;
  answered = null;
  try {
    native?.leaveLockScreen();
  } catch {
    /* nothing to undo */
  }
  emit();
}

/** Android 14+: false when «إشعارات ملء الشاشة» is off for this app. */
export function canFullScreen(): boolean {
  try {
    return native?.canFullScreen?.() ?? true;
  } catch {
    return true;
  }
}

export function openFullScreenSettings() {
  try {
    native?.openFullScreenSettings();
  } catch {
    /* no such page on this phone */
  }
}
