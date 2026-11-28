// Acrescente este módulo ao projeto privado da Fratelli.
function vincularCompradorFratelli(codigo, email) {
  exigirAdministradorFratelli_();
  email = normalizarCompradorFratelli_(email);
  if (!email) throw new Error('Informe um e-mail válido.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const alvo = localizarTitularFratelli_(codigo);
    if (!alvo) throw new Error('Cotação não encontrada.');
    const coluna = alvo.aba.getRange(1, 10);
    const cabecalho = coluna.getValue();
    if (cabecalho && cabecalho !== 'Conta compradora') {
      throw new Error('A coluna da conta compradora precisa ser revisada.');
    }
    const celula = alvo.aba.getRange(alvo.linha, 10);
    const atual = celula.getValue();
    if (atual && atual !== email) throw new Error('A cotação já está vinculada a outra conta.');
    if (!cabecalho) coluna.setValue('Conta compradora');
    if (!atual) celula.setValue(email);
    SpreadsheetApp.flush();
    return { codigo: alvo.codigo, vinculado: true };
  } finally {
    lock.releaseLock();
  }
}

function consultarCotacaoDaContaFratelli(codigo) {
  const email = normalizarCompradorFratelli_(Session.getActiveUser().getEmail());
  if (!email) return null;
  const alvo = localizarTitularFratelli_(codigo);
  if (!alvo || alvo.aba.getRange(1, 10).getValue() !== 'Conta compradora') return null;
  const [bairro, lista, lajes, ferragens, frete, dias, , status, comprador] =
    alvo.aba.getRange(alvo.linha, 2, 1, 9).getValues()[0];
  if (comprador !== email) return null;
  return { codigo: alvo.codigo, bairro, lista, lajes, ferragens, frete,
    dias, total: lajes + ferragens + frete, status };
}

function localizarTitularFratelli_(codigo) {
  codigo = typeof codigo === 'string' ? codigo.trim().toUpperCase() : '';
  if (!/^OF-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(codigo)) return null;
  const aba = SpreadsheetApp.openById(FRATELLI_PLANILHA).getSheetByName('Cotacoes_Catalogo_Teste');
  if (!aba || aba.getLastRow() < 2) return null;
  const celula = aba.getRange(2, 1, aba.getLastRow() - 1, 1)
    .createTextFinder(codigo).matchEntireCell(true).findNext();
  return celula ? { aba, codigo, linha: celula.getRow() } : null;
}

function normalizarCompradorFratelli_(valor) {
  const email = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  return /^[a-z0-9][a-z0-9.!#$%&'*+/=?^_`{|}~-]*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) ? email : '';
}
