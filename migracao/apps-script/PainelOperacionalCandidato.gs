const SECOES_PAINEL_CANDIDATO = Object.freeze({
  leads: { aba: 'Leads', id: 'ID_Lead', colunas: {
    ID_Lead: 'Código', Data_Entrada: 'Entrada', Cidade: 'Cidade', Tipo_Obra: 'Tipo de obra', Status: 'Status',
  } },
  profissionais: { aba: 'Profissional', id: 'ID_Profissional', colunas: {
    ID_Profissional: 'Código', Nome: 'Profissional', Cidade: 'Cidade', Profissao: 'Profissão',
    Status_Cadastro: 'Cadastro', Creditos: 'Créditos',
  } },
  obras: { aba: 'Obras_Fechadas', id: 'ID_Obra', colunas: {
    ID_Obra: 'Código', ID_Lead: 'Lead', Nome_Profissional: 'Profissional',
    Tipo_Obra: 'Tipo de obra', Data_Fechamento: 'Fechamento',
  } },
});

function listarRegistrosPainelCandidato(area) {
  exigirAdminPainelCandidato_();
  if (!Object.prototype.hasOwnProperty.call(SECOES_PAINEL_CANDIDATO, area)) {
    throw new Error('Área indisponível.');
  }
  const planilhaId = PropertiesService.getScriptProperties().getProperty('PAINEL_OBRAFACIL_PLANILHA_LEITURA');
  if (!planilhaId) throw new Error('A fonte de leitura do painel precisa ser configurada.');
  const secao = SECOES_PAINEL_CANDIDATO[area];
  const aba = SpreadsheetApp.openById(planilhaId).getSheetByName(secao.aba);
  if (!aba) throw new Error('A aba de origem está indisponível.');
  const campos = Object.keys(secao.colunas);
  const titulos = aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0].map(c => c.trim());
  const indices = campos.map(campo => titulos.indexOf(campo) + 1);
  if (indices.includes(0)) throw new Error('Os cabeçalhos da origem precisam ser revisados.');
  const fim = aba.getLastRow();
  const inicio = Math.max(2, fim - 99);
  const quantidade = Math.max(0, fim - inicio + 1);
  if (!quantidade) return { colunas: Object.values(secao.colunas), linhas: [] };
  const colunas = indices.map(indice => aba.getRange(inicio, indice, quantidade, 1).getDisplayValues());
  const linhas = colunas[campos.indexOf(secao.id)].flatMap(([id], linha) =>
    id ? [colunas.map(coluna => coluna[linha][0])] : []).reverse();
  return { colunas: Object.values(secao.colunas), linhas };
}
