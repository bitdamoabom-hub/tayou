// Service worker: shows bus alerts sent by web push, opens the app on tap.
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || '버스 알림', {
    body: d.body || '', icon: '/icon.svg', badge: '/icon.svg', tag: 'bus-alert', renotify: true,
    requireInteraction: true, vibrate: [200, 100, 200, 100, 400], data: { url: d.url || '/alerts' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/alerts', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.location.origin));
    return open ? open.navigate(url).then(c => (c || open).focus()) : clients.openWindow(url);
  }));
});
