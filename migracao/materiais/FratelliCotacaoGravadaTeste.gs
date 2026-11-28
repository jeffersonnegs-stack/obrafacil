// Use em um projeto separado, executado como o usuário que acessa o app.
function lerCotacaoIsolada_(codigo, email, buscar) {
  if (!email || typeof codigo !== 'string' || !/^OF-TESTE-[A-Z0-9]{8}$/.test(codigo)) return null;
  const registro = buscar(codigo);
  if (!registro || registro.comprador !== email.trim().toLowerCase()) return null;
  const { materiais, frete, prazo, total } = registro;
  return { codigo, materiais, frete, prazo, total };
}

function consultarCotacaoGravadaTeste(codigo) {
  const config = PropertiesService.getScriptProperties();
  return lerCotacaoIsolada_(codigo, Session.getActiveUser().getEmail(), id => {
    const salvo = config.getProperty('cotacao:' + id);
    return salvo ? JSON.parse(salvo) : null;
  });
}

function prepararCotacoesFicticias_() {
  const config = PropertiesService.getScriptProperties();
  const comprador = (config.getProperty('FRATELLI_TESTE_COMPRADOR') || '').trim().toLowerCase();
  const admin = (config.getProperty('FRATELLI_TESTE_ADMIN') || '').trim().toLowerCase();
  if (!comprador || !admin || comprador === admin || Session.getActiveUser().getEmail().toLowerCase() !== admin) {
    throw new Error('Configure as duas contas distintas e execute como administrador.');
  }
  config.setProperties({
    'cotacao:OF-TESTE-00000001': JSON.stringify({ comprador, materiais: '2 m² de laje H8', frete: 10, prazo: 3, total: 110, comissao: 12 }),
    'cotacao:OF-TESTE-00000002': JSON.stringify({ comprador: admin, materiais: '1 coluna de teste', frete: 20, prazo: 4, total: 128, comissao: 5.4 }),
  });
}
