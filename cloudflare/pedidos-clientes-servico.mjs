import { criarPedidoCliente, registrarRespostaFornecedor } from './pedidos-fornecedores-registro.mjs';

import { processarFilaAvisos } from './pedidos-avisos-firebase.mjs';

// Serviço interno. Expor apenas por Service Binding do Cloudflare.
export default {
  async scheduled(_event, env) {
    await processarFilaAvisos(env);
  },

  async fetch(request, env) {
    const resultado = (dados, status = 200) => Response.json(dados, {
      status, headers: { 'Cache-Control': 'no-store' },
    });
    const caminho = new URL(request.url).pathname;
    if (request.method !== 'POST' || !['/pedidos', '/fornecedores'].includes(caminho)) {
      return resultado({ sucesso: false }, 404);
    }
    let dados;
    try {
      dados = await request.json();
    } catch {
      return resultado({ sucesso: false }, 400);
    }
    if (!dados || typeof dados !== 'object') return resultado({ sucesso: false }, 400);
    if (caminho === '/fornecedores') {
      try {
        if (dados.acao === 'criarPedido') {
          const gravado = await criarPedidoCliente(env.PEDIDOS_DB, dados);
          return gravado ? resultado({ sucesso: true }) : resultado({ sucesso: false }, 409);
        }
        if (dados.acao === 'registrarResposta') {
          const estado = await registrarRespostaFornecedor(env.PEDIDOS_DB, dados);
          return estado === 'conflito' ? resultado({ sucesso: false }, 409) : resultado({ sucesso: true, estado });
        }
        return resultado({ sucesso: false }, 400);
      } catch (error) {
        if (error instanceof TypeError) return resultado({ sucesso: false }, 400);
        throw error;
      }
    }
    const { conta, acao, codigo, versao, tokenAparelho } = dados;
    if (typeof conta !== 'string' || !conta) return resultado({ sucesso: false }, 400);

    switch (acao) {
      case 'listarPedidos': {
        const { results: pedidos } = await env.PEDIDOS_DB.prepare(
          `SELECT codigo, materiais, resposta, versao_resposta AS versao,
            fornecedor.nome AS fornecedor,
            CASE WHEN versao_resposta IS NOT NULL AND versao_lida IS NOT versao_resposta
            THEN 1 ELSE 0 END AS naoLida
            FROM pedidos_clientes JOIN fornecedores_pedidos fornecedor ON fornecedor.id = fornecedor_id
            WHERE conta_google = ? ORDER BY atualizado_em DESC`,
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
