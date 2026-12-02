import { iniciarAvisosPedidos } from './avisos-pedidos.mjs';

const modoPiloto = 'obrafacil-avisos-pedidos-piloto';
let pilotoHabilitado = new URLSearchParams(location.search).get('avisos-pedidos') === 'piloto';
try {
  pilotoHabilitado ||= localStorage.getItem(modoPiloto) === '1';
} catch {}

if (pilotoHabilitado) {
  const painel = document.getElementById('avisos-pedidos-piloto');
  const card = document.getElementById('atalho-pedidos-piloto');
  const estado = document.getElementById('avisos-pedidos-estado');
  const ativar = document.getElementById('avisos-pedidos-ativar');
  const copiar = document.getElementById('avisos-pedidos-copiar');
  let credencial;
  let codigo;
  let parar;
  painel.hidden = false;

  const googleScript = document.createElement('script');
  googleScript.src = 'https://accounts.google.com/gsi/client';
  googleScript.async = true;
  googleScript.addEventListener('load', () => {
    google.accounts.id.initialize({
      client_id: '913143697622-3gqdc5t7k8d4ooctbvm7mdh938o5e2k7.apps.googleusercontent.com',
      callback: ({ credential }) => {
        if (!credential) return;
        parar?.();
        credencial = credential;
        codigo = undefined;
        copiar.hidden = true;
        ativar.hidden = true;
        parar = iniciarAvisosPedidos({
          card,
          async consultarNaoLidas() {
            const contaConsultada = credencial;
            const resposta = await fetch('https://script.google.com/macros/s/AKfycby-YkIq3eXpVcDfBE2sFcWi1FAHw0RelcqPVjzW5V6z5TD_7lfwE-3euG7hLClXIgGAYg/exec', {
              method: 'POST',
              credentials: 'omit',
              cache: 'no-store',
              headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
              body: JSON.stringify({ acao: 'contarRespostasFratelliTeste', credencial: contaConsultada }),
            });
            const dados = await resposta.json();
            if (contaConsultada !== credencial) return undefined;
            if (!resposta.ok || dados.sucesso !== true || !Number.isSafeInteger(dados.total) || dados.total < 0) {
              ativar.hidden = true;
              copiar.hidden = true;
              estado.textContent = 'Entre com a conta Google participante do piloto.';
              return undefined;
            }
            try { localStorage.setItem(modoPiloto, '1'); } catch {}
            ativar.hidden = false;
            if (!codigo) estado.textContent = 'Conta do piloto conectada.';
            return dados.total;
          },
        });
      },
    });
    google.accounts.id.renderButton(document.getElementById('avisos-pedidos-google'), {
      theme: 'outline', locale: 'pt-BR',
    });
  });
  googleScript.addEventListener('error', () => { estado.textContent = 'Login indisponível.'; });
  document.head.append(googleScript);

  ativar.addEventListener('click', async () => {
    const contaAtual = credencial;
    ativar.disabled = true;
    try {
      if (!('Notification' in window) || !navigator.serviceWorker || !window.firebase) {
        throw new Error('Aparelho incompatível.');
      }
      if (await Notification.requestPermission() !== 'granted') {
        estado.textContent = 'Permita as notificações do ObraFácil.';
        return;
      }
      const registro = await navigator.serviceWorker.register('./sw-offline.js');
      const ativo = await navigator.serviceWorker.ready;
      if (ativo.scope !== registro.scope || contaAtual !== credencial) return;
      const config = {
  "apiKey": "AIzaSyC1C5YoqnFqu1tw5mYdV_X_9IUTg5juHFs",
  "authDomain": "obrafacil-avisos-piloto.firebaseapp.com",
  "projectId": "obrafacil-avisos-piloto",
  "storageBucket": "obrafacil-avisos-piloto.firebasestorage.app",
  "messagingSenderId": "518956918554",
  "appId": "1:518956918554:web:b6baa7d7187f88380b6ea3"
};
      const app = firebase.apps.find(({ name }) => name === 'avisos-pedidos-piloto') ??
        firebase.initializeApp(config, 'avisos-pedidos-piloto');
      const token = await app.messaging().getToken({
        serviceWorkerRegistration: registro,
        vapidKey: 'BCcGyIGzdtbzSTef-4AuJIWAdCHtWh9Z8bp3rOp9Ni0rPjcMMmFJykXXySvOkyvdbx0o--6L6ABTx-coK6xQU4k',
      });
      if (contaAtual !== credencial) return;
      if (!token) throw new Error('Inscrição indisponível.');
      codigo = token;
      copiar.hidden = false;
      estado.textContent = 'Copie o código para vincular este aparelho no formulário do piloto.';
    } catch {
      estado.textContent = 'Não foi possível ativar os avisos neste aparelho.';
    } finally {
      ativar.disabled = false;
    }
  });

  copiar.addEventListener('click', async () => {
    if (!codigo) return;
    try {
      await navigator.clipboard.writeText(codigo);
      estado.textContent = 'Código copiado. Cole apenas no formulário do piloto.';
    } catch {
      estado.textContent = 'Não foi possível copiar o código.';
    }
  });
}
