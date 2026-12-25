import * as Notifications from 'expo-notifications';

/** Android names a notification that Firebase drew after its tag (the server's `chat-<id>`). */
function tagOf(identifier: string) {
  const m = /[?&]tag=([^&]+)/.exec(identifier);
  return m ? decodeURIComponent(m[1]!) : identifier;
}

/** The chats were read: their «رسالة جديدة من …» leaves the phone's notification bar. */
export async function clearNotifications(peers: string[], me: string) {
  if (!peers.length) return;
  const tags = new Set(peers.flatMap((p) => [`chat-${p}`, `chat-${p}@${me}`]));
  try {
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      const id = n.request.identifier;
      if (tags.has(tagOf(id))) await Notifications.dismissNotificationAsync(id);
    }
  } catch {
    /* not available: the notification goes when it is tapped */
  }
}
