import { lerCSV, validarProdutos, limiteArquivo } from './catalogo-csv.mjs';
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

async function api(acao, dados = {}, caminho = '/api/cotacoes') {
  const resposta = await fetch(caminho, {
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
    resposta.append(elemento('p', item.versao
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
        const avisos = await registro?.getNotifications({ tag: item.codigo + ':' + item.fornecedor });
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
  $('estado').textContent = pedido.codigo + ' · ' + pedido.totalFornecedores + ' fornecedor(es).';
  form.elements.materiais.value = '';
  await listarMeusPedidos();
});
categoria.onchange = cidade.onchange = executar(listarDestinos);
$('atualizar').onclick = executar(listarMeusPedidos);
const arquivoCatalogo = $('arquivo-catalogo');
const estadoCatalogo = $('estado-catalogo');
const revisaoCatalogo = $('revisao-catalogo');
const salvarCatalogo = $('salvar-catalogo');
let categoriasCatalogo = new Set();
let revisao;
let leituraCatalogo = 0;

function limparRevisao() {
  leituraCatalogo++;
  revisao = undefined;
  arquivoCatalogo.value = '';
  salvarCatalogo.disabled = true;
  estadoCatalogo.textContent = '';
  revisaoCatalogo.replaceChildren();
}

$('lojas').onchange = executar(async () => {
  limparRevisao();
  await listarPedidosLoja();
});

arquivoCatalogo.onchange = async () => {
  const arquivo = arquivoCatalogo.files[0];
  const leitura = ++leituraCatalogo;
  const loja = $('lojas').value;
  revisao = undefined;
  salvarCatalogo.disabled = true;
  estadoCatalogo.textContent = '';
  revisaoCatalogo.replaceChildren();
  if (!arquivo) return;
  try {
    if (arquivo.size > limiteArquivo) throw new Error('O arquivo pode ter até 512 KB.');
    const { produtos, erros } = validarProdutos(lerCSV(await arquivo.text()), categoriasCatalogo);
    if (leitura !== leituraCatalogo) return;
    const lista = elemento('ul', '');
    for (const texto of erros.length ? erros : produtos.map(p => p.codigo + ' · ' + p.nome + ' · ' + p.unidade)) {
      lista.append(elemento('li', texto));
    }
    revisaoCatalogo.append(lista);
    estadoCatalogo.textContent = erros.length
      ? 'Corrija os registros indicados antes de importar.'
      : produtos.length + ' produto(s) para revisar antes de salvar.';
    if (!erros.length) {
      revisao = { fornecedor: loja, produtos };
      salvarCatalogo.disabled = false;
    }
  } catch (erro) {
    if (leitura === leituraCatalogo) estadoCatalogo.textContent = erro.message;
  }
};

$('catalogo-importar').onsubmit = async evento => {
  evento.preventDefault();
  if (!revisao || revisao.fornecedor !== $('lojas').value || salvarCatalogo.disabled) return;
  const envio = revisao;
  const leitura = leituraCatalogo;
  salvarCatalogo.disabled = true;
  try {
    const { total } = await api('importar', envio, '/api/cotacoes/catalogo');
    if (leitura !== leituraCatalogo) return;
    limparRevisao();
    estadoCatalogo.textContent = total + ' produto(s) salvos no catálogo.';
  } catch (erro) {
    if (leitura !== leituraCatalogo) return;
    estadoCatalogo.textContent = erro.message;
    salvarCatalogo.disabled = false;
  }
};
$('avisos').onclick = executar(async () => {
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') throw new Error('Permita as notificações para ativar os avisos.');
  const firebaseConfig = typeof configuracao.firebase === 'string' ? JSON.parse(configuracao.firebase) : configuracao.firebase;
  const registro = await navigator.serviceWorker.register('./firebase-messaging-sw.js?firebase=' +
    encodeURIComponent(JSON.stringify(firebaseConfig)));
  await navigator.serviceWorker.ready;
  if (!mensageria) {
    mensageria = firebase.initializeApp(firebaseConfig).messaging();
    mensageria.onMessage(() => { if (token) executar(listarMeusPedidos)(); });
  }
  const codigo = await mensageria.getToken({ serviceWorkerRegistration: registro, vapidKey: configuracao.vapidKey });
  await api('ativarAvisos', { token: codigo });
  codigoAparelho = codigo;
  localStorage.setItem('obrafacil-cotacoes-aparelho', codigo);
  $('estado').textContent = 'Avisos ativados neste aparelho.';
});
window.addEventListener('focus', () => { if (token) executar(listarMeusPedidos)(); });
$('sair').onclick = executar(async () => {
  if (codigoAparelho) {
    await api('desativarAvisos', { token: codigoAparelho });
    codigoAparelho = undefined;
    localStorage.removeItem('obrafacil-cotacoes-aparelho');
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
  limparRevisao();
  window.google?.accounts.id.disableAutoSelect();
});

const entrar = executar(async ({ credential }) => {
  token = credential;
  codigoAparelho = localStorage.getItem('obrafacil-cotacoes-aparelho');
  const ativa = ++sessao;
  const [categorias, lojas] = await Promise.all([api('categorias'), api('minhasLojas')]);
  if (ativa !== sessao) return;
  categoriasCatalogo = new Set(categorias.map(item => item.id));
  $('categorias-catalogo').textContent = 'Códigos de categoria: ' + categorias.map(item => item.nome + ' = ' + item.id).join(', ') + '.';
  categoria.replaceChildren(...categorias.map(item => new Option(item.nome, item.id)));
  $('lojas').replaceChildren(...lojas.map(item => new Option(item.nome, item.id)));
  $('login').hidden = true;
  $('area').hidden = $('sair').hidden = false;
  $('fornecedor').hidden = !lojas.length;
  $('avisos').hidden = !(configuracao.firebase && configuracao.vapidKey && window.Notification && navigator.serviceWorker && window.firebase?.messaging?.isSupported());
  await Promise.all([listarDestinos(), listarMeusPedidos(), listarPedidosLoja()]);
});

async function iniciar() {
  const resposta = await fetch('/api/cotacoes');
  configuracao = await resposta.json();
  const { googleClientId } = configuracao;
  if (!googleClientId || !window.google?.accounts?.id) {
    $('estado').textContent = 'O login Google precisa ser configurado na prévia.';
    return;
  }
  google.accounts.id.initialize({ client_id: googleClientId, callback: entrar });
  google.accounts.id.renderButton($('login'), { theme: 'outline', size: 'large' });
}

if (document.readyState === 'complete') executar(iniciar)();
else window.addEventListener('load', executar(iniciar), { once: true });
