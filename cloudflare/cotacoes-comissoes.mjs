import { itensDoDestino } from './cotacoes-previa.mjs';

const gestor = `
  EXISTS (
    SELECT 1 FROM cotacao_gestores_venda g
    WHERE g.conta = ? AND g.fornecedor = cotacao_vendas.fornecedor
  )
`;

export async function sinalizarVenda(db, conta, { codigo, fornecedor, versao = null }, fluxo = 1) {
  if (versao !== null && (!Number.isSafeInteger(versao) || versao < 1)) throw new TypeError('Versão inválida.');
  const { meta } = await db.prepare(`
    INSERT INTO cotacao_vendas (codigo, fornecedor, lajes_centavos, ferragens_centavos, frete_centavos, itens_vendidos_json, fluxo_cobranca)
    SELECT d.codigo, d.fornecedor, d.lajes_cotadas_centavos, d.ferragens_cotadas_centavos, d.frete_centavos,
      CASE WHEN d.precos_itens_json IS NOT NULL THEN (
        SELECT json_group_array(json_object('produto', produto, 'preco', preco, 'taxa', taxa))
        FROM (
          SELECT i.value ->> '$.produto' AS produto, preco.value AS preco,
            COALESCE((SELECT cp.comissao_bps FROM cotacao_produtos cp
              WHERE cp.fornecedor = d.fornecedor AND cp.categoria = p.categoria
                AND cp.nome = i.value ->> '$.produto' AND cp.unidade = i.value ->> '$.unidade'
                AND cp.variacao = COALESCE(i.value ->> '$.variacao', '')
                AND cp.comissao_bps IS NOT NULL
              ORDER BY cp.codigo LIMIT 1),
              CASE p.categoria WHEN 'lajes' THEN r.lajes_bps WHEN 'ferragens' THEN r.ferragens_bps ELSE 0 END) AS taxa
          FROM json_each(${itensDoDestino}) i JOIN json_each(d.precos_itens_json) preco ON preco.key = i.key
          ORDER BY i.key
        )
      ) END, ?
    FROM cotacao_destinos d
    JOIN cotacoes p ON p.codigo = d.codigo
    JOIN cotacao_regras_comissao r ON r.fornecedor = d.fornecedor
    WHERE d.codigo = ? AND d.fornecedor = ? AND p.conta = ? AND d.versao > 0
      AND (? IS NULL OR d.versao = ?)
    ON CONFLICT (codigo, fornecedor) DO NOTHING
  `).bind(fluxo, codigo, fornecedor, conta, versao, versao).run();
  if (meta.changes) return true;
  return Boolean(await db.prepare(`
    SELECT 1 FROM cotacao_vendas v JOIN cotacoes p ON p.codigo = v.codigo
    WHERE v.codigo = ? AND v.fornecedor = ? AND p.conta = ?
  `).bind(codigo, fornecedor, conta).first());
}

export async function listarVendas(db, conta) {
  const [{ results: acessos }, { results: vendas }] = await db.batch([
    db.prepare('SELECT fornecedor FROM cotacao_gestores_venda WHERE conta = ? LIMIT 1').bind(conta),
    db.prepare(`
      SELECT v.*, f.nome AS nome_fornecedor, p.materiais, p.cidade,
        r.lajes_bps AS regra_lajes, r.ferragens_bps AS regra_ferragens
      FROM cotacao_vendas v
      JOIN cotacao_gestores_venda g ON g.fornecedor = v.fornecedor
      JOIN cotacao_fornecedores f ON f.id = v.fornecedor
      JOIN cotacoes p ON p.codigo = v.codigo
      JOIN cotacao_regras_comissao r ON r.fornecedor = v.fornecedor
      WHERE g.conta = ? ORDER BY v.sinalizada_em DESC LIMIT 100
    `).bind(conta),
  ]);
  return { gestor: acessos.length > 0, vendas };
}

export async function confirmarVenda(db, conta, dados) {
  const { codigo, fornecedor, lajes, ferragens, frete } = dados;
  if ([lajes, ferragens, frete].every(v => v === undefined)) {
    return db.prepare(`
      UPDATE cotacao_vendas SET status = 'confirmada',
        comissao_centavos = (SELECT SUM(CAST(((value ->> '$.preco') * (value ->> '$.taxa') + 5000) / 10000 AS INTEGER))
          FROM json_each(itens_vendidos_json)),
        confirmada_em = CURRENT_TIMESTAMP
      WHERE codigo = ? AND fornecedor = ? AND status = 'sinalizada' AND encerramento IS NULL AND itens_vendidos_json IS NOT NULL
        AND ${gestor}
      RETURNING comissao_centavos, status
    `).bind(codigo, fornecedor, conta).first();
  }
  if (![lajes, ferragens, frete].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000)
      || lajes + ferragens === 0) throw new TypeError('Valores inválidos.');
  return db.prepare(`
    UPDATE cotacao_vendas
    SET status = 'confirmada', lajes_centavos = ?1, ferragens_centavos = ?2,
      frete_centavos = ?3, lajes_bps = r.lajes_bps, ferragens_bps = r.ferragens_bps,
      comissao_centavos = CAST((?1 * r.lajes_bps + 5000) / 10000 AS INTEGER)
        + CAST((?2 * r.ferragens_bps + 5000) / 10000 AS INTEGER),
      confirmada_em = CURRENT_TIMESTAMP
    FROM cotacao_regras_comissao r
    WHERE cotacao_vendas.codigo = ?4 AND cotacao_vendas.fornecedor = ?5 AND r.fornecedor = ?5
      AND status = 'sinalizada' AND cotacao_vendas.encerramento IS NULL
      AND cotacao_vendas.itens_vendidos_json IS NULL
      AND (cotacao_vendas.lajes_centavos IS NULL OR
        (cotacao_vendas.lajes_centavos = ?1 AND cotacao_vendas.ferragens_centavos = ?2 AND cotacao_vendas.frete_centavos = ?3))
      AND EXISTS (SELECT 1 FROM cotacao_gestores_venda WHERE conta = ?6 AND fornecedor = ?5)
    RETURNING comissao_centavos, status
  `).bind(lajes, ferragens, frete, codigo, fornecedor, conta).first();
}

export async function receberComissao(db, conta, { codigo, fornecedor }) {
  return db.prepare(`
    UPDATE cotacao_vendas SET status = 'recebida', recebida_em = CURRENT_TIMESTAMP
    WHERE codigo = ? AND fornecedor = ? AND status = 'confirmada' AND ${gestor}
      AND (fluxo_cobranca = 0 OR (pago_em IS NOT NULL AND entregue_em IS NOT NULL AND encerramento IS NULL))
    RETURNING status
  `).bind(codigo, fornecedor, conta).first();
}

export async function confirmarEntrega(db, conta, { codigo, fornecedor }) {
  return db.prepare(`
    UPDATE cotacao_vendas
    SET entregue_em = COALESCE(entregue_em, CURRENT_TIMESTAMP)
    WHERE codigo = ? AND fornecedor = ? AND status IN ('confirmada', 'recebida')
      AND (fluxo_cobranca = 0 OR (pago_em IS NOT NULL AND encerramento IS NULL))
      AND EXISTS (SELECT 1 FROM cotacoes p WHERE p.codigo = cotacao_vendas.codigo AND p.conta = ?)
    RETURNING entregue_em
  `).bind(codigo, fornecedor, conta).first();
}
