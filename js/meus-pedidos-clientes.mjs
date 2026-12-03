import { criarAvisosClientes } from './avisos-clientes.mjs';

const config = window.ObraFacilPedidosClientes;
const painel = document.querySelector('#pedidos-clientes');
let piloto = new URLSearchParams(location.search).get('avisos-pedidos') === 'piloto';
try { piloto ||= localStorage.getItem('obrafacil-avisos-pedidos-piloto') === '1'; } catch {}
if (!piloto && painel && config?.endpoint && config.googleClientId && config.firebase && config.vapidKey) {
  iniciar();
}

function iniciar() {
  const card = document.querySelector('#atalho-pedidos-piloto');
  const lista = painel.querySelector('[data-pedidos-lista]');
  const estado = painel.querySelector('[role="status"]');
  const login = painel.querySelector('[data-pedidos-login]');
  const ativar = painel.querySelector('[data-pedidos-ativar]');
  const sair = painel.querySelector('[data-pedidos-sair]');
  const chave = 'obrafacil-pedidos-aparelho';

  function lerCodigo() {
    try { return localStorage.getItem(chave); } catch { return null; }
  }

  const pedidos = criarAvisosClientes({
    endpoint: config.endpoint,
    card,
    async obterCodigoAparelho({ apenasExistente = false } = {}) {
      if (apenasExistente) return lerCodigo();
      if (!navigator.serviceWorker || !window.firebase) throw new Error('Avisos indisponíveis neste navegador.');
      const registro = await navigator.serviceWorker.register('./sw-offline.js');
      const ativo = await navigator.serviceWorker.ready;
      if (ativo.scope !== registro.scope) throw new Error('Atualize o ObraFácil e tente novamente.');

      const nome = 'obrafacil-pedidos-clientes';
      const app = firebase.apps.find(item => item.name === nome) ?? firebase.initializeApp(config.firebase, nome);
      const codigo = await app.messaging().getToken({ serviceWorkerRegistration: registro, vapidKey: config.vapidKey });
      if (!codigo) throw new Error('Não foi possível obter o código do aparelho.');
      return codigo;
    },
  });

  const mostrarErro = erro => { estado.textContent = erro.message || 'Não foi possível concluir.'; };
  async function mostrarPedidos() {
    const { pedidos: registros } = await pedidos.listar();
    const itens = registros.map(registro => {
      const item = document.createElement('article');
      const titulo = document.createElement('h3');
      titulo.textContent = registro.fornecedor + ' · ' + registro.codigo;
      const texto = document.createElement('p');
      texto.textContent = registro.resposta || 'Aguardando resposta';
      item.append(titulo, texto);
      if (registro.naoLida) {
        const lida = document.createElement('button');
        lida.type = 'button';
        lida.textContent = 'Marcar resposta como lida';
        lida.addEventListener('click', async () => {
          lida.disabled = true;
          try {
            await pedidos.marcarComoLida(registro.codigo, registro.versao);
            await mostrarPedidos();
          } catch (erro) {
            lida.disabled = false;
            mostrarErro(erro);
          }
        });
        item.append(lida);
      }
      return item;
    });
    lista.replaceChildren(...itens);
    if (!itens.length) lista.textContent = 'Nenhum pedido nesta conta.';
  }

  ativar.addEventListener('click', async () => {
    ativar.disabled = true;
    try {
      const codigo = await pedidos.ativar();
      try { localStorage.setItem(chave, codigo); } catch {}
      estado.textContent = 'Avisos ativados neste aparelho.';
    } catch (erro) {
      mostrarErro(erro);
    } finally {
      ativar.disabled = false;
    }
  });

  sair.addEventListener('click', async () => {
    sair.disabled = true;
    try {
      await pedidos.sair();
      try { localStorage.removeItem(chave); } catch {}
      ativar.hidden = sair.hidden = true;
      login.hidden = false;
      lista.replaceChildren();
      estado.textContent = 'Conta desconectada.';
    } catch (erro) {
      mostrarErro(erro);
    } finally {
      sair.disabled = false;
    }
  });

  card.addEventListener('click', event => {
    event.preventDefault();
    if (!painel.open) painel.showModal();
    if (login.hidden) void mostrarPedidos().catch(mostrarErro);
  });

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.addEventListener('load', () => {
    google.accounts.id.initialize({
      client_id: config.googleClientId,
      callback: async ({ credential }) => {
        try {
          pedidos.conectar(credential);
          sair.hidden = false;
          await mostrarPedidos();
          login.hidden = true;
          ativar.hidden = false;
          estado.textContent = 'Conta conectada.';
        } catch (erro) {
          mostrarErro(erro);
        }
      },
    });
    google.accounts.id.renderButton(login, { theme: 'outline', locale: 'pt-BR' });
  });
  script.addEventListener('error', () => { estado.textContent = 'Login indisponível.'; });
  document.head.append(script);
}
