const codigoPedido = /^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const versaoResposta = /^[A-Za-z0-9_-]{1,128}$/;

// Chamado somente por serviços internos com contas verificadas.
export async function criarPedidoCliente(db, { conta, codigo, materiais, fornecedorId }) {
  if (typeof conta !== 'string' || !conta || conta.length > 255 ||
      typeof codigo !== 'string' || !codigoPedido.test(codigo) ||
      typeof fornecedorId !== 'string' || !fornecedorId || fornecedorId.length > 128 ||
      typeof materiais !== 'string' || !materiais.trim() || materiais.length > 2000) {
    throw new TypeError('Pedido inválido.');
  }

  const pedido = await db.prepare(
    `INSERT INTO pedidos_clientes (codigo, conta_google, materiais, fornecedor_id)
     SELECT ?, ?, ?, id FROM fornecedores_pedidos WHERE id = ?
     ON CONFLICT(codigo) DO UPDATE SET codigo = excluded.codigo
       WHERE pedidos_clientes.conta_google = excluded.conta_google
         AND pedidos_clientes.materiais = excluded.materiais
         AND pedidos_clientes.fornecedor_id = excluded.fornecedor_id
     RETURNING codigo`,
  ).bind(codigo, conta, materiais.trim(), fornecedorId).first();
  return Boolean(pedido);
}

export async function registrarRespostaFornecedor(db, { codigo, anterior, versao, resposta, contaFornecedor }) {
  if (typeof contaFornecedor !== 'string' || !contaFornecedor || contaFornecedor.length > 255 ||
      typeof codigo !== 'string' || !codigoPedido.test(codigo) ||
      typeof versao !== 'string' || !versaoResposta.test(versao) || anterior === versao ||
      !(anterior === null || typeof anterior === 'string' && versaoResposta.test(anterior)) ||
      typeof resposta !== 'string' || !resposta.trim() || resposta.length > 4000) {
    throw new TypeError('Resposta inválida.');
  }

  const texto = resposta.trim();
  const [gravacao, aviso] = await db.batch([
    db.prepare(
      `UPDATE pedidos_clientes
         SET resposta = ?, versao_resposta = ?, atualizado_em = CURRENT_TIMESTAMP
       WHERE codigo = ? AND versao_resposta IS ?
       AND EXISTS (
         SELECT 1 FROM contas_fornecedores_pedidos membro
         WHERE membro.fornecedor_id = pedidos_clientes.fornecedor_id AND membro.conta_google = ?
       )
         AND NOT EXISTS (
           SELECT 1 FROM fila_avisos_pedidos WHERE codigo = ? AND versao = ?
         )`,
    ).bind(texto, versao, codigo, anterior, contaFornecedor, codigo, versao),
    db.prepare(
      `INSERT INTO fila_avisos_pedidos (codigo, versao)
       SELECT codigo, versao_resposta FROM pedidos_clientes
       WHERE codigo = ? AND versao_resposta = ? AND resposta = ?
       AND EXISTS (
         SELECT 1 FROM contas_fornecedores_pedidos membro
         WHERE membro.fornecedor_id = pedidos_clientes.fornecedor_id AND membro.conta_google = ?
       )
       ON CONFLICT(codigo, versao) DO NOTHING`,
    ).bind(codigo, versao, texto, contaFornecedor),
  ]);
  if (gravacao.meta.changes || aviso.meta.changes) return 'registrada';

  const repetida = await db.prepare(
    `SELECT 1 FROM pedidos_clientes WHERE codigo = ? AND versao_resposta = ? AND resposta = ?
     AND EXISTS (
         SELECT 1 FROM contas_fornecedores_pedidos membro
         WHERE membro.fornecedor_id = pedidos_clientes.fornecedor_id AND membro.conta_google = ?
       )`,
  ).bind(codigo, versao, texto, contaFornecedor).first();
  return repetida ? 'ja-registrada' : 'conflito';
}

export async function listarDestinatariosAviso(db, { codigo, versao }) {
  const { results } = await db.prepare(
    `SELECT aparelhos.token
       FROM fila_avisos_pedidos fila
       JOIN pedidos_clientes pedido ON pedido.codigo = fila.codigo
       JOIN aparelhos_pedidos aparelhos ON aparelhos.conta_google = pedido.conta_google
      WHERE fila.codigo = ? AND fila.versao = ? AND fila.processado_em IS NULL
        AND pedido.versao_resposta = fila.versao AND pedido.versao_lida IS NOT fila.versao`,
  ).bind(codigo, versao).all();
  return results.map(({ token }) => token);
}
