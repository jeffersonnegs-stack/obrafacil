import { validarProdutos } from './cotacoes-preview-assets/catalogo-csv.mjs';

const tipos = new Map([
  ['application/pdf', '%PDF-'],
  ['image/png', '\x89PNG\r\n\x1a\n'],
  ['image/jpeg', '\xff\xd8\xff'],
]);
const acessoFornecedor = `
  SELECT 1 FROM cotacao_contas_fornecedores a
  JOIN cotacao_fornecedores f ON f.id = a.fornecedor
  WHERE a.conta = ? AND a.fornecedor = ? AND f.ativo = 1
`;
const semAcesso = () => ({ status: 403, dados: { erro: 'Conta sem acesso a este fornecedor.' } });
const ok = dados => ({ status: 200, dados });

async function categoriasLoja(db, fornecedor) {
  const { results } = await db.prepare(`
    SELECT DISTINCT c.id FROM cotacao_categorias c
    JOIN cotacao_atendimento a ON a.categoria = c.id
    WHERE c.ativa = 1 AND a.fornecedor = ?
  `).bind(fornecedor).all();
  return results.map(item => item.id);
}

export async function importarCatalogo(db, conta, fornecedor, itens, arquivo = null) {
  if (!await db.prepare(acessoFornecedor).bind(conta, fornecedor).first()) return semAcesso();
  if (arquivo !== null && !arquivoValido(arquivo)) throw new TypeError();
  const categorias = new Set(await categoriasLoja(db, fornecedor));
  const { produtos, erros } = validarProdutos(itens, categorias);
  if (erros.length) return { status: 400, dados: { erro: erros[0], erros } };

  const importar = db.prepare(`
    INSERT INTO cotacao_produtos (fornecedor, codigo, nome, categoria, unidade, variacao, foto, ficha_tecnica, cartela)
    SELECT ?1, j.value ->> 'codigo', j.value ->> 'nome', j.value ->> 'categoria',
      j.value ->> 'unidade', j.value ->> 'variacao', j.value ->> 'foto',
      j.value ->> 'ficha_tecnica', j.value ->> 'cartela'
    FROM json_each(?2) j
    WHERE EXISTS (
      SELECT 1 FROM cotacao_contas_fornecedores a JOIN cotacao_fornecedores f ON f.id = a.fornecedor
      WHERE a.conta = ?3 AND a.fornecedor = ?1 AND f.ativo = 1
    )
    ON CONFLICT (fornecedor, codigo) DO UPDATE SET
      nome = excluded.nome, categoria = excluded.categoria, unidade = excluded.unidade,
      variacao = excluded.variacao, foto = excluded.foto, ficha_tecnica = excluded.ficha_tecnica,
      cartela = excluded.cartela, atualizado_em = CURRENT_TIMESTAMP
  `).bind(fornecedor, JSON.stringify(produtos), conta);
  const comandos = [importar];
  if (arquivo) comandos.push(db.prepare(`
    INSERT INTO cotacao_catalogo_arquivos (id, fornecedor, nome, tipo, conteudo, produtos_json)
    SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (${acessoFornecedor})
  `).bind(crypto.randomUUID(), fornecedor, arquivo.nome.trim(), arquivo.tipo, arquivo.conteudo,
    JSON.stringify(produtos.map(p => p.codigo)), conta, fornecedor));
  const [resultado] = await db.batch(comandos);
  if (!resultado.meta.changes) return { status: 403, dados: { erro: 'Conta sem acesso a este fornecedor.' } };
  return { status: 200, dados: { total: resultado.meta.changes } };
}


function arquivoValido({ nome, tipo, conteudo }) {
  if (typeof nome !== 'string' || !nome.trim() || nome.length > 180 || /[\x00-\x1f]/.test(nome) ||
      !tipos.has(tipo) || typeof conteudo !== 'string' || conteudo.length < 12 || conteudo.length > 1398104 ||
      conteudo.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(conteudo)) return false;
  return atob(conteudo.slice(0, 16)).startsWith(tipos.get(tipo));
}

export async function consultarCatalogo(db, conta, fornecedor, acao, codigo) {
  if (!await db.prepare(acessoFornecedor).bind(conta, fornecedor).first()) return semAcesso();
  if (acao === 'categoriasCatalogo') return ok(await categoriasLoja(db, fornecedor));
  if (acao === 'baixarArquivo') {
    const arquivo = await db.prepare(`
      SELECT nome, tipo, conteudo FROM cotacao_catalogo_arquivos WHERE id = ? AND fornecedor = ?
    `).bind(codigo, fornecedor).first();
    return arquivo ? ok(arquivo) : { status: 404, dados: { erro: 'Arquivo não encontrado.' } };
  }
  const { results } = await db.prepare(`
    SELECT id, nome, criado_em, produtos_json FROM cotacao_catalogo_arquivos
    WHERE fornecedor = ? ORDER BY criado_em DESC, id LIMIT 50
  `).bind(fornecedor).all();
  return ok(results);
}

export async function duvidasFornecedor(db, conta, acao, { fornecedor, codigo, mensagem }) {
  if (acao === 'duvidasGestor') {
    const { results } = await db.prepare(`
      SELECT d.id, d.pergunta, d.resposta, d.criado_em, f.nome AS loja
      FROM cotacao_duvidas_fornecedor d
      JOIN cotacao_gestores_venda g ON g.fornecedor = d.fornecedor AND g.conta = ?
      JOIN cotacao_fornecedores f ON f.id = d.fornecedor
      ORDER BY d.criado_em DESC, d.id LIMIT 50
    `).bind(conta).all();
    return ok(results);
  }
  if (acao === 'responderDuvida') {
    const registro = await db.prepare(`
      UPDATE cotacao_duvidas_fornecedor SET resposta = ?, respondido_em = CURRENT_TIMESTAMP
      WHERE id = ? AND resposta IS NULL AND EXISTS (
        SELECT 1 FROM cotacao_gestores_venda g WHERE g.conta = ? AND g.fornecedor = cotacao_duvidas_fornecedor.fornecedor
      ) RETURNING id
    `).bind(mensagem.trim(), codigo, conta).first();
    return registro ? ok(registro) : semAcesso();
  }
  if (!await db.prepare(acessoFornecedor).bind(conta, fornecedor).first()) return semAcesso();
  if (acao === 'enviarDuvida') {
    const registro = await db.prepare(`
      INSERT INTO cotacao_duvidas_fornecedor (id, fornecedor, conta, pergunta)
      SELECT ?, ?, ?, ? WHERE EXISTS (${acessoFornecedor}) RETURNING id
    `).bind(crypto.randomUUID(), fornecedor, conta, mensagem.trim(), conta, fornecedor).first();
    return registro ? ok(registro) : semAcesso();
  }
  const { results } = await db.prepare(`
    SELECT id, pergunta, resposta, criado_em FROM cotacao_duvidas_fornecedor
    WHERE fornecedor = ? AND conta = ? ORDER BY criado_em DESC, id LIMIT 50
  `).bind(fornecedor, conta).all();
  return ok(results);
}
