export async function contaAdministrativa(conta, hashConfigurado) {
  if (!hashConfigurado) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(conta));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === hashConfigurado;
}

const texto = (dado, maximo) => typeof dado === 'string' && dado.trim().length > 0 && dado.length <= maximo;
const percentualValido = valor => Number.isInteger(valor) && valor >= 0 && valor <= 10000;

export async function gerenciarCadastro(db, conta, administrador, dados) {
  const { acao, codigo } = dados;
  if (acao === 'meuCadastroLoja') {
    return { dados: await db.prepare(`SELECT codigo, estado FROM cotacao_cadastros_loja
      WHERE conta = ? ORDER BY criado_em DESC, rowid DESC LIMIT 1`).bind(conta).first() };
  }
  if (acao === 'solicitarCadastroLoja') {
    const { nome, tipo, whatsapp, cidade, categorias } = dados;
    if (!texto(nome, 100) || !texto(cidade, 80) || !['loja', 'fabrica'].includes(tipo) ||
        typeof whatsapp !== 'string' || !/^[0-9()+ .-]{1,30}$/.test(whatsapp) ||
        !Array.isArray(categorias) || categorias.length < 1 || categorias.length > 20 ||
        !categorias.every(categoria => texto(categoria, 80))) throw new TypeError();
    const digitos = whatsapp.replace(/\D/g, '');
    const numero = digitos.length === 11 ? '55' + digitos : digitos;
    if (!/^55[1-9][0-9]9[0-9]{8}$/.test(numero)) throw new TypeError();
    const selecionadas = JSON.stringify([...new Set(categorias)]);
    const registro = await db.prepare(`INSERT INTO cotacao_cadastros_loja (codigo, conta, nome, tipo, whatsapp, cidade, categorias)
      SELECT ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM cotacao_contas_fornecedores WHERE conta = ?)
        AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS
          (SELECT 1 FROM cotacao_categorias c WHERE c.id = j.value AND c.ativa = 1))
      ON CONFLICT DO NOTHING RETURNING codigo, estado`)
      .bind('LOJA-' + crypto.randomUUID(), conta, nome.trim(), tipo, numero, cidade.trim(), selecionadas, conta, selecionadas).first();
    return registro ? { status: 201, dados: registro } :
      { status: 409, dados: { erro: 'Já existe um cadastro ou uma categoria está indisponível.' } };
  }
  if (!administrador) return { status: 403, dados: { erro: 'Área administrativa.' } };
  if (acao === 'listarCadastrosLoja') {
    return { dados: (await db.prepare(`SELECT codigo, nome, tipo, whatsapp, cidade, categorias, estado
      FROM cotacao_cadastros_loja ORDER BY estado = 'pendente' DESC, criado_em DESC, rowid DESC LIMIT 100`).all()).results };
  }
  const { estado, lajes, ferragens } = dados;
  if (!texto(codigo, 80) || !['aprovado', 'recusado'].includes(estado) ||
      (estado === 'aprovado' && (![lajes, ferragens].every(percentualValido)))) throw new TypeError();
  const registro = await db.prepare(`UPDATE cotacao_cadastros_loja
    SET estado = ?, decidido_por = ?, decidido_em = CURRENT_TIMESTAMP, lajes_bps = ?, ferragens_bps = ?
    WHERE codigo = ? AND estado = 'pendente'
      AND (? = 'recusado' OR (
        NOT EXISTS (SELECT 1 FROM cotacao_contas_fornecedores f WHERE f.conta = cotacao_cadastros_loja.conta)
        AND NOT EXISTS (SELECT 1 FROM json_each(cotacao_cadastros_loja.categorias) j WHERE NOT EXISTS
          (SELECT 1 FROM cotacao_categorias c WHERE c.id = j.value AND c.ativa = 1))))
    RETURNING codigo, estado`).bind(estado, conta, estado === 'aprovado' ? lajes : null,
      estado === 'aprovado' ? ferragens : null, codigo, estado).first();
  return registro ? { dados: registro } : { status: 409, dados: { erro: 'Solicitação ou categorias indisponíveis.' } };
}
