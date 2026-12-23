// Service worker: shows bus alerts sent by web push, opens the app on tap.
// "놓쳤어요" action (Android/desktop Chrome; iOS web push has no action buttons) makes a one-off alert for the next bus.
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || '버스 알림', {
    // tag per alert (lib/push.ts): different alerts don't replace each other; an old Worker without tags falls back to one
    body: d.body || '', icon: '/icon.svg', badge: '/icon.svg', tag: d.tag || 'bus-alert', renotify: true,
    requireInteraction: true, vibrate: [200, 100, 200, 100, 400], data: { url: d.url || '/alerts', again: d.again, shift: d.shift },
    actions: d.again ? [{ action: 'again', title: '놓쳤어요, 다음 차도 알려줘' }]
      : d.shift ? [{ action: 'early', title: '5분 일찍' }, { action: 'late', title: '5분 늦게' }] : [],
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const { url: path, again, shift } = event.notification.data || {};
  if (shift && (event.action === 'early' || event.action === 'late')) { // moves this alert's time from the next ring on
    const word = event.action === 'early' ? '일찍' : '늦게';
    event.waitUntil(fetch(`/api/subway/alerts/${shift}`, {
      method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shift: event.action === 'early' ? -5 : 5 }),
    }).then(r => self.registration.showNotification(r.ok ? `다음부터 5분 ${word} 알려드릴게요` : '알림 시각을 바꾸지 못했어요',
      { body: r.ok ? '알림 탭에서 언제든 바꿀 수 있어요.' : '앱에서 다시 시도해 주세요.', icon: '/icon.svg', tag: `shift-${shift}` }))
      .catch(() => {}));
    return;
  }
  if (event.action === 'again' && again) {
    event.waitUntil(fetch(`/api/alerts/${again.id}/again`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plate: again.plate }),
    }).then(r => self.registration.showNotification(r.ok ? '다음 차도 알려드릴게요' : '다음 차 알림을 만들지 못했어요',
      { body: r.ok ? '30분 안에 오는 다음 버스를 지켜볼게요.' : '앱에서 다시 시도해 주세요.', icon: '/icon.svg', tag: `again-${again.id}` }))
      .catch(() => {}));
    return;
  }
  const url = new URL(path || '/alerts', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.location.origin));
    return open ? open.navigate(url).then(c => (c || open).focus()) : clients.openWindow(url);
  }));
});
