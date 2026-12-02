// Worker isolado do piloto. Configurar APP_ORIGIN e PEDIDOS_APPS_SCRIPT_URL.
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const url = new URL(request.url);
    if (url.pathname !== '/avisos-pedidos' || !origin || origin !== env.APP_ORIGIN) {
      return new Response(null, { status: 404 });
    }

    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const falha = status => Response.json({ sucesso: false }, { status, headers });

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }
    if (request.method !== 'POST') return falha(405);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
      return falha(415);
    }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(env.PEDIDOS_APPS_SCRIPT_URL ?? '')) {
      return falha(503);
    }

    try {
      const reader = request.body?.getReader();
      if (!reader) return falha(400);
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0;
      let texto = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 8192) {
            await reader.cancel();
            return falha(413);
          }
          texto += decoder.decode(value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }

      let credencial;
      try {
        ({ credencial } = JSON.parse(texto + decoder.decode()));
      } catch {
        return falha(400);
      }
      if (typeof credencial !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credencial)) {
        return falha(400);
      }

      const resposta = await fetch(env.PEDIDOS_APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'contarRespostasFratelliTeste', credencial }),
        signal: AbortSignal.timeout(12000),
        redirect: 'manual',
      });
      let resultado = resposta;
      if ([302, 303].includes(resposta.status)) {
        const destino = new URL(resposta.headers.get('Location'));
        if (destino.origin !== 'https://script.googleusercontent.com' ||
            destino.pathname !== '/macros/echo') return falha(502);
        resultado = await fetch(destino, { signal: AbortSignal.timeout(12000), redirect: 'error' });
      }
      if (!resultado.ok) return falha(502);

      const dados = await resultado.json();
      if (dados?.sucesso !== true) return falha(401);
      if (!Number.isSafeInteger(dados.total) || dados.total < 0) return falha(502);
      return Response.json({ sucesso: true, total: dados.total }, { headers });
    } catch {
      return falha(502);
    }
  },
};
