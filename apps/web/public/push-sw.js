/* Manejo de notificaciones push de DoTask. Lo importa el service worker generado por
 * vite-plugin-pwa (workbox.importScripts en vite.config.ts). */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'DoTask';
  // Con la app abierta, le avisa para que suene el sonido de DoTask (Web Push solo
  // permite el sonido del sistema en la notificación).
  const tellClients = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windows) => windows.forEach((w) => w.postMessage({ type: 'dotask-push', kind: data.kind })));
  event.waitUntil(
    Promise.all([tellClients, self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: data.tag,
      renotify: !!data.tag,
      data: { url: data.url || '/' },
      silent: false,
    })]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
