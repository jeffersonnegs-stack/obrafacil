import { importPKCS8, SignJWT } from 'jose';
import { listarDestinatariosAviso } from './pedidos-fornecedores-registro.mjs';

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const ESCOPO = 'https://www.googleapis.com/auth/firebase.messaging';
const LOTE = 10;
let cache;

async function credencialFirebase(env) {
  const email = env.FIREBASE_CLIENT_EMAIL;
  const chave = env.FIREBASE_PRIVATE_KEY;
  if (!email || !chave) throw new Error('Credencial Firebase ausente.');
  if (cache?.email === email && cache.expiraEm > Date.now() + 120000) return cache.token;

  const privada = await importPKCS8(chave.replaceAll('\\n', '\n'), 'RS256');
  const assertion = await new SignJWT({ scope: ESCOPO })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(email)
    .setAudience(GOOGLE_TOKEN)
    .setIssuedAt()
    .setExpirationTime('55m')
    .sign(privada);
  const resposta = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!resposta.ok) throw new Error('Autenticação no Firebase falhou.');
  const dados = await resposta.json();
  if (typeof dados.access_token !== 'string' || !dados.access_token ||
      !Number.isFinite(dados.expires_in) || dados.expires_in <= 0) {
    throw new Error('Credencial Firebase indisponível.');
  }
  cache = { email, token: dados.access_token, expiraEm: Date.now() + dados.expires_in * 1000 };
  return cache.token;
}

async function enviarAviso(env, credencial, codigo, token) {
  const url = 'https://fcm.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID + '/messages:send';
  const resposta = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + credencial, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        data: { tipo: 'resposta-orcamento', codigo },
        webpush: { headers: { TTL: '3600', Urgency: 'high' } },
      },
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (resposta.ok) return;
  if (resposta.status === 401) cache = undefined;
  if (resposta.status === 404 || resposta.status === 400) {
    const dados = await resposta.json().catch(() => null);
    if (dados?.error?.details?.some(item => item.errorCode === 'UNREGISTERED')) return;
  }
  throw new Error('Firebase recusou o aviso (' + resposta.status + ').');
}

async function processarAviso(db, env, credencial, item) {
  const aparelhos = await listarDestinatariosAviso(db, item);
  const envios = await Promise.allSettled(
    aparelhos.map(token => enviarAviso(env, credencial, item.codigo, token)),
  );
  if (envios.some(envio => envio.status === 'rejected')) {
    await db.prepare(
      `UPDATE fila_avisos_pedidos
       SET tentar_apos = datetime('now', '+5 minutes'), reserva = NULL
       WHERE codigo = ? AND versao = ? AND reserva = ?`,
    ).bind(item.codigo, item.versao, item.reserva).run();
    return;
  }

  await db.prepare(
    `UPDATE fila_avisos_pedidos
     SET processado_em = CURRENT_TIMESTAMP, reserva = NULL
     WHERE codigo = ? AND versao = ? AND reserva = ?`,
  ).bind(item.codigo, item.versao, item.reserva).run();
}

export async function processarFilaAvisos(env) {
  if (!/^[a-z][a-z0-9-]{4,62}$/.test(env.FIREBASE_PROJECT_ID ?? '')) {
    throw new Error('Projeto Firebase indisponível.');
  }
  const db = env.PEDIDOS_DB;
  const credencial = await credencialFirebase(env);
  const reserva = crypto.randomUUID();
  const { results } = await db.prepare(
    `UPDATE fila_avisos_pedidos
     SET reserva = ?1, tentar_apos = datetime('now', '+5 minutes')
     WHERE (codigo, versao) IN (
       SELECT codigo, versao FROM fila_avisos_pedidos
       WHERE processado_em IS NULL AND tentar_apos <= CURRENT_TIMESTAMP
       ORDER BY criado_em LIMIT ?2
     ) RETURNING codigo, versao, reserva`,
  ).bind(reserva, LOTE).all();
  await Promise.all(results.map(item => processarAviso(db, env, credencial, item)));
}
