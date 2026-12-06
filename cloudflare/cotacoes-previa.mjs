// Passe apenas a identidade autenticada pelo servidor em conta.
const atendimento = `
  FROM cotacao_atendimento a
  JOIN cotacao_categorias c ON c.id = a.categoria AND c.ativa = 1
  JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
  WHERE a.categoria = ? AND a.cidade = ? AND (? IS NULL OR f.id = ?)
`;

const normalizarCidade = cidade => cidade.normalize('NFD').replace(/\p{M}/gu, '')
  .trim().replace(/\s+/g, ' ').toLowerCase();

export async function listarCategorias(db) {
  const { results } = await db.prepare(
    'SELECT id, nome FROM cotacao_categorias WHERE ativa = 1 ORDER BY nome',
  ).all();
  return results;
}

export async function listarFornecedores(db, { categoria, cidade }) {
  const { results } = await db.prepare(
    'SELECT f.id, f.nome, f.tipo ' + atendimento + ' ORDER BY f.nome',
  ).bind(categoria, normalizarCidade(cidade), null, null).all();
  return results;
}

export async function buscarProdutos(db, { categoria, cidade, fornecedor, busca }) {
  const partes = busca.trim().split(/\s+/).slice(0, 5);
  const filtros = partes.map(() => "AND instr(lower(p.nome || ' ' || p.variacao || ' ' || p.codigo), lower(?)) > 0").join(' ');
  const { results } = await db.prepare(`
    SELECT DISTINCT p.nome, p.variacao, p.unidade
    FROM cotacao_produtos p
    JOIN cotacao_atendimento a ON a.fornecedor = p.fornecedor AND a.categoria = p.categoria
    JOIN cotacao_categorias c ON c.id = a.categoria AND c.ativa = 1
    JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
    WHERE p.categoria = ? AND a.cidade = ? AND (? IS NULL OR f.id = ?) ${filtros}
    ORDER BY p.nome, p.variacao, p.unidade LIMIT 20
  `).bind(categoria, normalizarCidade(cidade), fornecedor ?? null, fornecedor ?? null, ...partes).all();
  return results;
}

export async function criarCotacao(db, conta, { categoria, cidade, materiais, fornecedor = null }) {
  const codigo = 'OF-' + crypto.randomUUID().toUpperCase();
  const regiao = normalizarCidade(cidade);
  const texto = materiais.trim();
  if (!conta || !regiao || !texto || texto.length > 1000 || fornecedor === '') {
    throw new TypeError('Cotação inválida.');
  }

  const destinos = [categoria, regiao, fornecedor, fornecedor];
  const [pedido, enviados] = await db.batch([
    db.prepare(`
      INSERT INTO cotacoes (codigo, conta, categoria, cidade, materiais)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 ${atendimento})
    `).bind(codigo, conta, categoria, cidade.trim(), texto, ...destinos),
    db.prepare(`
      INSERT INTO cotacao_destinos (codigo, fornecedor)
      SELECT ?, f.id ${atendimento}
    `).bind(codigo, ...destinos),
  ]);
  return pedido.meta.changes ? { codigo, totalFornecedores: enviados.meta.changes } : null;
}

export async function listarCotacoesCliente(db, conta) {
  const { results } = await db.prepare(`
    SELECT p.codigo, p.materiais, p.cidade, c.nome AS categoria,
      f.id AS fornecedor, f.nome AS nome_fornecedor,
      d.preco_centavos, d.frete_centavos, d.prazo_dias, d.versao,
      d.versao > d.lida AS nao_lida, v.status AS status_venda,
      r.fornecedor IS NOT NULL AS pode_sinalizar_venda
    FROM cotacoes p
    JOIN cotacao_categorias c ON c.id = p.categoria
    JOIN cotacao_destinos d ON d.codigo = p.codigo
    JOIN cotacao_fornecedores f ON f.id = d.fornecedor
    LEFT JOIN cotacao_vendas v ON v.codigo = d.codigo AND v.fornecedor = d.fornecedor
    LEFT JOIN cotacao_regras_comissao r ON r.fornecedor = d.fornecedor
    WHERE p.conta = ?
    ORDER BY p.criado_em DESC, p.codigo, f.nome
  `).bind(conta).all();
  return results;
}

export async function editarCotacao(db, conta, { codigo, materiais, materiaisAnteriores }) {
  return db.prepare(`
    UPDATE cotacoes SET materiais = ?
    WHERE codigo = ? AND conta = ? AND materiais = ?
      AND NOT EXISTS (SELECT 1 FROM cotacao_destinos d WHERE d.codigo = cotacoes.codigo AND d.versao > 0)
      AND NOT EXISTS (SELECT 1 FROM cotacao_vendas v WHERE v.codigo = cotacoes.codigo)
    RETURNING codigo
  `).bind(materiais.trim(), codigo, conta, materiaisAnteriores).first();
}

export async function listarCotacoesFornecedor(db, conta, fornecedor) {
  const { results } = await db.prepare(`
    SELECT p.codigo, p.materiais, p.cidade, c.nome AS categoria,
      d.preco_centavos, d.frete_centavos, d.prazo_dias, d.versao,
      d.lajes_cotadas_centavos, d.ferragens_cotadas_centavos,
      r.fornecedor IS NOT NULL AS discriminar_materiais
    FROM cotacao_contas_fornecedores acesso
    JOIN cotacao_destinos d ON d.fornecedor = acesso.fornecedor
    JOIN cotacoes p ON p.codigo = d.codigo
    JOIN cotacao_categorias c ON c.id = p.categoria
    LEFT JOIN cotacao_regras_comissao r ON r.fornecedor = d.fornecedor
    WHERE acesso.conta = ? AND acesso.fornecedor = ?
    ORDER BY p.criado_em DESC, p.codigo
  `).bind(conta, fornecedor).all();
  return results;
}

export async function registrarResposta(db, conta, { codigo, fornecedor, versao,
  precoCentavos, freteCentavos, prazoDias, materiaisCotados = null,
  lajesCentavos = null, ferragensCentavos = null }) {
  if (![versao, precoCentavos, freteCentavos, prazoDias].every(Number.isSafeInteger) ||
      versao < 0 || precoCentavos < 1 || freteCentavos < 0 || prazoDias < 0) {
    throw new TypeError('Resposta inválida.');
  }
  if ((lajesCentavos !== null || ferragensCentavos !== null) &&
      (![lajesCentavos, ferragensCentavos, freteCentavos].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000)
        || lajesCentavos + ferragensCentavos !== precoCentavos)) {
    throw new TypeError('Valores dos materiais inválidos.');
  }

  return db.prepare(`
    UPDATE cotacao_destinos
    SET preco_centavos = ?, frete_centavos = ?, prazo_dias = ?,
      lajes_cotadas_centavos = ?, ferragens_cotadas_centavos = ?, versao = versao + 1
    WHERE codigo = ? AND fornecedor = ? AND versao = ?
      AND (? IS NULL OR EXISTS (
        SELECT 1 FROM cotacoes p WHERE p.codigo = cotacao_destinos.codigo AND p.materiais = ?
      ))
      AND EXISTS (
        SELECT 1 FROM cotacao_contas_fornecedores WHERE conta = ? AND fornecedor = ?
      )
    RETURNING versao
  `).bind(precoCentavos, freteCentavos, prazoDias, lajesCentavos, ferragensCentavos, codigo, fornecedor, versao,
    materiaisCotados, materiaisCotados, conta, fornecedor).first();
}

export async function marcarRespostaLida(db, conta, { codigo, fornecedor, versao }) {
  if (!Number.isSafeInteger(versao) || versao < 1) throw new TypeError('Versão inválida.');
  return db.prepare(`
    UPDATE cotacao_destinos SET lida = versao
    WHERE codigo = ? AND fornecedor = ? AND versao = ?
      AND EXISTS (SELECT 1 FROM cotacoes WHERE codigo = ? AND conta = ?)
    RETURNING lida
  `).bind(codigo, fornecedor, versao, codigo, conta).first();
}
