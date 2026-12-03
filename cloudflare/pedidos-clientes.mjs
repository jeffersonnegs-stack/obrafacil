import { createRemoteJWKSet, jwtVerify } from 'jose';

const chavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const emissoresGoogle = ['https://accounts.google.com', 'accounts.google.com'];
const operacoes = new Set(['listarPedidos', 'marcarRespostaLida', 'vincularAparelho', 'desvincularAparelho']);

async function lerCorpo(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError('Corpo ausente.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let tamanho = 0;
  let texto = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(texto + decoder.decode());
      tamanho += value.byteLength;
      if (tamanho > 8192) {
        await reader.cancel();
        throw new RangeError('Corpo excede 8 KB.');
      }
      texto += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    const json = (dados, status = 200) => Response.json(dados, { status, headers });
    const erro = status => json({ sucesso: false }, status);
    if (!origin || origin !== env.APP_ORIGIN || new URL(request.url).pathname !== '/pedidos') {
      return erro(404);
    }

    headers['Access-Control-Allow-Origin'] = origin;
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }
    if (request.method !== 'POST') return erro(405);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
      return erro(415);
    }
    if (!env.GOOGLE_CLIENT_ID || !env.PEDIDOS_SERVICO) return erro(503);

    const token = request.headers.get('Authorization')?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];
    if (!token || token.length > 4096) return erro(401);

    let conta;
    try {
      const { payload } = await jwtVerify(token, chavesGoogle, {
        algorithms: ['RS256'],
        issuer: emissoresGoogle,
        audience: env.GOOGLE_CLIENT_ID,
        requiredClaims: ['sub', 'iat', 'exp'],
        maxTokenAge: '1h',
      });
      if (typeof payload.sub !== 'string' || !payload.sub) return erro(401);
      conta = payload.sub;
    } catch {
      return erro(401);
    }

    let corpo;
    try {
      corpo = await lerCorpo(request);
    } catch (error) {
      return erro(error instanceof RangeError ? 413 : 400);
    }
    if (!operacoes.has(corpo?.acao)) return erro(400);

    const { acao, codigo, versao, tokenAparelho } = corpo;
    if (acao === 'marcarRespostaLida' &&
        (typeof codigo !== 'string' || !/^OF-[\dA-F-]{36}$/.test(codigo) ||
          typeof versao !== 'string' || versao.length < 1 || versao.length > 128)) {
      return erro(400);
    }
    if ((acao === 'vincularAparelho' || acao === 'desvincularAparelho') &&
        (typeof tokenAparelho !== 'string' || !/^[\w:-]{20,4096}$/.test(tokenAparelho))) {
      return erro(400);
    }

    try {
      const resposta = await env.PEDIDOS_SERVICO.fetch('https://pedidos.interno/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conta, acao, codigo, versao, tokenAparelho }),
      });
      if (!resposta.ok) return erro([400, 403, 404, 409].includes(resposta.status) ? resposta.status : 502);
      return json(await resposta.json());
    } catch {
      return erro(502);
    }
  },
};
