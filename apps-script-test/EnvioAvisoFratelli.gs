// Chamar após gravar uma resposta nova no pedido do piloto.
// A identidade que executa o script precisa do escopo firebase.messaging
// e da permissão cloudmessaging.messages.create no projeto de teste.
function enviarAvisoRespostaFratelliTeste_(pedido) {
  const conta = String(pedido.proprietario || '').trim().toLowerCase();
  if (!conta) return { estado: 'sem-conta' };

  const token = PropertiesService.getScriptProperties()
    .getProperty('piloto-fratelli-push:' + conta);
  if (!token) return { estado: 'sem-aparelho' };

  const resultado = UrlFetchApp.fetch(
    'https://fcm.googleapis.com/v1/projects/obrafacil-avisos-piloto/messages:send',
    {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: JSON.stringify({
        message: {
          token,
          notification: {
            title: 'ObraFácil',
            body: 'Há uma nova resposta em Meus pedidos.',
          },
          webpush: {
            headers: { TTL: '3600' },
            notification: { tag: 'obrafacil-resposta-orcamento' },
          },
        },
      }),
      followRedirects: false,
      muteHttpExceptions: true,
    }
  );

  const status = resultado.getResponseCode();
  return { estado: status === 200 ? 'enviado' : 'falhou', status };
}
