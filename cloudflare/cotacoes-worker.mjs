import { createRemoteJWKSet, jwtVerify } from 'jose';
import { enviarAvisosPendentes } from './cotacoes-firebase.mjs';
import { criarApiCotacoes } from './cotacoes-api.mjs';

const chavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const duracaoSegundos = 30 * 24 * 60 * 60;
const nomeCookie = '__Host-obrafacil-cotacoes';
const atributosCookie = 'Path=/; Secure; HttpOnly; SameSite=Strict';
const agora = () => Math.floor(Date.now() / 1000);
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const hash = async codigo => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codigo))));

function codigoSessao(request) {
  const cookies = request.headers.get('Cookie')?.split(';') ?? [];
  const cookie = cookies.map(item => item.trim()).find(item => item.startsWith(nomeCookie + '='));
  const codigo = cookie?.slice(nomeCookie.length + 1);
  return /^[a-f0-9]{64}$/.test(codigo ?? '') ? codigo : null;
}

async function lerConta(request, db) {
  const codigo = codigoSessao(request);
  if (!codigo) return null;
  const registro = await db.prepare('SELECT conta FROM cotacao_sessoes WHERE codigo_hash = ? AND expira_em > ?')
    .bind(await hash(codigo), agora()).first();
  return registro?.conta ?? null;
}

const api = criarApiCotacoes(async (_token, env, request) => {
  const conta = await lerConta(request, env.COTACOES_DB);
  return conta && conta === request.headers.get('X-Cotacoes-Conta') ? conta : null;
});

async function autenticarGoogle(credencial, env) {
  if (typeof credencial !== 'string' || !credencial || credencial.length > 4096 || !env.GOOGLE_CLIENT_ID) return null;
  try {
    const { payload } = await jwtVerify(credencial, chavesGoogle, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: env.GOOGLE_CLIENT_ID,
      requiredClaims: ['sub', 'iat', 'exp'],
      maxTokenAge: '1h',
    });
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

function json(dados, status = 200, cookie) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return Response.json(dados, { status, headers });
}

async function sessao(request, env) {
  const db = env.COTACOES_DB;
  if (request.method === 'GET') return json({ conta: await lerConta(request, db) });

  const anterior = codigoSessao(request);
  if (request.method === 'DELETE') {
    if (anterior) {
      const conta = await lerConta(request, db);
      if (conta && conta !== request.headers.get('X-Cotacoes-Conta')) {
        return json({ erro: 'A conta mudou. Reabra as cotações.' }, 401);
      }
      await db.prepare('DELETE FROM cotacao_sessoes WHERE codigo_hash = ?').bind(await hash(anterior)).run();
    }
    return json({ sucesso: true }, 200, nomeCookie + '=; Max-Age=0; ' + atributosCookie);
  }
  if (request.method !== 'POST') return json({ erro: 'Método inválido.' }, 405);

  const leitor = request.body?.getReader();
  if (!leitor) return json({ erro: 'Credencial inválida.' }, 400);
  const decoder = new TextDecoder();
  let tamanho = 0;
  let corpo = '';
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.byteLength;
      if (tamanho > 8192) {
        await leitor.cancel();
        return json({ erro: 'Credencial inválida.' }, 400);
      }
      corpo += decoder.decode(value, { stream: true });
    }
  } finally {
    leitor.releaseLock();
  }
  let dados;
  try { dados = JSON.parse(corpo + decoder.decode()); } catch {}
  const conta = await autenticarGoogle(dados?.credencial, env);
  if (!conta) return json({ erro: 'A conta Google não foi validada. Entre novamente.' }, 401);

  const codigo = hex(crypto.getRandomValues(new Uint8Array(32)));
  const instante = agora();
  const comandos = [
    db.prepare('DELETE FROM cotacao_sessoes WHERE expira_em <= ?').bind(instante),
    db.prepare('INSERT INTO cotacao_sessoes (codigo_hash, conta, expira_em) VALUES (?, ?, ?)')
      .bind(await hash(codigo), conta, instante + duracaoSegundos),
  ];
  if (anterior) comandos.push(db.prepare('DELETE FROM cotacao_sessoes WHERE codigo_hash = ?').bind(await hash(anterior)));
  await db.batch(comandos);
  return json({ conta }, 200, nomeCookie + '=' + codigo + '; Max-Age=' + duracaoSegundos + '; ' + atributosCookie);
}

export default {
  scheduled(_event, env) { return enviarAvisosPendentes(env); },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) {
      return json({ erro: 'Origem não autorizada.' }, 403);
    }
    if (url.pathname !== '/api/cotacoes/sessao') return api(request, env);
    try {
      return await sessao(request, env);
    } catch {
      return json({ erro: 'Não foi possível acessar a sessão agora.' }, 503);
    }
  },
};
