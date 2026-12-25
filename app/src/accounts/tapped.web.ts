/** Opened by a notification of the web app (public/sw.js): `/?account=<id>`. */
export async function tappedAccount(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('account');
}

/** Tapped while the app is open: the service worker says for which account. */
export function onTapped(fn: (account: string) => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const heard = (e: MessageEvent) => {
    const to = (e.data as { kayfAccount?: unknown } | null)?.kayfAccount;
    if (typeof to === 'string') fn(to);
  };
  navigator.serviceWorker.addEventListener('message', heard);
  return () => navigator.serviceWorker.removeEventListener('message', heard);
}
