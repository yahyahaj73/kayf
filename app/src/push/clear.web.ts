/** The same for the web app (iPhone home screen): notifications of the service worker. */
export async function clearNotifications(peers: string[], me: string) {
  if (!peers.length || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const tags = new Set(peers.flatMap((p) => [`chat-${p}`, `chat-${p}@${me}`]));
    for (const n of (await reg?.getNotifications()) ?? []) if (tags.has(n.tag)) n.close();
  } catch {
    /* not supported */
  }
}
