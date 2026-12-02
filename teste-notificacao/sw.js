const TAG_RESPOSTA = 'obrafacil-resposta-orcamento';

// Trate o aviso do piloto antes de o Firebase decidir entregá-lo a uma aba aberta.
self.addEventListener('push', event => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }
  const ehResposta = payload?.data?.tipo === 'resposta-orcamento' ||
    (payload?.notification?.title === 'ObraFácil' &&
      payload.notification.body === 'Há uma nova resposta em Meus pedidos.');
  if (!ehResposta) return;

  event.stopImmediatePropagation();
  event.waitUntil((async () => {
    await self.registration.showNotification('ObraFácil', {
      body: 'Há uma nova resposta em Meus pedidos.',
      icon: new URL('../assets/icons/icon-192.png', self.registration.scope).href,
      tag: TAG_RESPOSTA,
    });
    if (typeof self.navigator.setAppBadge === 'function') {
      await self.navigator.setAppBadge(1).catch(() => {});
    }
  })());
});

// Service Worker — ObraFácil com Push Notifications
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  "apiKey": "AIzaSyC1C5YoqnFqu1tw5mYdV_X_9IUTg5juHFs",
  "authDomain": "obrafacil-avisos-piloto.firebaseapp.com",
  "projectId": "obrafacil-avisos-piloto",
  "storageBucket": "obrafacil-avisos-piloto.firebasestorage.app",
  "messagingSenderId": "518956918554",
  "appId": "1:518956918554:web:b6baa7d7187f88380b6ea3"
});

firebase.messaging();

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL('./', self.location.href).href));
});
