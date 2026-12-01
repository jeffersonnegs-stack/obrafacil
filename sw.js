// Service Worker — ObraFácil com Push Notifications
self.addEventListener('notificationclick', event => {
  if (event.notification.tag !== 'obrafacil-resposta-orcamento') return;
  event.stopImmediatePropagation();
  event.notification.close();
  const destino = new URL('./', self.location.href).href;
  event.waitUntil(clients.openWindow(destino));
});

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

messaging.onBackgroundMessage((payload) => {
  // O Firebase já exibe mensagens que incluem o campo notification.
  if (payload.notification || payload.data?.tipo !== 'resposta-orcamento') return;
  return self.registration.showNotification('ObraFácil', {
    body: 'Há uma nova resposta em Meus pedidos.',
    icon: '/obrafacil/assets/icons/icon-192.png',
    tag: 'obrafacil-resposta-orcamento',
  });
});
