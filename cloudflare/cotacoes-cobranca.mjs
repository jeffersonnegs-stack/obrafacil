const lojaAtiva = `EXISTS (
  SELECT 1 FROM cotacao_contas_fornecedores a
  JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
  WHERE a.conta = ? AND a.fornecedor = cotacao_vendas.fornecedor
)`;

export async function registrarCobranca(db, conta, { codigo, fornecedor, forma, instrucao = '' }, { fluxo, origens }) {
  if (!['pix', 'link', 'entrega'].includes(forma) || typeof instrucao !== 'string') throw new TypeError();
  if (!fluxo) return null;
  const texto = instrucao.trim();
  if (fluxo === 2) {
    if (forma === 'pix') throw new TypeError();
    if (forma === 'link') {
      const url = URL.parse(texto);
      if (texto.length > 2048 || !url || url.protocol !== 'https:' || url.username || url.password ||
          !origens.includes(url.origin)) throw new TypeError('Use um link HTTPS do provedor autorizado para a loja.');
    }
  }
  if (forma === 'pix' && !/^SIMULADO-[A-Z0-9-]{4,64}$/i.test(texto)) throw new TypeError();
  if (fluxo === 1 && forma === 'link' && !/^https:\/\/example\.com\/pagamento\/[a-z0-9-]{1,80}$/i.test(texto)) throw new TypeError();
  return db.prepare(`
    UPDATE cotacao_vendas SET forma_pagamento = ?, instrucao_pagamento = ?
    WHERE codigo = ? AND fornecedor = ? AND fluxo_cobranca = ? AND pago_em IS NULL
      AND encerramento IS NULL AND ${lojaAtiva}
    RETURNING forma_pagamento
  `).bind(forma, forma === 'entrega' ? '' : texto, codigo, fornecedor, fluxo, conta).first();
}

export async function confirmarPagamento(db, conta, { codigo, fornecedor }, { fluxo }) {
  if (!fluxo) return null;
  return db.prepare(`
    UPDATE cotacao_vendas
    SET pago_em = COALESCE(pago_em, CURRENT_TIMESTAMP), pago_por = COALESCE(pago_por, ?),
      status = CASE WHEN status = 'sinalizada' AND itens_vendidos_json IS NOT NULL THEN 'confirmada' ELSE status END,
      comissao_centavos = CASE WHEN status = 'sinalizada' AND itens_vendidos_json IS NOT NULL
        THEN (SELECT SUM(CAST(((value ->> '$.preco') * (value ->> '$.taxa') + 5000) / 10000 AS INTEGER))
          FROM json_each(itens_vendidos_json)) ELSE comissao_centavos END,
      confirmada_em = CASE WHEN status = 'sinalizada' AND itens_vendidos_json IS NOT NULL
        THEN CURRENT_TIMESTAMP ELSE confirmada_em END
    WHERE codigo = ? AND fornecedor = ? AND fluxo_cobranca = ? AND forma_pagamento IS NOT NULL
      AND encerramento IS NULL AND ${lojaAtiva}
    RETURNING pago_em
  `).bind(conta, codigo, fornecedor, fluxo, conta).first();
}

export async function encerrarCobranca(db, conta, { codigo, fornecedor, motivo }, { fluxo }) {
  if (!fluxo) return null;
  if (!['cancelada', 'devolvida'].includes(motivo)) throw new TypeError();
  return db.prepare(`
    UPDATE cotacao_vendas SET encerramento = COALESCE(encerramento, ?1),
      encerrado_em = COALESCE(encerrado_em, CURRENT_TIMESTAMP), encerrado_por = COALESCE(encerrado_por, ?2)
    WHERE codigo = ?3 AND fornecedor = ?4 AND fluxo_cobranca = ?5
      AND (encerramento IS NULL OR encerramento = ?1)
      AND ((?1 = 'cancelada' AND pago_em IS NULL AND entregue_em IS NULL)
        OR (?1 = 'devolvida' AND pago_em IS NOT NULL))
      AND EXISTS (
        SELECT 1 FROM cotacao_contas_fornecedores a JOIN cotacao_fornecedores f ON f.id = a.fornecedor
        WHERE a.conta = ?2 AND a.fornecedor = cotacao_vendas.fornecedor AND f.ativo = 1
      )
    RETURNING encerramento
  `).bind(motivo, conta, codigo, fornecedor, fluxo).first();
}

export async function resumirAcerto(db, conta) {
  const { results } = await db.prepare(`
    WITH registros AS (
      SELECT v.*, f.nome FROM cotacao_vendas v
      JOIN cotacao_gestores_venda g ON g.fornecedor = v.fornecedor AND g.conta = ?
      JOIN cotacao_fornecedores f ON f.id = v.fornecedor
      WHERE v.fluxo_cobranca IN (1, 2) AND v.pago_em IS NOT NULL AND v.entregue_em IS NOT NULL
        AND v.status IN ('confirmada','recebida')
    ), eventos AS (
      SELECT fornecedor, nome, max(pago_em, entregue_em) AS data, 1 AS vendas,
        CASE WHEN status = 'confirmada' THEN comissao_centavos ELSE 0 END AS pendente,
        CASE WHEN status = 'recebida' THEN comissao_centavos ELSE 0 END AS recebido, 0 AS ajuste
      FROM registros WHERE encerramento IS NULL OR status = 'recebida'
      UNION ALL
      SELECT fornecedor, nome, encerrado_em, 0, 0, 0, -comissao_centavos
      FROM registros WHERE status = 'recebida' AND encerramento = 'devolvida'
    )
    SELECT fornecedor, nome, date(data, '-3 hours', 'weekday 0', '-6 days') AS semana,
      SUM(vendas) AS vendas, SUM(pendente) AS pendente, SUM(recebido) AS recebido, SUM(ajuste) AS ajuste
    FROM eventos GROUP BY fornecedor, nome, semana ORDER BY semana DESC, nome LIMIT 100
  `).bind(conta).all();
  return results;
}
