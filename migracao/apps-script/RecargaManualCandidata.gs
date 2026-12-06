function comPlanilhaRecargasCandidata_(acao) {
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  const autorizados = (PropertiesService.getScriptProperties().getProperty('ADMIN_ALLOWED_EMAILS') || '')
    .split(',').map(valor => valor.trim().toLowerCase()).filter(Boolean);
  if (!email || !autorizados.includes(email)) throw new Error('Acesso administrativo negado.');

  const id = 'CANDIDATA_HOMOLOGACAO_1';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Tente novamente.');
  try {
    const planilha = SpreadsheetApp.openById('1WBgKH2wqRq6yO0jSvhS5ebuRtsMr9TPo2Br-st4AJmA');
    const contas = planilha.getSheetByName('Profissionais_Teste');
    const recargas = planilha.getSheetByName('Recargas_Teste');
    if (!contas || !recargas || !contas.getDataRange().getValues().slice(1)
        .some(linha => linha[0] === id && linha[1] === true)) {
      throw new Error('Conta ou aba de teste indisponível.');
    }
    const resultado = acao(recargas, id);
    SpreadsheetApp.flush();
    return resultado;
  } finally {
    lock.releaseLock();
  }
}

function buscarRecargaCandidata_(recargas, id, referencia) {
  if (typeof referencia !== 'string' || !/^TESTE-[A-Za-z0-9_-]{1,60}$/.test(referencia)) {
    throw new Error('Informe uma referência fictícia válida.');
  }
  const linhas = recargas.getDataRange().getValues().slice(1);
  const indice = linhas.findIndex(linha => linha[0] === referencia);
  if (indice === -1) return null;
  const linha = linhas[indice];
  if (linha[1] !== id || linhas.slice(indice + 1).some(outra => outra[0] === referencia)) {
    throw new Error('Referência de teste em conflito.');
  }
  return { linha, numero: indice + 2 };
}

function solicitarRecargaCandidata(referencia, creditos) {
  if (!Number.isSafeInteger(creditos) || creditos < 1 || creditos > 20) {
    throw new Error('Informe de 1 a 20 créditos.');
  }
  return comPlanilhaRecargasCandidata_((recargas, id) => {
    const existente = buscarRecargaCandidata_(recargas, id, referencia);
    if (existente) {
      if (existente.linha[2] !== creditos) throw new Error('Referência já usada com outra quantidade.');
      return { confirmada: existente.linha[3] === true };
    }
    recargas.appendRow([referencia, id, creditos, false]);
    return { confirmada: false };
  });
}

function confirmarRecargaCandidata(referencia) {
  return comPlanilhaRecargasCandidata_((recargas, id) => {
    const existente = buscarRecargaCandidata_(recargas, id, referencia);
    if (!existente) throw new Error('Solicite a recarga primeiro.');
    const [, , creditos, confirmada] = existente.linha;
    if (!Number.isSafeInteger(creditos) || creditos < 1 || creditos > 20 ||
        (confirmada !== true && confirmada !== false)) throw new Error('Recarga de teste inválida.');
    if (confirmada) return { jaRegistrada: true };
    recargas.getRange(existente.numero, 4).setValue(true);
    return { jaRegistrada: false };
  });
}
