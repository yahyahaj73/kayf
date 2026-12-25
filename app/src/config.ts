import { Platform } from 'react-native';

/**
 * Where the API lives.
 * - Web/PWA served by the same server: leave EXPO_PUBLIC_API_URL empty and
 *   requests go to the same origin ("/api/...").
 * - Native apps, or a web app on another domain: set the full https:// URL.
 */
const raw = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/$/, '');

/**
 * Offline demo build: the app talks to a small backend inside itself instead
 * of a server. Only for trying the app on one phone. Set EXPO_PUBLIC_DEMO=1.
 */
export const DEMO = process.env.EXPO_PUBLIC_DEMO === '1';

const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(raw);

if (!raw && Platform.OS !== 'web' && !DEMO) {
  throw new Error('EXPO_PUBLIC_API_URL is required for the iOS/Android app');
}
if (raw && !__DEV__ && !raw.startsWith('https://') && !isLocal) {
  // Refuse to send passwords over plain HTTP in a release build.
  throw new Error('EXPO_PUBLIC_API_URL must use https:// in production builds');
}

export const API_URL = raw;

/** Re-lock the app after it has been in the background this long. */
export const AUTO_LOCK_AFTER_MS = 30_000;
