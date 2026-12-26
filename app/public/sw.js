/* Kayf service worker: shows "new message from X" notifications only.
 * No caching and no fetch handling; the payload never contains message text. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let n = { title: 'كيف', body: 'رسالة جديدة', tag: 'chat' };
  try {
    n = { ...n, ...event.data.json() };
  } catch (_) {}
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      // The app is open and visible: it already shows the message.
      // (unless this is for the second account on this phone)
      if (!n.account && wins.some((w) => w.visibilityState === 'visible')) return undefined;
      return self.registration.showNotification(String(n.title), {
        body: String(n.body),
        tag: String(n.tag),
        renotify: true,
        vibrate: [250, 200, 250],
        dir: 'rtl',
        lang: 'ar',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { to: n.to, open: n.open },
      });
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { to, open } = event.notification.data || {};
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const w = wins[0];
      if (w) {
        if (to) w.postMessage({ kayfAccount: String(to) });
        if (open) w.postMessage({ kayfOpen: String(open) });
        return w.focus();
      }
      return self.clients.openWindow(
        (open === 'requests' ? '/search' : '/') + (to ? `?account=${encodeURIComponent(String(to))}` : ''),
      );
    }),
  );
});
