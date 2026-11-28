// Projeto de teste separado. Configure os dois e-mails em Propriedades do script.
const COTACAO_EXTERNA_TESTE = Object.freeze({
  materiais: '2 m² de laje H8', frete: 10, prazo: 3, total: 110,
});

function doGet() {
  const dados = consultarFratelliAcessoExterno();
  if (!dados) return HtmlService.createHtmlOutput('Conta não autorizada para o teste.');
  const linhas = [
    '<h1>Minha cotação de teste</h1>',
    '<p>Materiais: ' + dados.materiais + '</p>',
    '<p>Frete: R$ ' + dados.frete.toFixed(2) + '</p>',
    '<p>Prazo: ' + dados.prazo + ' dias</p>',
    '<p>Total: R$ ' + dados.total.toFixed(2) + '</p>',
  ];
  if ('comissao' in dados) linhas.push('<p>Comissão de teste: R$ ' + dados.comissao.toFixed(2) + '</p>');
  return HtmlService.createHtmlOutput(linhas.join('\n'))
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function consultarFratelliAcessoExterno() {
  const papel = papelFratelliAcessoExterno_(
    Session.getActiveUser().getEmail(), PropertiesService.getScriptProperties());
  if (!papel) return null;
  if (papel === 'admin') return consultarComissaoFratelliAcessoExterno();
  return { ...COTACAO_EXTERNA_TESTE };
}

function consultarComissaoFratelliAcessoExterno() {
  const papel = papelFratelliAcessoExterno_(
    Session.getActiveUser().getEmail(), PropertiesService.getScriptProperties());
  if (papel !== 'admin') throw new Error('Acesso administrativo necessário.');
  return { ...COTACAO_EXTERNA_TESTE, comissao: 12 };
}

function papelFratelliAcessoExterno_(email, config) {
  const normalizar = valor => (valor || '').trim().toLowerCase();
  const atual = normalizar(email);
  const admin = normalizar(config.getProperty('FRATELLI_TESTE_ADMIN'));
  const comprador = normalizar(config.getProperty('FRATELLI_TESTE_COMPRADOR'));
  if (!atual || !admin || !comprador || admin === comprador) return null;
  if (atual === admin) return 'admin';
  return atual === comprador ? 'comprador' : null;
}
