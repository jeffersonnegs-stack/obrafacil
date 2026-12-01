const CLIENTE_GOOGLE = '913143697622-3gqdc5t7k8d4ooctbvm7mdh938o5e2k7.apps.googleusercontent.com';
const ORIGEM = 'https://jeffersonnegs-stack.github.io';

function resposta(dados, status = 200, cors = false) {
  const headers = { 'Cache-Control': 'no-store' };
  if (cors) headers['Access-Control-Allow-Origin'] = ORIGEM;
  return Response.json(dados, { status, headers });
}

function emailPiloto(email) {
  return typeof email === 'string' && /^[^@\s]+@gmail\.com$/.test(email);
}

async function contaVerificada(credencial) {
  if (typeof credencial !== 'string' || credencial.length > 8192 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credencial)) return '';
  // tokeninfo é usado somente no piloto.
  const url = new URL('https://oauth2.googleapis.com/tokeninfo');
  url.searchParams.set('id_token', credencial);
  const resultado = await fetch(url, { redirect: 'error' });
  if (!resultado.ok) return '';
  const identidade = await resultado.json();
  const email = String(identidade.email || '').trim().toLowerCase();
  if (identidade.aud !== CLIENTE_GOOGLE ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(identidade.iss) ||
      !(Number(identidade.exp) > Date.now() / 1000) ||
      String(identidade.email_verified) !== 'true' || !emailPiloto(email)) return '';
  return email;
}

export default {
  async fetch(request, env) {
    const caminho = new URL(request.url).pathname;
    if (request.method !== 'POST') return resposta({ sucesso: false }, 405);

    if (caminho === '/estado') {
      if (!env.FRATELLI_SYNC_SECRET ||
          request.headers.get('Authorization') !== 'Bearer ' + env.FRATELLI_SYNC_SECRET) {
        return resposta({ sucesso: false }, 403);
      }
      try {
        const { email, temRespostaNova } = await request.json();
        if (!emailPiloto(email) || typeof temRespostaNova !== 'boolean') {
          return resposta({ sucesso: false }, 400);
        }
        await env.FRATELLI_AVISOS.put(email, String(temRespostaNova));
        return resposta({ sucesso: true });
      } catch {
        return resposta({ sucesso: false }, 503);
      }
    }

    if (caminho !== '/avisos') return resposta({ sucesso: false }, 404);
    if (request.headers.get('Origin') !== ORIGEM) return resposta({ sucesso: false }, 403);
    try {
      const dados = await request.formData();
      const conta = await contaVerificada(dados.get('credencial'));
      if (!conta) return resposta({ sucesso: false }, 200, true);
      const estado = await env.FRATELLI_AVISOS.get(conta);
      if (estado !== 'true' && estado !== 'false') return resposta({ sucesso: false }, 200, true);
      return resposta({ sucesso: true, temRespostaNova: estado === 'true' }, 200, true);
    } catch {
      return resposta({ sucesso: false }, 503, true);
    }
  },
};
