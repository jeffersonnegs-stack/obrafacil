const FRATELLI_PLANILHA = 'COLE_O_ID_DA_PLANILHA_DE_TESTE_AQUI';

function doGet() {
  return HtmlService.createHtmlOutput("<!doctype html>\n<html lang=\"pt-BR\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Cotação de materiais | Obra Fácil</title>\n<style>\nbody{margin:0;background:#eef2f5;color:#0b1f33;font:16px system-ui}main{max-width:34rem;margin:auto;padding:1rem}section,form{background:white;border-radius:12px;padding:1rem;margin:1rem 0}label{display:block;margin:.7rem 0}input,select,button{font:inherit}input,select{display:block;box-sizing:border-box;width:100%;padding:.6rem;border:1px solid #687787;border-radius:6px}button{background:#0b1f33;color:white;border:0;border-radius:6px;padding:.7rem 1rem}small{color:#45586a}[hidden]{display:none!important}\n</style>\n<main>\n<h1>Cotar materiais</h1>\n<p>Fratelli Ferro e Aço · Lajes e ferragens</p>\n<p><small>Simulação na planilha de teste. Use dados fictícios.</small></p>\n<form id=\"pedido\">\n<label>Bairro <input name=\"bairro\" required maxlength=\"80\"></label>\n<label>Produto <select name=\"produto\"></select></label>\n<label id=\"campo-enchimento\">Enchimento <select name=\"enchimento\"><option>EPS (isopor)</option><option>Cerâmica</option></select></label>\n<p id=\"ficha\" role=\"status\"></p>\n<label>Quantidade <span id=\"unidade\"></span><input name=\"quantidade\" type=\"number\"  ></label>\n<button type=\"button\" id=\"adicionar\">Adicionar à lista</button>\n<ul id=\"itens\"></ul>\n<p id=\"aviso\" role=\"status\"></p>\n<button>Gerar cotação</button>\n</form>\n<section id=\"cotacao\" hidden>\n<h2>Cotação <span id=\"codigo\"></span></h2>\n<p id=\"resumo\"></p>\n<form id=\"proposta\">\n<label id=\"campo-lajes\">Subtotal de lajes (R$) <input name=\"lajes\" type=\"number\" step=\"0.01\" min=\"0.01\" max=\"1000000\"></label>\n<label id=\"campo-ferragens\">Subtotal de ferragens (R$) <input name=\"ferragens\" type=\"number\" step=\"0.01\" min=\"0.01\" max=\"1000000\"></label>\n<label>Frete (R$) <input name=\"frete\" type=\"number\" step=\"0.01\" min=\"0\" max=\"1000000\" required></label>\n<label>Prazo de entrega (dias) <input name=\"prazo\" type=\"number\" min=\"1\" max=\"365\" step=\"1\" required></label>\n<button>Registrar proposta simulada</button>\n</form>\n<p id=\"total\" role=\"status\"></p>\n<button type=\"button\" id=\"confirmar\" hidden>Confirmar compra simulada</button>\n<p id=\"comissao\" role=\"status\"></p>\n</section>\n<section>\n<h2>Consultar cotação gravada</h2>\n<form id=\"consulta\">\n<label>Código da cotação <input name=\"codigo\" required maxlength=\"50\"></label>\n<button>Consultar</button>\n</form>\n<p id=\"resultado-consulta\" role=\"status\"></p>\n</section>\n</main>\n<script>\nconst catalogo = [\n  { nome: 'Laje H8', grupo: 'lajes', ficha: 'Treliça Gerdau 6.0/4.2/4.2', enchimento: true },\n  { nome: 'Laje H12', grupo: 'lajes', ficha: 'Treliça Gerdau 6.0/4.2/5.0', enchimento: true },\n  { nome: 'Laje H16', grupo: 'lajes', ficha: 'Treliça Gerdau 7.0/4.2/5.0 · enchimento a confirmar' },\n  { nome: 'Coluna 6 m · 4 barras de 5/16″', grupo: 'ferragens', ficha: 'Estribos 8 × 15 cm a cada 20 cm', preco: 108 },\n  { nome: 'Coluna 6 m · 4 barras de 3/8″', grupo: 'ferragens', ficha: 'Estribos 8 × 15 cm a cada 20 cm', preco: 126 },\n];\n\nconst obter = id => document.getElementById(id);\nconst pedido = obter('pedido');\nconst proposta = obter('proposta');\nconst confirmar = obter('confirmar');\nconst campos = pedido.elements;\nconst moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });\nconst itens = [];\nlet valores;\nlet dadosCompra;\nlet gravando = false;\n\nfunction comissoes(lajes, ferragens) {\n  return [Math.round(lajes * 12 / 100), Math.round(ferragens * 5 / 100)];\n}\n\nfunction atualizarProduto() {\n  const produto = catalogo[Number(campos.produto.value)];\n  const laje = produto.grupo === 'lajes';\n  obter('campo-enchimento').hidden = !produto.enchimento;\n  obter('unidade').textContent = laje ? '(m²)' : '(peças)';\n  campos.quantidade.min = campos.quantidade.step = laje ? '0.01' : '1';\n  campos.quantidade.max = '10000';\n  obter('ficha').textContent = produto.ficha + (laje\n    ? ' · Medida fictícia: módulo de 1 × 1 m. Peso fictício: 10 kg/m².'\n    : ' · Peso fictício: 20 kg/peça. Referência: ' + moeda.format(produto.preco) + '/peça.');\n}\n\nfunction invalidarCotacao() {\n  obter('cotacao').hidden = true;\n  valores = null;\n}\n\ncatalogo.forEach((produto, indice) => campos.produto.add(new Option(produto.nome, indice)));\ncampos.produto.addEventListener('change', atualizarProduto);\natualizarProduto();\nobter('adicionar').addEventListener('click', () => {\n  campos.quantidade.required = true;\n  const valida = campos.quantidade.reportValidity();\n  campos.quantidade.required = false;\n  if (!valida) return;\n  const produto = catalogo[Number(campos.produto.value)];\n  const quantidade = Number(campos.quantidade.value);\n  const variante = produto.enchimento ? ' · ' + campos.enchimento.value : '';\n  const unidade = produto.grupo === 'lajes' ? ' m²' : ' peça(s)';\n  const descricao = produto.nome + variante + ' · ' + quantidade.toLocaleString('pt-BR') + unidade;\n  const item = { produto, quantidade, descricao };\n  itens.push(item);\n  const li = document.createElement('li');\n  li.append(descricao + ' ');\n  const remover = document.createElement('button');\n  remover.type = 'button';\n  remover.textContent = 'Remover';\n  remover.addEventListener('click', () => {\n    itens.splice(itens.indexOf(item), 1);\n    li.remove();\n    invalidarCotacao();\n  });\n  li.append(remover);\n  obter('itens').append(li);\n  obter('aviso').textContent = '';\n  campos.quantidade.value = '';\n  invalidarCotacao();\n});\n\npedido.addEventListener('submit', evento => {\n  evento.preventDefault();\n  if (gravando) return;\n  if (!itens.length) {\n    obter('aviso').textContent = 'Adicione pelo menos um produto à lista.';\n    return;\n  }\n  obter('codigo').textContent = 'OF-' + crypto.randomUUID().toUpperCase();\n  obter('resumo').textContent = campos.bairro.value + ' · ' + itens.map(item => item.descricao).join(' / ');\n  obter('cotacao').hidden = false;\n  proposta.reset();\n  proposta.hidden = false;\n  for (const grupo of ['lajes', 'ferragens']) {\n    const temGrupo = itens.some(item => item.produto.grupo === grupo);\n    obter('campo-' + grupo).hidden = !temGrupo;\n    proposta.elements[grupo].required = temGrupo;\n    proposta.elements[grupo].disabled = !temGrupo;\n  }\n  if (!proposta.elements.ferragens.disabled) {\n    proposta.elements.ferragens.value = itens.reduce((soma, item) =>\n      soma + (item.produto.preco || 0) * item.quantidade, 0);\n  }\n  valores = null;\n  confirmar.hidden = true;\n  obter('total').textContent = '';\n  obter('comissao').textContent = '';\n});\n\nproposta.addEventListener('submit', evento => {\n  evento.preventDefault();\n  const dados = new FormData(proposta);\n  const centavos = campo => Math.round(Number(dados.get(campo)) * 100);\n  valores = [centavos('lajes'), centavos('ferragens')];\n  obter('total').textContent = 'Total com frete: ' + moeda.format((valores[0] + valores[1] + centavos('frete')) / 100)\n    + ' · Entrega: ' + dados.get('prazo') + ' dia(s)';\n  dadosCompra = { codigo: obter('codigo').textContent, bairro: campos.bairro.value,\n    lista: itens.map(item => item.descricao).join(' / '), lajes: valores[0],\n    ferragens: valores[1], frete: centavos('frete'), dias: Number(dados.get('prazo')) };\n  confirmar.hidden = false;\n});\n\nconfirmar.addEventListener('click', () => {\n  if (!valores || gravando) return;\n  gravando = confirmar.disabled = true;\n  google.script.run.withSuccessHandler(resultado => {\n    gravando = confirmar.disabled = false;\n    valores = null;\n    proposta.hidden = confirmar.hidden = true;\n    obter('comissao').textContent = 'Compra gravada. Comissão simulada: ' + moeda.format(resultado / 100)\n      + '. Código: ' + dadosCompra.codigo;\n  }).withFailureHandler(() => {\n    gravando = confirmar.disabled = false;\n    obter('comissao').textContent = 'Falha ao gravar. Tente novamente.';\n  }).registrarCompraFratelli(dadosCompra);\n});\nconst consulta = obter('consulta');\nconsulta.addEventListener('submit', evento => {\n  evento.preventDefault();\n  const botao = consulta.querySelector('button');\n  const saida = obter('resultado-consulta');\n  botao.disabled = true;\n  saida.textContent = 'Consultando…';\n  google.script.run.withSuccessHandler(registro => {\n    botao.disabled = false;\n    saida.textContent = registro\n      ? registro.codigo + ' · ' + registro.status + ' · Total: '\n        + moeda.format(registro.total) + ' · Entrega: ' + registro.dias\n        + ' dia(s) · Comissão simulada: ' + moeda.format(registro.comissao)\n      : 'Cotação não encontrada.';\n  }).withFailureHandler(() => {\n    botao.disabled = false;\n    saida.textContent = 'Confira o código e tente novamente.';\n  }).consultarCotacaoFratelli(consulta.elements.codigo.value);\n});\n</script>\n</html>\n")
    .setTitle('Cotação de teste | Fratelli')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function registrarCompraFratelli(dados) {
  if (!dados || typeof dados.codigo !== 'string' ||
      !/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(dados.codigo) ||
      ![dados.lajes, dados.ferragens, dados.frete].every(v =>
        Number.isSafeInteger(v) && v >= 0 && v <= 100000000) ||
      dados.lajes + dados.ferragens === 0 ||
      !Number.isInteger(dados.dias) || dados.dias < 1 || dados.dias > 365) {
    throw new Error('Dados inválidos.');
  }
  const textos = [[dados.bairro, 80], [dados.lista, 2000]].map(([valor, max]) => {
    if (typeof valor !== 'string' || !valor.trim() || valor.length > max) throw new Error('Preencha os campos.');
    return "'" + valor.trim();
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const planilha = SpreadsheetApp.openById(FRATELLI_PLANILHA);
    const aba = planilha.getSheetByName('Cotacoes_Catalogo_Teste') ||
      planilha.insertSheet('Cotacoes_Catalogo_Teste');
    if (aba.getLastRow() === 0) {
      aba.appendRow(['Código', 'Bairro', 'Materiais', 'Lajes (R$)', 'Ferragens (R$)',
        'Frete (R$)', 'Prazo (dias)', 'Comissão (R$)', 'Status']);
    }
    const existente = aba.getDataRange().getValues().find(linha => linha[0] === dados.codigo);
    if (existente) return Math.round(existente[7] * 100);
    const comissao = Math.round(dados.lajes * 12 / 100) + Math.round(dados.ferragens * 5 / 100);
    aba.appendRow([dados.codigo, ...textos, dados.lajes / 100, dados.ferragens / 100,
      dados.frete / 100, dados.dias, comissao / 100, 'Compra simulada confirmada']);
    SpreadsheetApp.flush();
    return comissao;
  } finally {
    lock.releaseLock();
  }
}

function consultarCotacaoFratelli(codigo) {
  codigo = typeof codigo === 'string' ? codigo.trim().toUpperCase() : '';
  if (!/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(codigo)) {
    throw new Error('Código inválido.');
  }
  const aba = SpreadsheetApp.openById(FRATELLI_PLANILHA).getSheetByName('Cotacoes_Catalogo_Teste');
  if (!aba || aba.getLastRow() < 2) return null;

  const celula = aba.getRange(2, 1, aba.getLastRow() - 1, 1)
    .createTextFinder(codigo).matchEntireCell(true).findNext();
  if (!celula) return null;

  const [lajes, ferragens, frete, dias, comissao, status] =
    aba.getRange(celula.getRow(), 4, 1, 6).getValues()[0];
  return { codigo, total: lajes + ferragens + frete, dias, comissao, status };
}
