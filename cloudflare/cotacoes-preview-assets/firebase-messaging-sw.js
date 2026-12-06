importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

const parametros = new URL(self.location.href).searchParams;
const config = JSON.parse(parametros.get('firebase'));
firebase.initializeApp(config);
firebase.messaging();
