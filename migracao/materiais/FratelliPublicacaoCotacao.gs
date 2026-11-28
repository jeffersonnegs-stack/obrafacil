// No projeto externo, a publicação de registros é feita pelo administrador no editor.
function consultarCotacaoPublicadaFratelli(codigo) {
  const conta = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  codigo = String(codigo || '').trim().toUpperCase();
  if (!conta || !/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(codigo)) return null;

  const salvo = PropertiesService.getScriptProperties().getProperty('fratelli:publicada:' + codigo);
  if (!salvo) return null;
  const registro = JSON.parse(salvo);
  if (registro.comprador !== conta) return null;
  return {
    codigo,
    materiais: registro.materiais,
    frete: registro.frete,
    prazo: registro.prazo,
    total: registro.total,
  };
}

function prepararPublicacaoFratelli_(linha) {
  const [codigo, , materiais, lajes, ferragens, frete, prazo, , , email] = linha;
  const comprador = String(email || '').trim().toLowerCase();
  if (typeof codigo !== 'string' ||
      !/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(codigo) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(comprador) ||
      typeof materiais !== 'string' || !materiais.trim() ||
      ![lajes, ferragens, frete].every(v => Number.isFinite(v) && v >= 0) ||
      !Number.isInteger(prazo) || prazo < 1) {
    throw new Error('Confira a cotação e a conta compradora.');
  }
  const totalCentavos = [lajes, ferragens, frete]
    .reduce((soma, valor) => soma + Math.round(valor * 100), 0);
  return {
    chave: 'fratelli:publicada:' + codigo,
    valor: JSON.stringify({ comprador, materiais, frete, prazo, total: totalCentavos / 100 }),
  };
}

 // Rode pelo editor do projeto externo, com a conta administradora.
function importarCotacaoFratelli_(linha) {
  const config = PropertiesService.getScriptProperties();
  const admin = (config.getProperty('FRATELLI_TESTE_ADMIN') || '').trim().toLowerCase();
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!admin || email !== admin) throw new Error('Acesso administrativo necessário.');
  const publicacao = prepararPublicacaoFratelli_(linha);
  config.setProperty(publicacao.chave, publicacao.valor);
}

// Entrada para um projeto Web App isolado, executado como o visitante.
function doGet(e) {
  const cotacao = consultarCotacaoPublicadaFratelli(e && e.parameter && e.parameter.codigo);
  if (!cotacao) return HtmlService.createHtmlOutput('<h1>Cotação não encontrada.</h1>');
  const escapar = texto => String(texto).replace(/&/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const linhas = [
    'Materiais: ' + cotacao.materiais,
    'Frete: ' + moeda.format(cotacao.frete),
    'Prazo: ' + cotacao.prazo + ' dia(s)',
    'Total: ' + moeda.format(cotacao.total),
  ];
  return HtmlService.createHtmlOutput('<main><h1>Minha cotação</h1>' +
    linhas.map(linha => '<p>' + escapar(linha) + '</p>').join('') + '</main>')
    .setTitle('Minha cotação | Fratelli')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
