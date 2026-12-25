import * as Notifications from 'expo-notifications';
import { answeredAccount } from '@/calls/lockscreen';
import * as storage from '@/security/secure-storage';

const LAST = 'devchat.tap';

/** Which account a notification is for (the server puts it in `kayf_to`). */
export function accountOf(r: Notifications.NotificationResponse | null): string | null {
  const to = (r?.notification.request.content.data as Record<string, unknown> | undefined)?.kayf_to;
  return typeof to === 'string' ? to : null;
}

/** The app was opened by a notification or by «رد»: the account that is for. */
export async function tappedAccount(): Promise<string | null> {
  const call = answeredAccount();
  if (call) return call;
  try {
    const r = Notifications.getLastNotificationResponse();
    const to = accountOf(r);
    if (!r || !to) return null;
    // Android can hand over an old tap again when it brings the app back.
    const id = `${r.notification.request.identifier}`;
    if ((await storage.getItem(LAST)) === id) return null;
    await storage.setItem(LAST, id);
    return to;
  } catch {
    return null;
  }
}

/** A notification tapped while the app is running. */
export function onTapped(fn: (account: string) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const to = accountOf(r);
    if (!to) return;
    void storage.setItem(LAST, r.notification.request.identifier);
    fn(to);
  });
  return () => sub.remove();
}
