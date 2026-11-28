const FRATELLI_PLANILHA = 'COLE_O_ID_DA_PLANILHA_DE_TESTE_AQUI';

function doGet() {
  return HtmlService.createHtmlOutput("<!doctype html>\n<html lang=\"pt-BR\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Cotação de materiais | Obra Fácil</title>\n<style>\nbody{margin:0;background:#eef2f5;color:#0b1f33;font:16px system-ui}main{max-width:34rem;margin:auto;padding:1rem}section,form{background:white;border-radius:12px;padding:1rem;margin:1rem 0}label{display:block;margin:.7rem 0}input,textarea,button{font:inherit}input,textarea{display:block;box-sizing:border-box;width:100%;padding:.6rem;border:1px solid #687787;border-radius:6px}button{background:#0b1f33;color:white;border:0;border-radius:6px;padding:.7rem 1rem}small{color:#45586a}\n</style>\n<main>\n<h1>Cotar materiais</h1>\n<p>Fratelli Ferro e Aço · Lajes e ferragens</p>\n<p><small>Simulação com gravação na planilha de teste. Use dados fictícios.</small></p>\n<form id=\"pedido\">\n<label>Bairro <input name=\"bairro\" required maxlength=\"80\"></label>\n<label>Lista de materiais <textarea name=\"itens\" required maxlength=\"1000\" placeholder=\"Ex.: 20 m² de laje e 12 barras de ferragem\"></textarea></label>\n<button>Gerar cotação</button>\n</form>\n<section id=\"cotacao\" hidden>\n<h2>Cotação <span id=\"codigo\"></span></h2>\n<p id=\"resumo\"></p>\n<form id=\"proposta\">\n<label>Materiais (R$) <input name=\"materiais\" type=\"number\" step=\"0.01\" min=\"0.01\" max=\"1000000\" required></label>\n<label>Frete (R$) <input name=\"frete\" type=\"number\" step=\"0.01\" min=\"0\" max=\"1000000\" required></label>\n<label>Prazo de entrega <input name=\"prazo\" required maxlength=\"80\"></label>\n<button>Registrar proposta simulada</button>\n</form>\n<p id=\"total\" role=\"status\"></p>\n<button type=\"button\" id=\"confirmar\" hidden>Confirmar compra simulada</button>\n<p id=\"comissao\" role=\"status\"></p>\n</section>\n</main>\n<script>\nconst pedido = document.querySelector('#pedido');\nconst proposta = document.querySelector('#proposta');\nconst confirmar = document.querySelector('#confirmar');\nconst total = document.querySelector('#total');\nconst comissao = document.querySelector('#comissao');\nconst moeda = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});\nlet valorMateriais;\nlet dadosCompra;\nlet confirmada = false;\npedido.addEventListener('submit', evento => {\n  evento.preventDefault();\n  if (confirmar.disabled) return;\n  const dados = new FormData(pedido);\n  document.querySelector('#codigo').textContent = 'OF-' + crypto.randomUUID().toUpperCase();\n  document.querySelector('#resumo').textContent = dados.get('bairro') + ' · ' + dados.get('itens');\n  document.querySelector('#cotacao').hidden = false;\n  proposta.reset();\n  proposta.hidden = false;\n  confirmar.hidden = true;\n  total.textContent = '';\n  comissao.textContent = '';\n  confirmada = false;\n});\nproposta.addEventListener('submit', evento => {\n  evento.preventDefault();\n  if (confirmada || confirmar.disabled) return;\n  const dados = new FormData(proposta);\n  valorMateriais = Math.round(Number(dados.get('materiais')) * 100);\n  const frete = Math.round(Number(dados.get('frete')) * 100);\n  const itens = new FormData(pedido);\n  dadosCompra = {\n    codigo: document.querySelector('#codigo').textContent,\n    bairro: itens.get('bairro'), lista: itens.get('itens'),\n    materiais: valorMateriais, frete, prazo: dados.get('prazo'),\n  };\n  total.textContent = 'Total com frete: ' + moeda.format((valorMateriais + frete) / 100)\n    + ' · Entrega: ' + dados.get('prazo');\n  confirmar.hidden = false;\n});\nconfirmar.addEventListener('click', () => {\n  if (confirmada) return;\n  confirmar.disabled = true;\n  comissao.textContent = 'Gravando na planilha de teste…';\n  google.script.run\n    .withSuccessHandler(resultado => {\n      confirmada = true;\n      proposta.hidden = true;\n      confirmar.hidden = true;\n      confirmar.disabled = false;\n      comissao.textContent = 'Compra simulada gravada. Comissão: ' + moeda.format(resultado / 100);\n    })\n    .withFailureHandler(() => {\n      confirmar.disabled = false;\n      comissao.textContent = 'Não foi possível gravar. Toque para tentar novamente.';\n    })\n    .registrarCompraFratelli(dadosCompra);\n});\n</script>\n</html>\n")
    .setTitle('Cotação de teste | Fratelli Ferro e Aço')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function registrarCompraFratelli(dados) {
  if (!dados || typeof dados.codigo !== 'string' ||
      !/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(dados.codigo) ||
      !Number.isSafeInteger(dados.materiais) || dados.materiais < 1 || dados.materiais > 100000000 ||
      !Number.isSafeInteger(dados.frete) || dados.frete < 0 || dados.frete > 100000000) {
    throw new Error('Dados inválidos.');
  }
  const textos = [[dados.bairro, 80], [dados.lista, 1000], [dados.prazo, 80]].map(([valor, max]) => {
    if (typeof valor !== 'string' || !valor.trim() || valor.length > max) throw new Error('Preencha os campos.');
    return "'" + valor.trim();
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const aba = SpreadsheetApp.openById(FRATELLI_PLANILHA).getSheetByName('Cotacoes_Fratelli_Teste');
    const existente = aba.getDataRange().getValues().find(linha => linha[0] === dados.codigo);
    if (existente) return Math.round(existente[8] * 100);
    const comissao = Math.round(dados.materiais * 3 / 100);
    aba.appendRow([dados.codigo, 'Fratelli Ferro e Aço', textos[0], textos[1],
      dados.materiais / 100, dados.frete / 100, textos[2], 'Compra simulada confirmada', comissao / 100, 0.03]);
    SpreadsheetApp.flush();
    return comissao;
  } finally {
    lock.releaseLock();
  }
}
