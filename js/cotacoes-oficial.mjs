const endpoint = 'https://obrafacil-cotacoes-oficial.lopcos.workers.dev/api/cotacoes';
const $ = id => document.getElementById(id);
const form = $('cotacao');
const { categoria, cidade, fornecedor } = form.elements;
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
let token;
let sessao = 0;
let consulta = 0;
let configuracao;
let codigoAparelho;
let mensageria;

async function api(acao, dados = {}) {
  const resposta = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...dados, acao }),
  });
  const resultado = await resposta.json();
  if (!resposta.ok) throw new Error(resultado.erro);
  return resultado;
}

function executar(acao) {
  return async evento => {
    const ativa = sessao;
    evento?.preventDefault?.();
    try { await acao(evento); }
    catch (erro) { if (ativa === sessao) $('estado').textContent = erro.message; }
  };
}

function elemento(tag, texto) {
  const item = document.createElement(tag);
  item.textContent = texto;
  return item;
}

async function listarDestinos() {
  const pedido = ++consulta;
  const anterior = fornecedor.value;
  fornecedor.replaceChildren(new Option('Informe a cidade', ''));
  form.querySelector('button').disabled = true;
  if (!cidade.value.trim() || !categoria.value) return;
  const destinos = await api('fornecedores', { categoria: categoria.value, cidade: cidade.value });
  if (pedido !== consulta) return;
  fornecedor.replaceChildren(new Option(destinos.length ? 'Fornecedores da região' : 'Nenhum fornecedor disponível', destinos.length ? '*' : ''));
  for (const item of destinos) fornecedor.add(new Option(item.nome, item.id));
  if (destinos.some(item => item.id === anterior)) fornecedor.value = anterior;
  form.querySelector('button').disabled = !destinos.length;
}

async function listarMeusPedidos() {
  const ativa = sessao;
  const pedidos = await api('meusPedidos');
  if (ativa !== sessao) return;
  const grupos = new Map();
  let novas = 0;
  for (const item of pedidos) {
    if (!grupos.has(item.codigo)) {
      const bloco = elemento('article', '');
      bloco.append(elemento('h3', item.categoria + ' · ' + item.codigo), elemento('p', item.materiais + ' · ' + item.cidade));
      grupos.set(item.codigo, bloco);
    }
    const resposta = elemento('article', '');
    resposta.append(elemento('h3', item.nome_fornecedor));
    if (item.whatsapp && /^55\d{11}$/.test(item.whatsapp)) {
      const mensagem = [
        'Olá! Quero solicitar um orçamento pelo ObraFácil.',
        'Cotação: ' + item.codigo,
        'Categoria: ' + item.categoria,
        'Cidade de entrega: ' + item.cidade,
        'Materiais e quantidades: ' + item.materiais,
      ].join('\n');
      const link = elemento('a', 'Enviar cotação pelo WhatsApp');
      link.className = 'botao-whatsapp';
      link.href = 'https://wa.me/' + item.whatsapp + '?text=' + encodeURIComponent(mensagem);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      resposta.append(elemento('p', 'Envie a cotação e acompanhe a resposta na conversa do WhatsApp.'), link);
    } else resposta.append(elemento('p', item.versao
      ? 'Materiais ' + moeda.format(item.preco_centavos / 100) + ' · frete ' + moeda.format(item.frete_centavos / 100) + ' · ' + item.prazo_dias + ' dia(s)'
      : 'Aguardando resposta'));
    if (item.nao_lida) {
      novas++;
      resposta.classList.add('novo');
      const ler = elemento('button', 'Marcar resposta como lida');
      ler.onclick = executar(async () => {
        await api('ler', { codigo: item.codigo, fornecedor: item.fornecedor, versao: item.versao });
        await listarMeusPedidos();
        const registro = await navigator.serviceWorker?.getRegistration();
        const avisos = await registro?.getNotifications({ tag: 'obrafacil-cotacao:' + item.codigo + ':' + item.fornecedor });
        avisos?.forEach(aviso => aviso.close());
      });
      resposta.append(ler);
    }
    grupos.get(item.codigo).append(resposta);
  }
  $('meus').classList.toggle('novo', novas > 0);
  if (novas) navigator.setAppBadge?.(novas).catch(() => {});
  else navigator.clearAppBadge?.().catch(() => {});
  $('contador').textContent = novas ? '· ' + novas + (novas === 1 ? ' nova resposta' : ' novas respostas') : '';
  $('pedidos').replaceChildren(...(grupos.size ? grupos.values() : [elemento('p', 'Nenhuma cotação registrada.')]));
  return grupos;
}

async function listarPedidosLoja() {
  const ativa = sessao;
  const loja = $('lojas').value;
  if (!loja) return;
  const pedidos = await api('pedidosLoja', { fornecedor: loja });
  if (ativa !== sessao || loja !== $('lojas').value) return;
  $('recebidos').replaceChildren(...pedidos.map(item => {
    const bloco = elemento('article', '');
    bloco.append(elemento('h3', item.categoria + ' · ' + item.codigo), elemento('p', item.materiais + ' · ' + item.cidade));
    const resposta = document.createElement('form');
    for (const [nome, titulo, min, passo, valor] of [
      ['preco', 'Materiais (R$)', '0.01', '0.01', item.preco_centavos == null ? '' : item.preco_centavos / 100],
      ['frete', 'Frete (R$)', '0', '0.01', item.frete_centavos == null ? '' : item.frete_centavos / 100],
      ['prazo', 'Prazo em dias', '0', '1', item.prazo_dias ?? ''],
    ]) {
      const rotulo = elemento('label', titulo);
      const campo = document.createElement('input');
      Object.assign(campo, { name: nome, type: 'number', min, step: passo, value: valor, required: true });
      rotulo.append(campo);
      resposta.append(rotulo);
    }
    resposta.append(elemento('button', item.versao ? 'Atualizar orçamento' : 'Enviar orçamento'));
    resposta.onsubmit = executar(async () => {
      const { preco, frete, prazo } = resposta.elements;
      await api('responder', {
        codigo: item.codigo, fornecedor: loja, versao: item.versao,
        precoCentavos: Math.round(preco.valueAsNumber * 100),
        freteCentavos: Math.round(frete.valueAsNumber * 100), prazoDias: prazo.valueAsNumber,
      });
      $('estado').textContent = 'Orçamento registrado.';
      await listarPedidosLoja();
    });
    bloco.append(resposta);
    return bloco;
  }));
  if (!pedidos.length) $('recebidos').append(elemento('p', 'Nenhum pedido recebido.'));
}

form.onsubmit = executar(async () => {
  const destino = fornecedor.value;
  const pedido = await api('criar', {
    categoria: categoria.value, cidade: cidade.value, materiais: form.elements.materiais.value,
    fornecedor: destino === '*' ? null : destino,
  });
  $('estado').textContent = 'Cotação registrada.';
  form.elements.materiais.value = '';
  const grupos = await listarMeusPedidos();
  const bloco = grupos?.get(pedido.codigo);
  if (!bloco) return;
  bloco.scrollIntoView({ block: 'nearest' });
  const botoesWhatsApp = bloco.querySelectorAll('.botao-whatsapp');
  if (pedido.totalFornecedores === 1 && botoesWhatsApp.length === 1) {
    botoesWhatsApp[0].focus({ preventScroll: true });
  } else {
    bloco.tabIndex = -1;
    bloco.focus({ preventScroll: true });
  }
});
categoria.onchange = cidade.onchange = executar(listarDestinos);
$('atualizar').onclick = executar(listarMeusPedidos);
$('lojas').onchange = executar(listarPedidosLoja);
$('avisos').onclick = executar(async () => {
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') throw new Error('Permita as notificações para ativar os avisos.');
  const firebaseConfig = typeof configuracao.firebase === 'string' ? JSON.parse(configuracao.firebase) : configuracao.firebase;
  const registro = await navigator.serviceWorker.register('./sw-offline.js');
  await navigator.serviceWorker.ready;
  if (!mensageria) {
    mensageria = firebase.initializeApp(firebaseConfig, 'cotacoes-oficial').messaging();
  }
  const codigo = await mensageria.getToken({ serviceWorkerRegistration: registro, vapidKey: configuracao.vapidKey });
  await api('ativarAvisos', { token: codigo });
  codigoAparelho = codigo;
  localStorage.setItem('obrafacil-cotacoes-oficial-aparelho', codigo);
  $('estado').textContent = 'Avisos ativados neste aparelho.';
});
navigator.serviceWorker?.addEventListener('message', evento => {
  if (token && evento.data?.tipo === 'atualizar-cotacoes-oficiais') executar(listarMeusPedidos)();
});
window.addEventListener('focus', () => { if (token) executar(listarMeusPedidos)(); });
$('sair').onclick = executar(async () => {
  if (codigoAparelho) {
    await api('desativarAvisos', { token: codigoAparelho });
    codigoAparelho = undefined;
    localStorage.removeItem('obrafacil-cotacoes-oficial-aparelho');
  }
  token = undefined;
  sessao++;
  consulta++;
  $('area').hidden = $('sair').hidden = true;
  $('login').hidden = false;
  $('estado').textContent = '';
  $('pedidos').replaceChildren();
  $('recebidos').replaceChildren();
  form.reset();
  window.google?.accounts.id.disableAutoSelect();
});

const entrar = executar(async ({ credential }) => {
  token = credential;
  codigoAparelho = localStorage.getItem('obrafacil-cotacoes-oficial-aparelho');
  const ativa = ++sessao;
  const [categorias, lojas] = await Promise.all([api('categorias'), api('minhasLojas')]);
  if (ativa !== sessao) return;
  categoria.replaceChildren(...categorias.map(item => new Option(item.nome, item.id)));
  $('lojas').replaceChildren(...lojas.map(item => new Option(item.nome, item.id)));
  $('login').hidden = true;
  $('area').hidden = $('sair').hidden = false;
  $('fornecedor').hidden = !lojas.length;
  $('avisos').hidden = !(configuracao.firebase && configuracao.vapidKey && window.Notification && navigator.serviceWorker && window.firebase?.messaging?.isSupported());
  await Promise.all([listarDestinos(), listarMeusPedidos(), listarPedidosLoja()]);
  if (location.hash === '#meus') $('meus').scrollIntoView();
});

async function iniciar() {
  const resposta = await fetch(endpoint);
  configuracao = await resposta.json();
  const { googleClientId } = configuracao;
  if (!googleClientId || !window.google?.accounts?.id) {
    $('estado').textContent = 'O login Google das cotações está indisponível.';
    return;
  }
  google.accounts.id.initialize({ client_id: googleClientId, callback: entrar });
  google.accounts.id.renderButton($('login'), { theme: 'outline', size: 'large' });
}

if (document.readyState === 'complete') executar(iniciar)();
else window.addEventListener('load', executar(iniciar), { once: true });
