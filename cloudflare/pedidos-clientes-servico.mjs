// Serviço interno. Expor apenas por Service Binding do Cloudflare.
export default {
  async fetch(request, env) {
    const resultado = (dados, status = 200) => Response.json(dados, {
      status, headers: { 'Cache-Control': 'no-store' },
    });
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/pedidos') {
      return resultado({ sucesso: false }, 404);
    }
    const { conta, acao, codigo, versao, tokenAparelho } = await request.json();
    if (typeof conta !== 'string' || !conta) return resultado({ sucesso: false }, 400);

    switch (acao) {
      case 'listarPedidos': {
        const { results: pedidos } = await env.PEDIDOS_DB.prepare(
          `SELECT codigo, materiais, resposta, versao_resposta AS versao,
            CASE WHEN versao_resposta IS NOT NULL AND versao_lida IS NOT versao_resposta
            THEN 1 ELSE 0 END AS naoLida
            FROM pedidos_clientes WHERE conta_google = ? ORDER BY atualizado_em DESC`,
        ).bind(conta).all();
        return resultado({ sucesso: true, pedidos, total: pedidos.filter(p => p.naoLida).length });
      }
      case 'marcarRespostaLida': {
        const registro = await env.PEDIDOS_DB.prepare(
          `UPDATE pedidos_clientes SET versao_lida = ?
            WHERE codigo = ? AND conta_google = ? AND versao_resposta = ?
            RETURNING codigo`,
        ).bind(versao, codigo, conta, versao).first();
        return registro ? resultado({ sucesso: true }) : resultado({ sucesso: false }, 404);
      }
      case 'vincularAparelho': {
        const aparelho = await env.PEDIDOS_DB.prepare(
          `INSERT INTO aparelhos_pedidos (token, conta_google) VALUES (?, ?)
            ON CONFLICT (token) DO UPDATE SET atualizado_em = CURRENT_TIMESTAMP
            WHERE aparelhos_pedidos.conta_google = excluded.conta_google
            RETURNING conta_google`,
        ).bind(tokenAparelho, conta).first();
        return aparelho ? resultado({ sucesso: true }) : resultado({ sucesso: false }, 409);
      }
      case 'desvincularAparelho':
        await env.PEDIDOS_DB.prepare(
          'DELETE FROM aparelhos_pedidos WHERE token = ? AND conta_google = ?',
        ).bind(tokenAparelho, conta).run();
        return resultado({ sucesso: true });
      default:
        return resultado({ sucesso: false }, 400);
    }
  },
};
