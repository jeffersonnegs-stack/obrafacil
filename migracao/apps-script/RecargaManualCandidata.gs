function exigirAdminPainelCandidato_() {
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  const autorizados = (PropertiesService.getScriptProperties().getProperty('ADMIN_ALLOWED_EMAILS') || '')
    .split(',').map(valor => valor.trim().toLowerCase()).filter(Boolean);
  if (!email || !autorizados.includes(email)) throw new Error('Acesso administrativo negado.');
}

function comPlanilhaRecargasCandidata_(acao) {
  exigirAdminPainelCandidato_();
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

const PACOTES_RECARGA_CANDIDATA = Object.freeze({
  'pacote-5': Object.freeze({ creditos: 5, centavos: 7500 }),
  'pacote-12': Object.freeze({ creditos: 12, centavos: 15000 }),
  'pacote-25': Object.freeze({ creditos: 25, centavos: 25000 }),
});

function listarRecargasCandidatas() {
  return comPlanilhaRecargasCandidata_((recargas, id) => ({
    pacotes: Object.entries(PACOTES_RECARGA_CANDIDATA).map(([codigo, pacote]) => ({ codigo, ...pacote })),
    recargas: recargas.getDataRange().getValues().slice(1)
      .filter(linha => linha[1] === id && typeof linha[3] === 'boolean')
      .reverse()
      .slice(0, 50)
      .map(([referencia, , creditos, confirmada, centavos]) => ({
        referencia, creditos, confirmada, centavos: Number.isSafeInteger(centavos) ? centavos : null,
      })),
  }));
}

function solicitarRecargaCandidata(referencia, codigoPacote) {
  if (typeof codigoPacote !== 'string' ||
      !Object.prototype.hasOwnProperty.call(PACOTES_RECARGA_CANDIDATA, codigoPacote)) {
    throw new Error('Selecione um pacote de teste.');
  }
  const { creditos, centavos } = PACOTES_RECARGA_CANDIDATA[codigoPacote];
  return comPlanilhaRecargasCandidata_((recargas, id) => {
    const existente = buscarRecargaCandidata_(recargas, id, referencia);
    if (existente) {
      if (existente.linha[2] !== creditos || existente.linha[4] !== centavos) {
        throw new Error('Referência já usada com outro pacote.');
      }
      return { confirmada: existente.linha[3] === true };
    }
    recargas.appendRow([referencia, id, creditos, false, centavos]);
    return { confirmada: false };
  });
}

function confirmarRecargaCandidata(referencia) {
  return comPlanilhaRecargasCandidata_((recargas, id) => {
    const existente = buscarRecargaCandidata_(recargas, id, referencia);
    if (!existente) throw new Error('Solicite a recarga primeiro.');
    const [, , creditos, confirmada] = existente.linha;
    if (!Number.isSafeInteger(creditos) || creditos < 1 || creditos > 25 ||
        (confirmada !== true && confirmada !== false)) throw new Error('Recarga de teste inválida.');
    if (confirmada) return { jaRegistrada: true };
    recargas.getRange(existente.numero, 4).setValue(true);
    return { jaRegistrada: false };
  });
}
