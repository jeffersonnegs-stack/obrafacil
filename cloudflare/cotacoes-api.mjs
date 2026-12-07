import { contaAdministrativa, gerenciarCadastro } from './cotacoes-cadastro.mjs';
import * as cobranca from './cotacoes-cobranca.mjs';
import { importarCatalogo, consultarCatalogo, duvidasFornecedor } from './cotacoes-catalogo.mjs';
import * as comissoes from './cotacoes-comissoes.mjs';
import * as cotacoes from './cotacoes-previa.mjs';

const texto = (valor, limite) => typeof valor === 'string' && valor.trim().length > 0 && valor.length <= limite;

function modoCobranca(env, fornecedor) {
  if (env.COTACOES_COBRANCA_MODO === 'simulado') return 1;
  if (env.COTACOES_COBRANCA_MODO === 'lojas') return 2;
  return env.COTACOES_COBRANCA_FORNECEDOR && fornecedor === env.COTACOES_COBRANCA_FORNECEDOR ? 2 : 0;
}

export function criarApiCotacoes(verificarIdentidade) {
  return async function fetchCotacoes(request, env) {
    const url = new URL(request.url);
    const catalogo = url.pathname === '/api/cotacoes/catalogo';
    if (!catalogo && url.pathname !== '/api/cotacoes') return new Response(null, { status: 404 });
    const json = (dados, status = 200) => Response.json(dados, {
      status, headers: { 'Cache-Control': 'no-store' },
    });
    if (!catalogo && request.method === 'GET') return json({ googleClientId: env.GOOGLE_CLIENT_ID ?? null,
      linkPagamento: Boolean(env.COTACOES_PAGAMENTO_ORIGENS?.trim()),
      firebase: env.FIREBASE_WEB_CONFIG ?? null, vapidKey: env.FIREBASE_VAPID_KEY ?? null });
    if (request.method !== 'POST') return json({ erro: 'Método inválido.' }, 405);
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S{1,4096})$/)?.[1];
    let conta;
    try { conta = await verificarIdentidade(token, env, request); } catch {}
    if (!conta) return json({ erro: 'Entre com sua conta Google.' }, 401);

    let dados;
    try {
      const leitor = request.body?.getReader();
      if (!leitor) return json({ erro: 'Pedido inválido.' }, 400);
      const decoder = new TextDecoder();
      let corpo = '';
      let tamanho = 0;
      try {
        while (true) {
          const { value, done } = await leitor.read();
          if (done) break;
          tamanho += value.byteLength;
          if (tamanho > (catalogo ? 3 * 1024 * 1024 : 8192)) {
            await leitor.cancel();
            return json({ erro: 'Pedido muito grande.' }, 413);
          }
          corpo += decoder.decode(value, { stream: true });
        }
      } finally { leitor.releaseLock(); }
      dados = JSON.parse(corpo + decoder.decode());
      if (!dados || typeof dados !== 'object') throw new TypeError();
      const db = env.COTACOES_DB;
      const { acao, fornecedor, categoria, cidade, codigo, materiais } = dados;
      if (catalogo) {
        if (!texto(fornecedor, 80)) throw new TypeError();
        if (acao === 'baixarArquivo' && !texto(codigo, 80)) throw new TypeError();
        if (!['importar', 'categoriasCatalogo', 'baixarArquivo', 'arquivosCatalogo'].includes(acao)) throw new TypeError();
        const { status, dados: resultado } = acao === 'importar'
          ? await importarCatalogo(db, conta, fornecedor, dados.produtos, dados.arquivo ?? null)
          : await consultarCatalogo(db, conta, fornecedor, acao, codigo);
        return json(resultado, status);
      }
      if (['criar', 'distribuir', 'editarCotacao'].includes(acao)) {
        const loja = await db.prepare(`
          SELECT 1 FROM cotacao_contas_fornecedores a
          JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
          WHERE a.conta = ? LIMIT 1
        `).bind(conta).first();
        if (loja) return json({ erro: 'Use uma conta de cliente ou profissional para solicitar cotações.' }, 403);
      }
      switch (acao) {
        case 'ativarAvisos': {
          if (typeof dados.token !== 'string' || !/^[\w:-]{20,4096}$/.test(dados.token)) throw new TypeError();
          const aparelho = await db.prepare(`
            INSERT INTO cotacao_aparelhos (token, conta) VALUES (?, ?)
            ON CONFLICT (token) DO UPDATE SET atualizado_em = CURRENT_TIMESTAMP
            WHERE cotacao_aparelhos.conta = excluded.conta RETURNING conta
          `).bind(dados.token, conta).first();
          return aparelho ? json({ sucesso: true }) : json({ erro: 'Este aparelho está vinculado a outra conta.' }, 409);
        }
        case 'desativarAvisos':
          if (!texto(dados.token, 4096)) throw new TypeError();
          await db.prepare('DELETE FROM cotacao_aparelhos WHERE token = ? AND conta = ?').bind(dados.token, conta).run();
          return json({ sucesso: true });
        case 'categorias':
          return json(await cotacoes.listarCategorias(db));
        case 'fornecedores':
          if (!texto(categoria, 80) || !texto(cidade, 80)) throw new TypeError();
          return json(await cotacoes.listarFornecedores(db, dados));
        case 'buscarProdutos':
          if (!texto(categoria, 80) || !texto(cidade, 80) || !texto(dados.busca, 120) ||
              (fornecedor != null && !texto(fornecedor, 80))) throw new TypeError();
          return json(await cotacoes.buscarProdutos(db, dados));
        case 'criar': {
          if (!texto(categoria, 80) || !texto(cidade, 80) || !texto(materiais, 1000) ||
              (fornecedor != null && !texto(fornecedor, 80))) throw new TypeError();
          const pedido = await cotacoes.criarCotacao(db, conta, dados);
          return pedido ? json(pedido, 201) : json({ erro: 'Nenhum fornecedor disponível.' }, 409);
        }
        case 'distribuir': {
          if (!texto(cidade, 80) || !texto(dados.bairro, 80) || !Array.isArray(dados.itens) ||
              typeof dados.observacao !== 'string' || dados.observacao.length > 300 ||
              (fornecedor != null && !texto(fornecedor, 80))) throw new TypeError();
          const pedido = await cotacoes.distribuirCotacao(db, conta, dados);
          return json(pedido, pedido.codigo ? 201 : 200);
        }
        case 'editarCotacao': {
          if (!texto(codigo, 80) || !texto(materiais, 1000) ||
              !texto(dados.materiaisAnteriores, 1000)) throw new TypeError();
          const pedido = await cotacoes.editarCotacao(db, conta, dados);
          return pedido ? json(pedido)
            : json({ erro: 'A cotação foi atualizada ou já recebeu resposta. Recarregue seus pedidos.' }, 409);
        }
        case 'acertoSemanal':
          return json(await cobranca.resumirAcerto(db, conta));
        case 'registrarCobranca':
        case 'confirmarPagamento':
        case 'encerrarCobranca': {
          if (!texto(codigo, 80) || !texto(fornecedor, 80)) throw new TypeError();
          const registro = await cobranca[acao](db, conta, dados, {
            fluxo: modoCobranca(env, fornecedor),
            origens: (env.COTACOES_PAGAMENTO_ORIGENS ?? '').split(',').map(origem => origem.trim()),
          });
          return registro ? json(registro) : json({ erro: 'Ação indisponível para este pedido.' }, 409);
        }
        case 'meuCadastroLoja':
        case 'solicitarCadastroLoja':
        case 'listarCadastrosLoja':
        case 'decidirCadastroLoja': {
          const administrador = await contaAdministrativa(conta, env.COTACOES_ADMIN_TELA_HASH);
          const resultado = await gerenciarCadastro(db, conta, administrador, dados);
          return json(resultado.dados, resultado.status ?? 200);
        }
        case 'vendas': {
          const vendas = await comissoes.listarVendas(db, conta);
          return json({ ...vendas, administrador: await contaAdministrativa(conta, env.COTACOES_ADMIN_TELA_HASH) });
        }
        case 'sinalizarVenda':
        case 'confirmarVenda':
        case 'receberComissao':
        case 'confirmarEntrega': {
          if (!texto(codigo, 80) || !texto(fornecedor, 80)) throw new TypeError();
          const resultado = await comissoes[acao](db, conta, dados, modoCobranca(env, fornecedor));
          return resultado ? json({ sucesso: true, ...resultado })
            : json({ erro: 'Venda indisponível para esta ação.' }, 409);
        }
        case 'duvidasGestor':
        case 'minhasDuvidas':
        case 'enviarDuvida':
        case 'responderDuvida': {
          if (['minhasDuvidas', 'enviarDuvida'].includes(acao) && !texto(fornecedor, 80)) throw new TypeError();
          if (acao === 'responderDuvida' && !texto(codigo, 80)) throw new TypeError();
          if (['enviarDuvida', 'responderDuvida'].includes(acao) && !texto(dados.mensagem, 1200)) throw new TypeError();
          const { status, dados: resultado } = await duvidasFornecedor(db, conta, acao, dados);
          return json(resultado, status);
        }
        case 'meusPedidos': {
          const pedidos = await cotacoes.listarCotacoesCliente(db, conta);
          return json(pedidos.map(({ whatsapp_loja, ...pedido }) => {
            let numero = whatsapp_loja;
            if (numero == null) {
              try { numero = new Map(Object.entries(JSON.parse(env.COTACOES_WHATSAPP_LOJAS ?? '{}'))).get(pedido.fornecedor); }
              catch {}
            }
            if (!pedido.status_venda || pedido.encerramento || pedido.entregue_em ||
                typeof numero !== 'string' || !/^55[1-9][0-9]9[0-9]{8}$/.test(numero)) return pedido;
            return { ...pedido, whatsapp_loja: numero };
          }));
        }
        case 'contatoLoja':
        case 'salvarContatoLoja': {
          if (!texto(fornecedor, 80)) throw new TypeError();
          const acesso = `FROM cotacao_contas_fornecedores a
            JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
            LEFT JOIN cotacao_contato_loja c ON c.fornecedor = a.fornecedor
            WHERE a.fornecedor = ? AND a.conta = ?`;
          if (acao === 'contatoLoja') {
            const contato = await db.prepare(`SELECT COALESCE(c.whatsapp, '') AS whatsapp
              ${acesso}`)
              .bind(fornecedor, conta).first();
            return contato ? json(contato) : json({ erro: 'Loja indisponível.' }, 403);
          }
          if (typeof dados.whatsapp !== 'string' || !/^[0-9()+ .-]{0,30}$/.test(dados.whatsapp)) throw new TypeError();
          const digitos = dados.whatsapp.replace(/\D/g, '');
          const whatsapp = digitos.length === 11 ? '55' + digitos : digitos;
          if (whatsapp && !/^55[1-9][0-9]9[0-9]{8}$/.test(whatsapp)) {
            return json({ erro: 'Informe um celular com DDD, ou deixe o campo em branco.' }, 400);
          }
          const contato = await db.prepare(`INSERT INTO cotacao_contato_loja (fornecedor, whatsapp)
            SELECT a.fornecedor, ? ${acesso}
            ON CONFLICT(fornecedor) DO UPDATE SET whatsapp = excluded.whatsapp RETURNING whatsapp`)
            .bind(whatsapp, fornecedor, conta).first();
          return contato ? json(contato) : json({ erro: 'Loja indisponível.' }, 403);
        }
        case 'minhasLojas': {
          const { results } = await db.prepare(`
            SELECT f.id, f.nome FROM cotacao_fornecedores f
            JOIN cotacao_contas_fornecedores a ON a.fornecedor = f.id
            WHERE a.conta = ? AND f.ativo = 1 ORDER BY f.nome
          `).bind(conta).all();
          return json(results);
        }
        case 'pedidosLoja':
          if (!texto(fornecedor, 80)) throw new TypeError();
          return json(await cotacoes.listarCotacoesFornecedor(db, conta, fornecedor));
        case 'responder':
        case 'ler': {
          if (!texto(codigo, 80) || !texto(fornecedor, 80)) throw new TypeError();
          if (acao === 'responder' && dados.materiaisCotados != null &&
              !texto(dados.materiaisCotados, 1000)) throw new TypeError();
          const resultado = await (acao === 'ler'
            ? cotacoes.marcarRespostaLida(db, conta, dados)
            : cotacoes.registrarResposta(db, conta, dados));
          return resultado ? json(resultado) : json({ erro: 'Pedido indisponível ou atualizado. Recarregue a lista.' }, 409);
        }
        default:
          throw new TypeError();
      }
    } catch (erro) {
      return erro instanceof TypeError || erro instanceof SyntaxError
        ? json({ erro: 'Confira os dados e tente novamente.' }, 400)
        : json({ erro: 'Serviço de teste indisponível.' }, 503);
    }
  };
}
