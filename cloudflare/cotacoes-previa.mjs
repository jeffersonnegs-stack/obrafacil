// Passe apenas a identidade autenticada pelo servidor em conta.
const atendimento = `
  FROM cotacao_atendimento a
  JOIN cotacao_categorias c ON c.id = a.categoria AND c.ativa = 1
  JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
  WHERE a.categoria = ? AND a.cidade = ? AND (? IS NULL OR f.id = ?)
`;

const normalizarCidade = cidade => cidade.normalize('NFD').replace(/\p{M}/gu, '')
  .trim().replace(/\s+/g, ' ').toLowerCase();

export const itensDoDestino = `CASE WHEN d.indices_itens_json IS NULL THEN p.itens_json ELSE (
  SELECT json_group_array(json(item))
  FROM (SELECT json_extract(p.itens_json, '$[' || value || ']') AS item
    FROM json_each(d.indices_itens_json) ORDER BY key)
) END`;

function resumoItens(itens, observacao) {
  const linhas = itens.map(i => i.produto + ' — ' + i.quantidade +
    (i.unidade ? ' ' + i.unidade : '') + (i.medidas ? ' · ' + i.medidas : ''));
  if (observacao) linhas.push('Observação: ' + observacao);
  return linhas.join('\n');
}

export async function distribuirCotacao(db, conta, {
  cidade, bairro = null, itens, observacao = '', fornecedor = null, aceitarSemDestino = [], aceitarOutrasLojas = [],
}) {
  const limpos = JSON.parse(codificarItens(itens));
  const candidatos = limpos.map((item, i) => ({ ...item, categoria: itens[i].categoria }));
  if (candidatos.some(i => typeof i.categoria !== 'string' || !i.categoria || i.categoria.length > 80) ||
      !Array.isArray(aceitarSemDestino) || !aceitarSemDestino.every(Number.isSafeInteger) ||
      !Array.isArray(aceitarOutrasLojas) || !aceitarOutrasLojas.every(chave => typeof chave === 'string')) throw new TypeError();
  const { results } = await db.prepare(`
    SELECT i.key AS indice, a.fornecedor, f.nome
    FROM json_each(?) i
    JOIN cotacao_atendimento a ON a.categoria = i.value ->> '$.categoria'
    JOIN cotacao_categorias c ON c.id = a.categoria AND c.ativa = 1
    JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
    WHERE a.cidade = ?
      AND EXISTS (
        SELECT 1 FROM cotacao_produtos cp WHERE cp.fornecedor = a.fornecedor AND cp.categoria = a.categoria
          AND lower(cp.nome) = lower(i.value ->> '$.produto') AND cp.unidade = i.value ->> '$.unidade'
          AND cp.variacao = COALESCE(i.value ->> '$.variacao', '')
      )
    ORDER BY i.key, a.fornecedor
  `).bind(JSON.stringify(candidatos), normalizarCidade(cidade)).all();
  const preferidos = new Set(results.filter(r => r.fornecedor === fornecedor).map(r => r.indice));
  const destinosEscolhidos = results.filter(r => !preferidos.has(r.indice) || r.fornecedor === fornecedor);
  const alternativas = fornecedor ? destinosEscolhidos.filter(r => r.fornecedor !== fornecedor).map(r => ({
    chave: r.indice + ':' + r.fornecedor, produto: candidatos[r.indice].produto, loja: r.nome,
  })) : [];
  const atendidos = new Set(destinosEscolhidos.map(r => r.indice));
  const semDestino = candidatos.flatMap((item, indice) => atendidos.has(indice) ? [] : [{ indice, produto: item.produto }]);
  const autorizadas = new Set(aceitarOutrasLojas);
  if (!atendidos.size || semDestino.some(i => !aceitarSemDestino.includes(i.indice)) ||
      alternativas.some(i => !autorizadas.has(i.chave))) return { semDestino, alternativas };
  const grupos = new Map();
  const posicoes = new Map();
  for (const [indice, item] of candidatos.entries()) {
    if (!atendidos.has(indice)) continue;
    if (!grupos.has(item.categoria)) grupos.set(item.categoria, { itens: [], destinos: new Map() });
    const grupo = grupos.get(item.categoria);
    posicoes.set(indice, grupo.itens.length);
    grupo.itens.push(limpos[indice]);
  }
  for (const { indice, fornecedor } of destinosEscolhidos) {
    const { destinos } = grupos.get(candidatos[indice].categoria);
    if (!destinos.has(fornecedor)) destinos.set(fornecedor, []);
    destinos.get(fornecedor).push(posicoes.get(indice));
  }
  const lote = 'OF-' + crypto.randomUUID().toUpperCase();
  const codigos = [];
  const operacoes = [];
  for (const [categoria, grupo] of grupos) {
    const codigo = grupos.size === 1 ? lote : 'OF-' + crypto.randomUUID().toUpperCase();
    codigos.push(codigo);
    operacoes.push(db.prepare(`
      INSERT INTO cotacoes (codigo, conta, categoria, cidade, materiais, itens_json, lote, observacao, bairro)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(codigo, conta, categoria, cidade.trim(), resumoItens(grupo.itens, observacao),
      JSON.stringify(grupo.itens), lote, observacao, bairro?.trim() ?? null));
    operacoes.push(db.prepare(`
      INSERT INTO cotacao_destinos (codigo, fornecedor, indices_itens_json)
      SELECT ?, key, value FROM json_each(?)
    `).bind(codigo, JSON.stringify(Object.fromEntries(grupo.destinos))));
  }
  await db.batch(operacoes);
  return { codigo: lote, codigos };
}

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

function codificarItens(itens) {
  if (itens === null) return null;
  if (itens !== null && (!Array.isArray(itens) || !itens.length || itens.length > 50 ||
      itens.some(i => !i || typeof i.produto !== 'string' || !i.produto.trim() || i.produto.length > 250 ||
        !Number.isFinite(i.quantidade) || i.quantidade <= 0 ||
        typeof i.unidade !== 'string' || i.unidade.length > 30 ||
        typeof i.medidas !== 'string' || i.medidas.length > 120 ||
        (i.variacao != null && (typeof i.variacao !== 'string' || i.variacao.length > 250))))) {
    throw new TypeError('Itens inválidos.');
  }
  return JSON.stringify(itens.map(({ produto, quantidade, unidade, medidas, variacao }) =>
    ({ produto, quantidade, unidade, medidas, variacao })));
}

export async function criarCotacao(db, conta, { categoria, cidade, materiais, itens = null, fornecedor = null }) {
  const codigo = 'OF-' + crypto.randomUUID().toUpperCase();
  const regiao = normalizarCidade(cidade);
  const texto = materiais.trim();
  if (!conta || !regiao || !texto || texto.length > 1000 || fornecedor === '') {
    throw new TypeError('Cotação inválida.');
  }

  const destinos = [categoria, regiao, fornecedor, fornecedor];
  const [pedido, enviados] = await db.batch([
    db.prepare(`
      INSERT INTO cotacoes (codigo, conta, categoria, cidade, materiais, itens_json)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 ${atendimento})
    `).bind(codigo, conta, categoria, cidade.trim(), texto, codificarItens(itens), ...destinos),
    db.prepare(`
      INSERT INTO cotacao_destinos (codigo, fornecedor)
      SELECT ?, f.id ${atendimento}
    `).bind(codigo, ...destinos),
  ]);
  return pedido.meta.changes ? { codigo, totalFornecedores: enviados.meta.changes } : null;
}

export async function listarCotacoesCliente(db, conta) {
  const { results } = await db.prepare(`
    SELECT p.codigo, p.lote, p.materiais, p.cidade, p.bairro, c.nome AS categoria,
      f.id AS fornecedor, f.nome AS nome_fornecedor, contato.whatsapp AS whatsapp_loja,
      d.preco_centavos, d.frete_centavos, d.prazo_dias, d.versao, p.itens_json, d.precos_itens_json,
      ${itensDoDestino} AS itens_cotados_json,
      d.versao > d.lida AS nao_lida, v.status AS status_venda, v.entregue_em, v.fluxo_cobranca, v.forma_pagamento, v.instrucao_pagamento, v.pago_em, v.encerramento,
      r.fornecedor IS NOT NULL AS pode_sinalizar_venda
    FROM cotacoes p
    JOIN cotacao_categorias c ON c.id = p.categoria
    JOIN cotacao_destinos d ON d.codigo = p.codigo
    JOIN cotacao_fornecedores f ON f.id = d.fornecedor
    LEFT JOIN cotacao_contato_loja contato ON contato.fornecedor = f.id
    LEFT JOIN cotacao_vendas v ON v.codigo = d.codigo AND v.fornecedor = d.fornecedor
    LEFT JOIN cotacao_regras_comissao r ON r.fornecedor = d.fornecedor
    WHERE p.conta = ?
    ORDER BY p.criado_em DESC, p.codigo, f.nome
  `).bind(conta).all();
  return results;
}

export async function editarCotacao(db, conta, { codigo, materiais, materiaisAnteriores, itens = null }) {
  return db.prepare(`
    UPDATE cotacoes SET materiais = ?, itens_json = ?, revisao_itens = revisao_itens + 1,
      observacao = CASE WHEN lote IS NULL THEN observacao ELSE ? END
    WHERE codigo = ? AND conta = ? AND materiais = ?
      AND NOT EXISTS (SELECT 1 FROM cotacao_destinos d WHERE d.codigo = cotacoes.codigo AND d.versao > 0)
      AND NOT EXISTS (SELECT 1 FROM cotacao_vendas v WHERE v.codigo = cotacoes.codigo)
    RETURNING codigo
      AND (lote IS NULL OR (
        json_array_length(itens_json) = json_array_length(?) AND NOT EXISTS (
          SELECT 1 FROM json_each(itens_json) i JOIN json_each(?) j ON j.key=i.key
          WHERE (i.value ->> '$.produto') IS NOT (j.value ->> '$.produto')
             OR (i.value ->> '$.unidade') IS NOT (j.value ->> '$.unidade')
             OR (i.value ->> '$.variacao') IS NOT (j.value ->> '$.variacao')
        )
      ))
  `).bind(materiais.trim(), codificarItens(itens), argumentosObservacao(materiais, itens),
    codigo, conta, materiaisAnteriores, codificarItens(itens), codificarItens(itens)).first();
}

function argumentosObservacao(materiais, itens) {
  return itens ? materiais.split('\n').slice(itens.length).join('\n').replace(/^Observação: /, '') : null;
}

export async function listarCotacoesFornecedor(db, conta, fornecedor) {
  const { results } = await db.prepare(`
    SELECT p.codigo, p.materiais, p.cidade, p.bairro, c.nome AS categoria,
      d.preco_centavos, d.frete_centavos, d.prazo_dias, d.versao,
      ${itensDoDestino} AS itens_json, d.precos_itens_json, p.lote, p.observacao, p.revisao_itens, v.status AS status_venda, v.entregue_em,
      v.fluxo_cobranca, v.forma_pagamento, v.instrucao_pagamento, v.pago_em, v.encerramento
    FROM cotacao_contas_fornecedores acesso
    JOIN cotacao_destinos d ON d.fornecedor = acesso.fornecedor
    JOIN cotacoes p ON p.codigo = d.codigo
    JOIN cotacao_categorias c ON c.id = p.categoria
    JOIN cotacao_fornecedores f ON f.id = d.fornecedor AND f.ativo = 1
    LEFT JOIN cotacao_vendas v ON v.codigo = d.codigo AND v.fornecedor = d.fornecedor
    WHERE acesso.conta = ? AND acesso.fornecedor = ?
    ORDER BY p.criado_em DESC, p.codigo
  `).bind(conta, fornecedor).all();
  return results.map(row => row.lote ? { ...row, materiais: resumoItens(JSON.parse(row.itens_json), row.observacao) } : row);
}

export async function registrarResposta(db, conta, { codigo, fornecedor, versao,
  precoCentavos, freteCentavos, prazoDias, materiaisCotados = null,
  lajesCentavos = null, ferragensCentavos = null, precosItens = null, revisaoItens = null }) {
  if (![versao, precoCentavos, freteCentavos, prazoDias].every(Number.isSafeInteger) ||
      versao < 0 || precoCentavos < 1 || freteCentavos < 0 || prazoDias < 0) {
    throw new TypeError('Resposta inválida.');
  }
  if (precosItens !== null && (!Array.isArray(precosItens) || !precosItens.length || precosItens.length > 50 ||
      !precosItens.every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000) ||
      precosItens.reduce((total, v) => total + v, 0) !== precoCentavos)) {
    throw new TypeError('Preços dos itens inválidos.');
  }
  if ((lajesCentavos !== null || ferragensCentavos !== null) &&
      (![lajesCentavos, ferragensCentavos, freteCentavos].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000)
        || lajesCentavos + ferragensCentavos !== precoCentavos)) {
    throw new TypeError('Valores dos materiais inválidos.');
  }

  return db.prepare(`
    UPDATE cotacao_destinos
    SET preco_centavos = ?, frete_centavos = ?, prazo_dias = ?,
      lajes_cotadas_centavos = ?, ferragens_cotadas_centavos = ?, precos_itens_json = ?, versao = versao + 1
    WHERE codigo = ? AND fornecedor = ? AND versao = ?
      AND NOT EXISTS (
        SELECT 1 FROM cotacao_vendas v WHERE v.codigo = cotacao_destinos.codigo AND v.fornecedor = cotacao_destinos.fornecedor
      )
      AND EXISTS (SELECT 1 FROM cotacoes p WHERE p.codigo = cotacao_destinos.codigo
        AND (p.lote IS NULL OR p.revisao_itens = ?)
        AND ((p.itens_json IS NULL AND ? IS NULL) OR
          json_array_length(COALESCE(cotacao_destinos.indices_itens_json,p.itens_json)) = ?))
      AND (? IS NULL OR EXISTS (
        SELECT 1 FROM cotacoes p WHERE p.codigo = cotacao_destinos.codigo AND p.materiais = ?
      ))
      AND EXISTS (
        SELECT 1 FROM cotacao_contas_fornecedores a
        JOIN cotacao_fornecedores f ON f.id = a.fornecedor AND f.ativo = 1
        WHERE a.conta = ? AND a.fornecedor = ?
      )
    RETURNING versao
  `).bind(precoCentavos, freteCentavos, prazoDias, lajesCentavos, ferragensCentavos,
    precosItens ? JSON.stringify(precosItens) : null, codigo, fornecedor, versao, revisaoItens,
    precosItens?.length ?? null, precosItens?.length ?? null,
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
