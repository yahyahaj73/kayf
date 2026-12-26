import { useEffect } from 'react';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { getStoredUser } from '@/api/client';
import * as storage from '@/security/secure-storage';

const LAST = 'devchat.tap.open';

/** A tapped «طلب صداقة جديد» opens the requests, for the account it is for. */
async function follow(r: Notifications.NotificationResponse | null) {
  const d = r?.notification.request.content.data as Record<string, unknown> | undefined;
  if (!r || d?.kayf_open !== 'requests') return;
  // My other account's: AccountWatcher opens that account first, then this runs again.
  if (typeof d.kayf_to === 'string' && d.kayf_to !== (await getStoredUser())?.id) return;
  // Android can hand over an old tap again.
  const id = r.notification.request.identifier;
  if ((await storage.getItem(LAST)) === id) return;
  await storage.setItem(LAST, id);
  router.navigate('/search');
}

export function TapWatcher() {
  useEffect(() => {
    try {
      void follow(Notifications.getLastNotificationResponse()).catch(() => undefined);
    } catch {
      /* nothing was tapped */
    }
    const sub = Notifications.addNotificationResponseReceivedListener((r) => void follow(r).catch(() => undefined));
    return () => sub.remove();
  }, []);
  return null;
}
