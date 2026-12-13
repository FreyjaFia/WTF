/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyBYe7fUeZHYX6efJE__4ST10D8z4Z-KXKw',
  authDomain: 'wtf-pos.firebaseapp.com',
  projectId: 'wtf-pos',
  storageBucket: 'wtf-pos.firebasestorage.app',
  messagingSenderId: '994532070723',
  appId: '1:994532070723:web:9e3c5a47de12df17d14bf6',
  measurementId: 'G-R02NBHHJQD',
});

// Push payload v2 (docs/roadmap/push-payload.md): type, kind, path, subjectId, branchId (all strings), plus orderId/tag for orders.
// Keep in step with src/app/shared/utils/safe-app-path.ts.
function safeAppPath(raw, fallback = '/orders/list') {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) {
    return fallback;
  }

  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\') || /[\u0000-\u001f\\]/.test(raw)) {
    return fallback;
  }

  try {
    const base = 'https://app.invalid';
    const url = new URL(raw, base);
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notification = payload.notification || {};
  if (notification.title || notification.body) {
    // Let Firebase handle notification payloads to avoid double notifications.
    return;
  }

  const title = notification.title || 'WTF POS';
  const options = {
    body: notification.body,
    icon: notification.icon || 'assets/images/icon-192.png',
    data: payload.data || {},
  };

  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const requested = data.path || (data.orderId ? `/orders/editor/${encodeURIComponent(data.orderId)}` : '');
  const target = new URL(safeAppPath(requested), self.location.origin);
  // The page cannot know which branch a tapped push is about, so the link carries it; the app switches and strips it on start.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.branchId || '')) {
    target.searchParams.set('wtfBranch', data.branchId);
  }

  const targetUrl = target.toString();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }

      return null;
    }),
  );
});
