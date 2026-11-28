// Execute em um Apps Script vinculado a uma planilha exclusiva de testes.
const FRATELLI_TESTE = 'Cotacoes_Fratelli_Teste';

function simularCotacaoFratelli() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const planilha = SpreadsheetApp.getActiveSpreadsheet();
    const aba = planilha.getSheetByName(FRATELLI_TESTE) || planilha.insertSheet(FRATELLI_TESTE);
    if (aba.getLastRow() === 0) {
      aba.appendRow(['Código', 'Loja', 'Bairro fictício', 'Lista', 'Materiais (R$)', 'Frete (R$)', 'Entrega', 'Status', 'Comissão simulada (R$)']);
    }
    const codigo = 'OF-FRATELLI-TESTE-001';
    const registros = aba.getDataRange().getValues();
    const indice = registros.findIndex(registro => registro[0] === codigo);
    if (indice >= 0) return { codigo, status: registros[indice][7], comissao: registros[indice][8] };
    const materiaisCentavos = 120000;
    const comissao = Math.round(materiaisCentavos * 3 / 100) / 100;
    aba.appendRow([codigo, 'Fratelli Ferro e Aço', 'Bairro de teste',
      '20 m² de laje e 12 barras de ferragem', materiaisCentavos / 100, 80,
      '3 dias', 'Compra simulada confirmada', comissao]);
    SpreadsheetApp.flush();
    return { codigo, status: 'Compra simulada confirmada', comissao };
  } finally {
    lock.releaseLock();
  }
}
