// Instale no projeto privado da Fratelli. Executar pelo editor como administrador.
function exportarCotacaoFratelli_(codigo) {
  exigirAdministradorFratelli_();
  const alvo = localizarTitularFratelli_(codigo);
  if (!alvo || alvo.aba.getRange(1, 10).getValue() !== 'Conta compradora') {
    throw new Error('Cotação ou conta compradora não encontrada.');
  }
  const [, , materiais, lajes, ferragens, frete, prazo, , , comprador] =
    alvo.aba.getRange(alvo.linha, 1, 1, 10).getValues()[0];
  const conta = normalizarCompradorFratelli_(comprador);
  if (!conta) throw new Error('Vincule a conta compradora antes de exportar.');
  // Formato de importação do projeto externo. Campos internos seguem vazios.
  return [alvo.codigo, '', materiais, lajes, ferragens, frete, prazo, '', '', conta];
}
