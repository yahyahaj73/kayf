import { getStoredUser } from '@/api/client';
import { pushApi } from '@/api/endpoints';

/**
 * Web Push for the home-screen web app (iPhone 16.4+, Android browsers).
 * The browser asks for permission only after a tap on «تفعيل الإشعارات».
 * Notifications say only "رسالة جديدة من <name>".
 */
export type PushState = 'unsupported' | 'off' | 'on' | 'denied' | 'install';

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  // On iPhone, Web Push exists only once the app is added to the home screen.
  if (typeof window !== 'undefined' && isIos() && !standalone()) return 'install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'on';
  return Notification.permission === 'denied' ? 'denied' : 'off';
}

const fromB64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const toB64url = (buf: ArrayBuffer | null) =>
  buf
    ? btoa(String.fromCharCode(...new Uint8Array(buf)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    : '';

/** `ask` must come from a tap (Safari refuses the prompt otherwise). */
export async function enablePush(ask: boolean): Promise<PushState> {
  const state = await pushState();
  if (state !== 'on' && state !== 'off') return state;
  if (state === 'off') {
    if (!ask) return 'off';
    if ((await Notification.requestPermission()) !== 'granted') return (await pushState()) as PushState;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const { webPushKey } = await pushApi.config();
    let sub = await reg.pushManager.getSubscription();
    // The server's key changed: start a fresh subscription.
    if (sub && toB64url(sub.options.applicationServerKey) !== webPushKey) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(webPushKey) });
    await pushApi.register({
      kind: 'webpush',
      endpoint: sub.endpoint,
      p256dh: toB64url(sub.getKey('p256dh')),
      auth: toB64url(sub.getKey('auth')),
      other: (await getStoredUser(true))?.id,
    });
  } catch {
    // Tried again the next time the app opens.
  }
  return 'on';
}
