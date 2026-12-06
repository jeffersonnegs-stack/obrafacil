import { createRemoteJWKSet, jwtVerify } from 'jose';
import { enviarAvisosPendentes } from './cotacoes-firebase.mjs';
import { criarApiCotacoes } from './cotacoes-api.mjs';

const chavesGoogle = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export default {
  scheduled(_event, env) { return enviarAvisosPendentes(env); },
  fetch: criarApiCotacoes(async (token, env) => {
    if (!env.GOOGLE_CLIENT_ID) return null;
    const { payload } = await jwtVerify(token, chavesGoogle, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: env.GOOGLE_CLIENT_ID,
      requiredClaims: ['sub', 'iat', 'exp'],
      maxTokenAge: '1h',
    });
    return typeof payload.sub === 'string' ? payload.sub : null;
  }),
};
