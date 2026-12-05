const OFFLINE_CACHE = 'obrafacil-offline-v1';
const OFFLINE_URL = new URL('offline.html', self.registration.scope);
const scope = new URL(self.registration.scope);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('obrafacil-offline-') && key !== OFFLINE_CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || (url.pathname !== scope.pathname &&
      url.pathname !== new URL('index.html', scope).pathname)) return;
  event.respondWith(fetch(request).catch(async () => {
    return (await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE })) || Response.error();
  }));
});

const PEDIDOS_TAG = 'obrafacil-resposta-orcamento';
const HOME_URL = new URL('index.html', scope);

self.addEventListener('push', event => {
  let aviso;
  try {
    aviso = event.data?.json();
  } catch {
    return;
  }

  const respostaFratelli = (aviso?.data?.tipo ?? aviso?.tipo) === 'resposta-orcamento' ||
    (aviso?.notification?.title === 'ObraFácil' &&
      aviso.notification.body === 'Há uma nova resposta em Meus pedidos.');
  if (!respostaFratelli) return;

  event.waitUntil((async () => {
    const codigo = aviso?.data?.codigo;
    const tag = typeof codigo === 'string' && /^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(codigo)
      ? PEDIDOS_TAG + ':' + codigo : PEDIDOS_TAG;
    await self.registration.showNotification('ObraFácil', {
      body: 'Há uma nova resposta em Meus Pedidos.',
      icon: new URL('assets/icons/icon-192.png', scope).href,
      tag,
    });

    if (typeof self.navigator.setAppBadge === 'function') {
      await self.navigator.setAppBadge().catch(() => {});
    }

    const janelas = await self.clients.matchAll({ type: 'window' });
    for (const janela of janelas) {
      janela.postMessage({ tipo: 'atualizar-avisos-de-pedidos' });
    }
  })());
});

self.addEventListener('notificationclick', event => {
  if (event.notification.tag !== PEDIDOS_TAG && !event.notification.tag.startsWith(PEDIDOS_TAG + ':')) return;

  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window' });
    const janela = janelas.find(item => {
      const url = new URL(item.url);
      return url.origin === scope.origin &&
        (url.pathname === scope.pathname || url.pathname === HOME_URL.pathname);
    });
    if (janela) return janela.focus();
    const destino = new URL(HOME_URL);
    destino.searchParams.set('avisos-pedidos', 'piloto');
    return self.clients.openWindow(destino.href);
  })());
});

const COTACAO_TAG = 'obrafacil-cotacao:';
const COTACOES_URL = new URL('cotacoes.html#meus', scope);

self.addEventListener('push', event => {
  let dados;
  try { dados = event.data?.json()?.data; } catch { return; }
  if (dados?.tipo !== 'cotacao-oficial' ||
      !/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(dados.codigo ?? '') ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(dados.fornecedor ?? '')) return;

  event.waitUntil((async () => {
    await self.registration.showNotification('ObraFácil', {
      body: 'Há um novo orçamento em Meus Pedidos.',
      icon: new URL('assets/icons/icon-192.png', scope).href,
      tag: COTACAO_TAG + dados.codigo + ':' + dados.fornecedor,
    });
    await self.navigator.setAppBadge?.().catch(() => {});
    const janelas = await self.clients.matchAll({ type: 'window' });
    for (const janela of janelas) janela.postMessage({ tipo: 'atualizar-cotacoes-oficiais' });
  })());
});

self.addEventListener('notificationclick', event => {
  if (!event.notification.tag.startsWith(COTACAO_TAG)) return;
  event.notification.close();
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window' });
    const janela = janelas.find(item => new URL(item.url).pathname === COTACOES_URL.pathname);
    if (janela) {
      await janela.navigate(COTACOES_URL.href);
      return janela.focus();
    }
    return self.clients.openWindow(COTACOES_URL.href);
  })());
});
