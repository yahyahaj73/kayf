import { useEffect } from 'react';
import { router } from 'expo-router';

/** The service worker (public/sw.js): a tapped «طلب صداقة جديد» while the app is open. */
export function TapWatcher() {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const heard = (e: MessageEvent) => {
      if ((e.data as { kayfOpen?: unknown } | null)?.kayfOpen === 'requests') router.navigate('/search');
    };
    navigator.serviceWorker.addEventListener('message', heard);
    return () => navigator.serviceWorker.removeEventListener('message', heard);
  }, []);
  return null;
}
