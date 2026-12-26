// TrackMent Dedicated Web Push Service Worker (registered at /push/ scope)
// Kept independent of VitePWA's root Workbox /sw.js to avoid precache routing conflicts.

self.addEventListener('push', function (event) {
  let payload = {
    title: 'TrackMent Notification',
    body: 'You have a new update in TrackMent.',
    url: '/',
    tag: 'trackment-notification',
    teamId: null,
    slice: 'all',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || parsed.message || payload.body,
        url: parsed.url || parsed.route || '/',
        tag: parsed.tag || payload.tag,
        teamId: parsed.team_id ?? parsed.teamId ?? null,
        slice: parsed.slice || 'all',
      };
    } catch (_err) {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: payload.tag,
    renotify: true,
    data: {
      url: payload.url,
      teamId: payload.teamId,
      slice: payload.slice,
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (clientList) {
          for (const client of clientList) {
            client.postMessage({
              type: 'TRACKMENT_PUSH_SYNC',
              teamId: payload.teamId ? Number(payload.teamId) : 0,
              slice: payload.slice || 'all',
            });
          }
        })
        .catch(function () {
          // Ignore background broadcast errors
        }),
    ])
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'TRACKMENT_PUSH_SYNC',
            teamId: (event.notification.data && event.notification.data.teamId) || 0,
            slice: (event.notification.data && event.notification.data.slice) || 'all',
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
