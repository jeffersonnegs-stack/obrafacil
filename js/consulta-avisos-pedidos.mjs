import { iniciarAvisosPedidos } from './avisos-pedidos.mjs';

export function conectarAvisosPedidos({ card, endpoint, obterCredencial }) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/avisos-pedidos' || url.search || url.hash) {
    throw new Error('Endereço da consulta de pedidos inválido.');
  }

  return iniciarAvisosPedidos({
    card,
    async consultarNaoLidas() {
      const credencial = obterCredencial();
      if (!credencial) return undefined;

      const resposta = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credencial }),
      });
      if (!resposta.ok) throw new Error('Consulta de avisos indisponível.');
      const dados = await resposta.json();
      if (dados?.sucesso !== true) throw new Error('Consulta de avisos indisponível.');
      return dados.total;
    },
  });
}
