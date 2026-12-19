/* Prime back office service worker: shows order alerts and opens the order when tapped. It caches nothing. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { title: 'Prime', body: e.data ? e.data.text() : '' }; }
  const scope = self.registration.scope;
  const url = new URL(typeof m.url === 'string' && m.url.startsWith('./') ? m.url : './', scope).href;   // stays inside the back office
  e.waitUntil((async () => {
    await self.registration.showNotification(String(m.title || 'Prime'), {
      body: String(m.body || ''), tag: m.tag ? String(m.tag) : undefined, renotify: !!m.tag,
      icon: new URL('img/admin-icon-192.png', scope).href, badge: new URL('img/admin-icon-192.png', scope).href, data: { url },
    });
    if (self.navigator.setAppBadge) {
      const shown = await self.registration.getNotifications();
      self.navigator.setAppBadge(shown.length).catch(() => undefined);
    }
    // An open back office reloads its orders now instead of waiting for its next check.
    for (const w of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) w.postMessage({ type: 'order-alert' });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    if (self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => undefined);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = wins.find(w => w.url.startsWith(self.registration.scope));
    if (mine) { await mine.focus(); if ('navigate' in mine) await mine.navigate(url).catch(() => undefined); return; }
    await self.clients.openWindow(url);
  })());
});
