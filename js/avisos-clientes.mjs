import { iniciarAvisosPedidos } from './avisos-pedidos.mjs';

export function criarAvisosClientes({ endpoint, obterCodigoAparelho, card }) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new TypeError('Endereço de pedidos inválido.');
  }
  const descricaoPadrao = card.querySelector('.sel-desc').textContent;
  let sessao;

  async function requisitar(ativa, acao, dados = {}) {
    if (ativa !== sessao) throw new Error('Conta desconectada.');
    const resposta = await fetch(url, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: ativa.cancelador.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + ativa.credencial,
      },
      body: JSON.stringify({ ...dados, acao }),
    });
    if (resposta.status === 401) throw new Error('Entre novamente na sua conta.');
    if (resposta.status === 409) throw new Error('Desative os avisos na outra conta deste aparelho primeiro.');
    if (!resposta.ok) throw new Error('Serviço de pedidos indisponível.');
    const retorno = await resposta.json();
    if (ativa !== sessao) throw new Error('Conta desconectada.');
    if (retorno?.sucesso !== true) throw new Error('Operação não confirmada.');
    return retorno;
  }

  function conectar(credencial) {
    if (sessao?.credencial === credencial) return;
    if (sessao) throw new Error('Saia da conta anterior antes de entrar em outra.');
    if (typeof credencial !== 'string' || !credencial.trim()) {
      throw new TypeError('Entre na sua conta para continuar.');
    }

    const ativa = { credencial, cancelador: new AbortController() };
    sessao = ativa;
    ativa.pararAvisos = iniciarAvisosPedidos({
      card,
      async consultarNaoLidas() {
        const { total } = await requisitar(ativa, 'listarPedidos');
        return total;
      },
    });
  }

  async function vincular(ativa) {
    if (!('Notification' in window)) throw new Error('Este navegador não oferece notificações.');
    if (await Notification.requestPermission() !== 'granted') {
      throw new Error('Permita notificações para receber avisos de pedidos.');
    }
    if (ativa !== sessao) throw new Error('Conta desconectada.');

    const codigo = await obterCodigoAparelho();
    if (typeof codigo !== 'string' || !codigo) throw new Error('Não foi possível registrar o aparelho.');
    await requisitar(ativa, 'vincularAparelho', { tokenAparelho: codigo });
    ativa.codigo = codigo;
    return codigo;
  }

  function ativar() {
    const ativa = sessao;
    if (!ativa || ativa.saindo) throw new Error('Entre na sua conta para ativar avisos.');
    ativa.vinculo ??= vincular(ativa).finally(() => { ativa.vinculo = undefined; });
    return ativa.vinculo;
  }

  async function desativar() {
    const ativa = sessao;
    if (!ativa) return;
    await ativa.vinculo?.catch(() => {});
    const codigo = ativa.codigo ?? await obterCodigoAparelho({ apenasExistente: true });
    if (typeof codigo === 'string' && codigo) {
      await requisitar(ativa, 'desvincularAparelho', { tokenAparelho: codigo });
      ativa.codigo = undefined;
    }
  }

  async function sair() {
    const ativa = sessao;
    if (!ativa) return;
    ativa.saindo = true;
    try {
      await desativar();
    } catch (erro) {
      ativa.saindo = false;
      throw erro;
    }
    if (sessao !== ativa) return;
    sessao = undefined;
    ativa.pararAvisos();
    ativa.cancelador.abort();
    card.classList.remove('tem-resposta');
    card.querySelector('.sel-desc').textContent = descricaoPadrao;
    card.removeAttribute('aria-label');
  }

  function listar() {
    if (!sessao) throw new Error('Entre na sua conta para consultar pedidos.');
    return requisitar(sessao, 'listarPedidos');
  }

  async function marcarComoLida(codigo, versao) {
    if (!sessao) throw new Error('Entre na sua conta para ler a resposta.');
    await requisitar(sessao, 'marcarRespostaLida', { codigo, versao });
    window.dispatchEvent(new Event('atualizar-meus-pedidos'));
  }

  return { conectar, ativar, desativar, sair, listar, marcarComoLida };
}
