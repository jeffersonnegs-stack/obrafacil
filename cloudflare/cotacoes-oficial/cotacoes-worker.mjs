import { createRemoteJWKSet, jwtVerify } from 'jose';
import { enviarAvisosPendentes } from './cotacoes-firebase.mjs';
import { criarApiCotacoes } from './cotacoes-api.mjs';

const chavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

const api = criarApiCotacoes(async (token, env) => {
  if (!env.GOOGLE_CLIENT_ID) return null;
  const { payload } = await jwtVerify(token, chavesGoogle, {
    algorithms: ['RS256'],
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: env.GOOGLE_CLIENT_ID,
    requiredClaims: ['sub', 'iat', 'exp'],
    maxTokenAge: '1h',
  });
  return typeof payload.sub === 'string' ? payload.sub : null;
});

export default {
  scheduled(_event, env) { return enviarAvisosPendentes(env); },
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin !== env.APP_ORIGIN || new URL(request.url).pathname !== '/api/cotacoes') {
      return new Response(null, { status: 404 });
    }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const resposta = await api(request, env);
    for (const [nome, valor] of Object.entries(headers)) resposta.headers.set(nome, valor);
    return resposta;
  },
};
