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

const messaging = firebase.messaging();

messaging.onBackgroundMessage(async (payload) => {
  const ehResposta = payload.data?.tipo === 'resposta-orcamento' ||
    payload.notification?.body === 'Há uma nova resposta em Meus pedidos.';
  if (!ehResposta) return;

  // Mensagens com notification já são exibidas pelo Firebase.
  if (!payload.notification) {
    await self.registration.showNotification('ObraFácil', {
      body: 'Há uma nova resposta em Meus pedidos.',
      icon: new URL('../assets/icons/icon-192.png', self.registration.scope).href,
      tag: 'obrafacil-resposta-orcamento',
    });
  }

  if (typeof self.navigator.setAppBadge === 'function') {
    await self.navigator.setAppBadge(1).catch(() => {});
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(new URL('./', self.location.href).href));
});
