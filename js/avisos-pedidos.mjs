const TAG_AVISO_PEDIDOS = 'obrafacil-resposta-orcamento';

export function iniciarAvisosPedidos({ card, consultarNaoLidas }) {
  const titulo = card.querySelector('.sel-titulo');
  const descricao = card.querySelector('.sel-desc');
  const descricaoPadrao = descricao.textContent;
  let atualizacao = 0;

  async function atualizar() {
    const consulta = ++atualizacao;
    try {
      const total = await consultarNaoLidas();
      if (consulta !== atualizacao || !Number.isSafeInteger(total) || total < 0) return;

      const haPendencias = total > 0;
      card.classList.toggle('tem-resposta', haPendencias);
      descricao.textContent = haPendencias
        ? total === 1 ? '1 resposta nova' : total + ' respostas novas'
        : descricaoPadrao;
      card.setAttribute('aria-label', titulo.textContent.trim() + ', ' + descricao.textContent.trim());

      if (haPendencias) {
        await navigator.setAppBadge?.(total);
        return;
      }

      const registro = await navigator.serviceWorker?.getRegistration(card.ownerDocument.URL);
      const avisos = await registro?.getNotifications();
      if (consulta !== atualizacao) return;
      avisos?.filter(({ tag }) => tag === TAG_AVISO_PEDIDOS || tag.startsWith(TAG_AVISO_PEDIDOS + ':'))
        .forEach(aviso => aviso.close());
      await navigator.clearAppBadge?.();
    } catch {
      // Mantém o último estado confirmado em caso de falha na consulta.
    }
  }

  function aoVoltar() {
    if (!document.hidden) void atualizar();
  }

  function aoReceberAviso(evento) {
    if (evento.data?.tipo === 'atualizar-avisos-de-pedidos') aoVoltar();
  }

  window.addEventListener('pageshow', aoVoltar);
  window.addEventListener('atualizar-meus-pedidos', aoVoltar);
  window.addEventListener('focus', aoVoltar);
  document.addEventListener('visibilitychange', aoVoltar);
  navigator.serviceWorker?.addEventListener('message', aoReceberAviso);
  aoVoltar();

  return () => {
    atualizacao++;
    window.removeEventListener('pageshow', aoVoltar);
    window.removeEventListener('atualizar-meus-pedidos', aoVoltar);
    window.removeEventListener('focus', aoVoltar);
    document.removeEventListener('visibilitychange', aoVoltar);
    navigator.serviceWorker?.removeEventListener('message', aoReceberAviso);
  };
}
