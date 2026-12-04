import { importPKCS8, SignJWT } from 'jose';

const tokenUrl = 'https://oauth2.googleapis.com/token';
let cache;
let processamento;

async function credencial(env) {
  if (cache?.email === env.FIREBASE_CLIENT_EMAIL && cache.expira > Date.now() + 120000) return cache.token;
  const chave = await importPKCS8(env.FIREBASE_PRIVATE_KEY.replaceAll('\\n', '\n'), 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(env.FIREBASE_CLIENT_EMAIL)
    .setAudience(tokenUrl)
    .setIssuedAt()
    .setExpirationTime('55m')
    .sign(chave);
  const resposta = await fetch(tokenUrl, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!resposta.ok) throw new Error('Falha na autenticação Firebase.');
  const dados = await resposta.json();
  if (!dados.access_token || !Number.isFinite(dados.expires_in)) throw new Error('Credencial Firebase inválida.');
  cache = { email: env.FIREBASE_CLIENT_EMAIL, token: dados.access_token, expira: Date.now() + 1000 * dados.expires_in };
  return cache.token;
}

async function entregar(env, item, aparelho) {
  const db = env.COTACOES_DB;
  const token = await credencial(env);
  const resposta = await fetch('https://fcm.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID + '/messages:send', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: {
      token: aparelho.token,
      notification: { title: 'ObraFácil · Prévia', body: 'Há um novo orçamento em Meus Pedidos.' },
      webpush: {
        headers: { TTL: '3600', Urgency: 'high' },
        notification: { tag: item.codigo + ':' + item.fornecedor },
        fcm_options: { link: env.COTACOES_ORIGIN },
      },
    } }),
  });
  if (!resposta.ok) {
    if (resposta.status === 401) cache = undefined;
    const dados = await resposta.json().catch(() => null);
    if (dados?.error?.details?.some(detalhe => detalhe.errorCode === 'UNREGISTERED')) {
      await db.prepare('DELETE FROM cotacao_aparelhos WHERE token = ? AND conta = ?')
        .bind(aparelho.token, item.conta).run();
      return;
    }
    throw new Error('Firebase recusou o aviso (' + resposta.status + ').');
  }
  await db.prepare('INSERT OR IGNORE INTO cotacao_entregas VALUES (?, ?, ?, ?)')
    .bind(item.codigo, item.fornecedor, item.versao, aparelho.token).run();
}

async function processar(env) {
  if (!env.COTACOES_ORIGIN?.startsWith('https://') ||
      !/^[a-z][a-z0-9-]{4,62}$/.test(env.FIREBASE_PROJECT_ID ?? '')) {
    throw new Error('Configure a URL da prévia e o projeto Firebase.');
  }
  const db = env.COTACOES_DB;
  const { results: itens } = await db.prepare(`
    SELECT fila.codigo, fila.fornecedor, fila.versao, p.conta,
      d.versao AS atual, d.lida
    FROM cotacao_fila_avisos fila
    JOIN cotacoes p ON p.codigo = fila.codigo
    JOIN cotacao_destinos d ON d.codigo = fila.codigo AND d.fornecedor = fila.fornecedor
    WHERE fila.processado_em IS NULL ORDER BY fila.criado_em LIMIT 20
  `).all();
  const resultados = await Promise.allSettled(itens.map(async item => {
    if (item.atual === item.versao && item.lida < item.versao) {
      const { results } = await db.prepare(`
        SELECT a.token FROM cotacao_aparelhos a WHERE a.conta = ?
        AND NOT EXISTS (
          SELECT 1 FROM cotacao_entregas e
          WHERE e.codigo = ? AND e.fornecedor = ? AND e.versao = ? AND e.token = a.token
        )
      `).bind(item.conta, item.codigo, item.fornecedor, item.versao).all();
      const envios = await Promise.allSettled(results.map(aparelho => entregar(env, item, aparelho)));
      const falha = envios.find(envio => envio.status === 'rejected');
      if (falha) throw falha.reason;
    }
    await db.prepare(`
      UPDATE cotacao_fila_avisos SET processado_em = CURRENT_TIMESTAMP
      WHERE codigo = ? AND fornecedor = ? AND versao = ?
    `).bind(item.codigo, item.fornecedor, item.versao).run();
  }));
  const falha = resultados.find(resultado => resultado.status === 'rejected');
  if (falha) throw falha.reason;
}

export function enviarAvisosPendentes(env) {
  processamento ??= processar(env).finally(() => { processamento = undefined; });
  return processamento;
}
