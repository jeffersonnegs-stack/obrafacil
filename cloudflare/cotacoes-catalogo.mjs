import { validarProdutos } from './cotacoes-preview-assets/catalogo-csv.mjs';

export async function importarCatalogo(db, conta, fornecedor, itens) {
  const acesso = await db.prepare(`
    SELECT 1 FROM cotacao_contas_fornecedores a
    JOIN cotacao_fornecedores f ON f.id = a.fornecedor
    WHERE a.conta = ? AND a.fornecedor = ? AND f.ativo = 1
  `).bind(conta, fornecedor).first();
  if (!acesso) return { status: 403, dados: { erro: 'Conta sem acesso a este fornecedor.' } };

  const { results } = await db.prepare(`
    SELECT DISTINCT c.id FROM cotacao_categorias c
    JOIN cotacao_atendimento a ON a.categoria = c.id
    WHERE c.ativa = 1 AND a.fornecedor = ?
  `).bind(fornecedor).all();
  const { produtos, erros } = validarProdutos(itens, new Set(results.map(item => item.id)));
  if (erros.length) return { status: 400, dados: { erro: erros[0], erros } };

  const resultado = await db.prepare(`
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
  `).bind(fornecedor, JSON.stringify(produtos), conta).run();
  if (!resultado.meta.changes) return { status: 403, dados: { erro: 'Conta sem acesso a este fornecedor.' } };
  return { status: 200, dados: { total: resultado.meta.changes } };
}
