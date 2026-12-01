// Validação para a implantação de teste do piloto. tokeninfo é para testes.
function consultarAvisoFratelliComGoogle_(credencial) {
  if (typeof credencial !== 'string' || credencial.length > 8192 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credencial)) {
    throw new Error('Conta Google não confirmada.');
  }

  const resposta = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credencial),
    { muteHttpExceptions: true, followRedirects: false }
  );
  if (resposta.getResponseCode() !== 200) throw new Error('Conta Google não confirmada.');

  const identidade = JSON.parse(resposta.getContentText());
  const cliente = '913143697622-3gqdc5t7k8d4ooctbvm7mdh938o5e2k7.apps.googleusercontent.com';
  const email = String(identidade.email || '').trim().toLowerCase();
  if (identidade.aud !== cliente ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(identidade.iss) ||
      !(Number(identidade.exp) > Date.now() / 1000) ||
      String(identidade.email_verified) !== 'true' ||
      !/^[^@\s]+@gmail\.com$/.test(email) ||
      !papelParticipanteFratelli_(email)) {
    throw new Error('Conta Google não confirmada para o piloto.');
  }

  const dados = PropertiesService.getScriptProperties().getProperties();
  const temRespostaNova = Object.keys(dados).some(chave => {
    if (!chave.startsWith('piloto-fratelli:')) return false;
    const pedido = JSON.parse(dados[chave]);
    return pedido.proprietario === email &&
      pedido.status !== 'Orçamento aceito' &&
      Boolean(respostaNovaFratelli_(pedido));
  });
  return { temRespostaNova };
}

/** Adaptador POST para uma implantação isolada do piloto. */
function responderConsultaAvisosFratelliTeste_(evento) {
  let resposta = { sucesso: false };
  try {
    const credencial = evento && evento.parameter && evento.parameter.credencial;
    resposta = { sucesso: true, ...consultarAvisoFratelliComGoogle_(credencial) };
  } catch (_) {
    // O resultado público não inclui dados da conta nem detalhes da falha.
  }
  return ContentService.createTextOutput(JSON.stringify(resposta))
    .setMimeType(ContentService.MimeType.JSON);
}
