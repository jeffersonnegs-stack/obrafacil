import { lerCSV, validarProdutos, limiteArquivo, maximoProdutos } from './catalogo-csv.mjs';
import { extrairTexto, sugerirProdutos, limiteDocumento } from './catalogo-leitura.mjs';
const $ = id => document.getElementById(id);
const form = $('cotacao');
const { categoria, cidade, fornecedor } = form.elements;
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const decimais = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function lerCentavos(campo) {
  const valor = campo.value.trim();
  const brasileiro = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(valor);
  const decimalComPonto = /^\d+\.\d{1,2}$/.test(valor);
  if (!brasileiro && !decimalComPonto) {
    campo.focus();
    throw new Error('Informe um valor como 1000 ou 1.000,00.');
  }
  const normalizado = brasileiro ? valor.replaceAll('.', '').replace(',', '.') : valor;
  const [inteiro, decimal = ''] = normalizado.split('.');
  const centavos = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos) || centavos > 1000000000) {
    campo.focus();
    throw new Error('Informe um valor de até R$ 10.000.000,00.');
  }
  return centavos;
}
let contaAtiva;
let administradorAtivo = false;
let gestorAtivo = false;
let sessao = 0;
let consulta = 0;
let configuracao;
let codigoAparelho;
let mensageria;
const itensCotacao = [];
let indiceEdicao = -1;
let variacaoCatalogo;
let consultaProduto = 0;
let atrasoBusca;
const produto = $('produto');
const quantidade = $('quantidade-produto');
const unidade = $('unidade-produto');
const medidas = $('medidas-produto');
const sugestoes = $('sugestoes-produtos');
const solicitar = $('solicitar-cotacao');

async function api(acao, dados = {}, caminho = '/api/cotacoes') {
  const ativa = sessao;
  const resposta = await fetch(caminho, {
    method: 'POST',
    headers: { 'X-Cotacoes-Conta': contaAtiva, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...dados, acao }),
  });
  const resultado = await resposta.json();
  if (resposta.status === 401 && ativa === sessao) {
    limparSessao();
    $('estado').textContent = 'Entre novamente para continuar.';
  }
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
  categoria.disabled = !cidade.value.trim();
  $('novo-item').disabled = !cidade.value.trim() || !categoria.value;
  fornecedor.replaceChildren(new Option('Informe a cidade e a categoria', ''));
  solicitar.disabled = true;
  sugestoes.replaceChildren();
  consultaProduto++;
  if (!cidade.value.trim() || !categoria.value) return;
  const categorias = new Set(itensCotacao.length ? itensCotacao.map(i => i.categoria) : [categoria.value]);
  const listas = await Promise.all([...categorias].map(cat => api('fornecedores', { categoria: cat, cidade: cidade.value })));
  if (pedido !== consulta) return;
  const destinos = [...new Map(listas.flat().map(item => [item.id, item])).values()];
  fornecedor.replaceChildren(new Option(destinos.length ? 'Escolha quem vai receber' : 'Nenhum fornecedor disponível', ''));
  if (destinos.length) fornecedor.add(new Option('Fornecedores da região', '*'));
  for (const item of destinos) fornecedor.add(new Option(item.nome, item.id));
  if (anterior === '*' && destinos.length || destinos.some(item => item.id === anterior)) fornecedor.value = anterior;
  solicitar.disabled = !fornecedor.value || !itensCotacao.length;
  if (produto.value.trim().length >= 2) agendarBusca();
}

function agendarBusca() {
  clearTimeout(atrasoBusca);
  const busca = produto.value.trim();
  const atual = ++consultaProduto;
  sugestoes.replaceChildren();
  if (busca.length < 2 || $('novo-item').disabled) return;
  atrasoBusca = setTimeout(executar(async () => {
    const resultados = await api('buscarProdutos', {
      categoria: categoria.value, cidade: cidade.value, busca,
    });
    if (atual !== consultaProduto) return;
    if (!resultados.length) {
      sugestoes.append(elemento('li', 'Nenhum produto encontrado. Você pode digitar o nome completo.'));
      return;
    }
    for (const item of resultados) {
      const nome = [item.nome, item.variacao].filter(Boolean).join(' · ');
      const linha = elemento('li', '');
      const opcao = elemento('button', nome + ' — ' + item.unidade);
      opcao.type = 'button';
      opcao.onclick = () => {
        produto.value = item.nome;
        unidade.value = item.unidade;
        unidade.readOnly = true;
        medidas.value = item.variacao;
        variacaoCatalogo = item.variacao;
        sugestoes.replaceChildren();
        quantidade.focus();
      };
      linha.append(opcao);
      sugestoes.append(linha);
    }
  }), 180);
}

produto.oninput = () => {
  if (unidade.readOnly) {
    unidade.value = '';
    medidas.value = '';
  }
  unidade.readOnly = false;
  variacaoCatalogo = undefined;
  agendarBusca();
};
produto.onkeydown = evento => {
  const primeiraSugestao = sugestoes.querySelector('button');
  if (evento.key === 'ArrowDown' && primeiraSugestao) {
    evento.preventDefault();
    primeiraSugestao.focus();
  } else if (evento.key === 'Escape') {
    consultaProduto++;
    clearTimeout(atrasoBusca);
    sugestoes.replaceChildren();
  }
};

function limparEditor() {
  indiceEdicao = -1;
  variacaoCatalogo = undefined;
  consultaProduto++;
  for (const campo of [produto, quantidade, unidade, medidas]) campo.value = '';
  unidade.readOnly = false;
  sugestoes.replaceChildren();
  $('adicionar-item').textContent = 'Adicionar item';
  $('cancelar-item').hidden = true;
}

function mostrarItens() {
  $('itens-cotacao').replaceChildren(...itensCotacao.map((item, indice) => {
    const linha = elemento('li', (item.categoriaNome ? item.categoriaNome + ' · ' : '') + descreverItem(item) + ' ');
    const editar = elemento('button', 'Editar');
    const excluir = elemento('button', 'Excluir');
    editar.type = excluir.type = 'button';
    editar.setAttribute('aria-label', 'Editar ' + item.produto);
    excluir.setAttribute('aria-label', 'Excluir ' + item.produto);
    editar.onclick = () => {
      indiceEdicao = indice;
      categoria.value = item.categoria;
      produto.value = item.produto;
      quantidade.value = item.quantidade;
      unidade.value = item.unidade;
      unidade.readOnly = item.unidadeCatalogo;
      variacaoCatalogo = item.variacao;
      medidas.value = item.medidas;
      $('adicionar-item').textContent = 'Salvar item';
      $('cancelar-item').hidden = false;
      produto.focus();
    };
    excluir.onclick = executar(async () => {
      itensCotacao.splice(indice, 1);
      limparEditor();
      mostrarItens();
      await listarDestinos();
    });
    linha.append(editar, excluir);
    return linha;
  }));
  solicitar.disabled = !fornecedor.value || !itensCotacao.length;
}

function descreverItem(item) {
  return item.produto + ' — ' + item.quantidade + (item.unidade ? ' ' + item.unidade : '') +
    (item.medidas ? ' · ' + item.medidas : '');
}

function descreverCotacao(itens, observacao) {
  const linhas = itens.map(descreverItem);
  if (observacao) linhas.push('Observação: ' + observacao);
  return linhas.join('\n');
}

$('cancelar-item').onclick = limparEditor;
fornecedor.onchange = () => { solicitar.disabled = !fornecedor.value || !itensCotacao.length; };
$('adicionar-item').onclick = executar(async () => {
  if (!produto.value.trim()) { produto.focus(); throw new Error('Informe o nome do produto.'); }
  if (!quantidade.value || !quantidade.checkValidity()) {
    quantidade.focus();
    throw new Error('Informe uma quantidade válida.');
  }
  const item = { produto: produto.value.trim(), quantidade: quantidade.valueAsNumber,
    unidade: unidade.value.trim(), medidas: medidas.value.trim(), unidadeCatalogo: unidade.readOnly,
    variacao: variacaoCatalogo, categoria: categoria.value, categoriaNome: categoria.selectedOptions[0]?.textContent };
  if (indiceEdicao < 0) itensCotacao.push(item);
  else itensCotacao[indiceEdicao] = item;
  limparEditor();
  mostrarItens();
  produto.focus();
  await listarDestinos();
});

const abasFornecedor = ['recebidas', 'vendas-pos-venda', 'meu-catalogo', 'tire-duvidas'];

function temPainelFornecedor() {
  return Boolean($('lojas').options.length);
}

function mostrarTela() {
  const rota = location.hash.slice(1);
  const entradaFornecedor = rota === 'cadastro-loja';
  $('titulo-acesso').textContent = entradaFornecedor ? 'Área do fornecedor' : 'Cotações';
  $('orientacao-acesso').textContent = entradaFornecedor
    ? 'Entre com sua conta Google para cadastrar a loja ou acessar seu painel.'
    : 'Entre com sua conta Google para acessar suas cotações.';
  const temLoja = temPainelFornecedor();
  const cadastro = !temLoja && !gestorAtivo && !administradorAtivo && rota === 'cadastro-loja';
  const cliente = !temLoja && !gestorAtivo && !administradorAtivo && !cadastro;
  const historico = cliente && rota === 'meus';
  $('cadastro-loja').hidden = !cadastro;
  $('painel-administrador').hidden = !administradorAtivo;
  $('gestao-cadastros-loja').hidden = rota === 'administracao-vendas';
  const abaAdministrativa = rota === 'administracao-vendas' ? rota : 'administracao';
  $('nav-administrador').querySelectorAll('a[href^="#"]').forEach(link => {
    link.setAttribute('aria-current', link.hash.slice(1) === abaAdministrativa ? 'page' : 'false');
  });
  const aba = abasFornecedor.includes(rota) ? rota : 'recebidas';
  $('area').classList.toggle('tela-historico', historico);
  $('area').classList.toggle('tela-loja', temLoja);
  $('area').classList.toggle('loja-vendas', temLoja && aba === 'vendas-pos-venda');
  $('nav-cliente').hidden = !cliente;
  $('nova-cotacao').hidden = !cliente || historico;
  $('meus').hidden = !historico;
  $('fornecedor').hidden = !temLoja || administradorAtivo;
  $('link-cotacao').setAttribute('aria-current', historico ? 'false' : 'page');
  $('link-pedidos').setAttribute('aria-current', historico ? 'page' : 'false');
  for (const id of abasFornecedor) {
    $(id).hidden = id !== aba;
    $('nav-fornecedor').querySelector('[href="#' + id + '"]').setAttribute('aria-current', id === aba ? 'page' : 'false');
  }
  return temLoja ? aba : null;
}

async function carregarAbaFornecedor(aba) {
  if (aba === 'meu-catalogo') await listarArquivos();
  else if (aba === 'tire-duvidas') await listarDuvidas();
  else if (aba === 'vendas-pos-venda') await Promise.all([listarPedidosLoja(), carregarContatoLoja()]);
  else await listarPedidosLoja();
}

window.addEventListener('hashchange', executar(async () => {
  const aba = mostrarTela();
  if (!contaAtiva) return;
  if (aba) await carregarAbaFornecedor(aba);
  else if (administradorAtivo) await atualizarAdministracao();
  else if (!gestorAtivo && location.hash === '#cadastro-loja') await carregarCadastroLoja();
}));

function tituloPedido(titulo, codigo) {
  const linha = elemento('h3', titulo + ' ');
  const destaque = elemento('span', codigo);
  destaque.className = 'codigo-pedido';
  linha.append(destaque);
  return linha;
}

async function listarMeusPedidos() {
  if (temPainelFornecedor()) return;
  const ativa = sessao;
  const pedidos = await api('meusPedidos');
  if (ativa !== sessao) return;
  const grupos = new Map();
  const lotes = new Map();
  const bloqueados = new Set(pedidos.filter(item => item.versao || item.status_venda).map(item => item.codigo));
  let novas = 0;
  for (const item of pedidos) {
    if (!grupos.has(item.codigo)) {
      const bloco = elemento('article', '');
      const materiais = elemento('p', item.materiais);
      materiais.className = 'materiais-cotados';
      bloco.append(tituloPedido(item.categoria, item.codigo), elemento('p', [item.cidade, item.bairro].filter(Boolean).join(' · ')), materiais);
      if (!bloqueados.has(item.codigo)) {
        const editar = elemento('details', '');
        const formulario = elemento('form', '');
        const rotulo = elemento('label', 'Materiais e quantidades');
        const campo = elemento('textarea', '');
        Object.assign(campo, { value: item.materiais, maxLength: 1000, required: true });
        const salvar = elemento('button', 'Salvar correção');
        const itens = JSON.parse(item.itens_json ?? '[]');
        const entradas = itens.map(produto => {
          const linha = elemento('fieldset', '');
          linha.append(elemento('legend', produto.produto));
          const quantidade = elemento('input', '');
          Object.assign(quantidade, { type: 'number', step: 'any', min: '0.001',
            required: true, value: produto.quantidade });
          const medidas = elemento('input', '');
          Object.assign(medidas, { value: produto.medidas, maxLength: 120 });
          const qtdRotulo = elemento('label', 'Quantidade' + (produto.unidade ? ' (' + produto.unidade + ')' : ''));
          qtdRotulo.append(quantidade);
          const medidasRotulo = elemento('label', 'Medidas ou detalhes');
          medidasRotulo.append(medidas);
          linha.append(qtdRotulo, medidasRotulo);
          formulario.append(linha);
          return { quantidade, medidas };
        });
        if (itens.length) {
          rotulo.textContent = 'Observação (opcional)';
          campo.value = item.materiais.split('\n').slice(itens.length).join('\n').replace(/^Observação: /, '');
          campo.required = false;
          campo.maxLength = 300;
        }
        rotulo.append(campo);
        formulario.append(rotulo, salvar);
        formulario.onsubmit = executar(async () => {
          salvar.disabled = true;
          try {
            const revisados = itens.map((produto, i) => ({ ...produto,
              quantidade: entradas[i].quantidade.valueAsNumber, medidas: entradas[i].medidas.value.trim() }));
            const materiais = revisados.length ? descreverCotacao(revisados, campo.value.trim()) : campo.value;
            await api('editarCotacao', { codigo: item.codigo, materiais, materiaisAnteriores: item.materiais,
              itens: revisados.length ? revisados : null });
            await listarMeusPedidos();
            $('estado').textContent = 'Cotação corrigida.';
          } finally {
            salvar.disabled = false;
          }
        });
        editar.append(elemento('summary', 'Editar cotação'), formulario);
        bloco.append(editar);
      }
      grupos.set(item.codigo, bloco);
      if (item.lote && item.lote !== item.codigo) {
        if (!lotes.has(item.lote)) lotes.set(item.lote, []);
        lotes.get(item.lote).push(bloco);
      }
    }
    const resposta = elemento('article', '');
    resposta.append(elemento('h3', item.nome_fornecedor));
    resposta.append(elemento('p', item.versao
      ? 'Materiais ' + moeda.format(item.preco_centavos / 100) + ' · frete ' + moeda.format(item.frete_centavos / 100) + ' · ' + item.prazo_dias + ' dia(s)'
      : 'Aguardando resposta'));
    if (item.precos_itens_json && item.itens_cotados_json) {
      const precos = JSON.parse(item.precos_itens_json);
      for (const [i, produto] of JSON.parse(item.itens_cotados_json).entries()) {
        resposta.append(elemento('p', produto.produto + ' · ' + moeda.format(precos[i] / 100)));
      }
    }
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
    if (item.status_venda) {
      if (item.fluxo_cobranca) resposta.append(...exibirPagamento(item));
      else resposta.append(elemento('p', item.entregue_em ? 'Entregue' : (
        item.status_venda === 'sinalizada' ? rotuloVenda[item.status_venda] : 'Compra confirmada · aguardando entrega'
      )));

      if (item.whatsapp_loja) {
        const conversa = elemento('a', 'Conversar com a loja no WhatsApp');
        const url = new URL('https://wa.me/' + item.whatsapp_loja);
        url.searchParams.set('text', 'Olá! Gostaria de falar sobre o pedido ' + item.codigo + ' do ObraFácil.');
        conversa.href = url.href;
        conversa.target = '_blank';
        conversa.rel = 'noopener noreferrer';
        resposta.append(conversa);
      }
      if (!item.entregue_em && ['confirmada', 'recebida'].includes(item.status_venda) &&
          (!item.fluxo_cobranca || (item.pago_em && !item.encerramento))) {
        const entrega = elemento('button', 'Confirmar recebimento');
        entrega.type = 'button';
        const erroEntrega = elemento('p', '');
        erroEntrega.setAttribute('role', 'status');
        entrega.onclick = async () => {
          entrega.disabled = true;
          erroEntrega.textContent = '';
          try {
            await api('confirmarEntrega', { codigo: item.codigo, fornecedor: item.fornecedor });
            await listarMeusPedidos();
          } catch (erro) {
            erroEntrega.textContent = erro.message;
          } finally {
            entrega.disabled = false;
          }
        };
        resposta.append(entrega, erroEntrega);
      }
    } else if (item.pode_sinalizar_venda && item.versao) {
      const fechar = elemento('button', 'Fechei com a loja');
      fechar.type = 'button';
      fechar.onclick = executar(async () => {
        fechar.disabled = true;
        try {
          await api('sinalizarVenda', { codigo: item.codigo, fornecedor: item.fornecedor, versao: item.versao });
          await Promise.all([listarMeusPedidos(), listarVendas()]);
        } finally {
          fechar.disabled = false;
        }
      });
      resposta.append(fechar);
    }
    grupos.get(item.codigo).append(resposta);
  }
  $('meus').classList.toggle('novo', novas > 0);
  if (novas) navigator.setAppBadge?.(novas).catch(() => {});
  else navigator.clearAppBadge?.().catch(() => {});
  $('contador').textContent = novas ? '· ' + novas + (novas === 1 ? ' nova resposta' : ' novas respostas') : '';
  const agrupados = new Map();
  for (const [lote, partes] of lotes) {
    const pai = elemento('article', '');
    pai.append(tituloPedido('Pedido', lote), ...partes);
    agrupados.set(partes[0], pai);
    for (const parte of partes.slice(1)) agrupados.set(parte, null);
  }
  const cards = [...grupos.values()].map(bloco => agrupados.has(bloco) ? agrupados.get(bloco) : bloco).filter(Boolean);
  $('pedidos').replaceChildren(...(cards.length ? cards : [elemento('p', 'Nenhuma cotação registrada.')]));
}

const rotuloVenda = {
  sinalizada: 'Venda informada pelo cliente · aguardando confirmação',
  confirmada: 'Venda confirmada',
  recebida: 'Venda confirmada',
};

const formasPagamento = { pix: 'Pix simulado', link: 'Link simulado', entrega: 'Pagamento na entrega' };

const formasReais = { entrega: 'Pagamento na entrega', link: 'Link de pagamento da loja' };

function exibirPagamento(item) {
  if (item.encerramento) return [elemento('p', item.encerramento === 'devolvida' ? 'Devolução registrada' : 'Compra cancelada')];
  const estado = item.entregue_em ? 'Entregue' : item.pago_em
    ? 'Pagamento confirmado pela loja · aguardando entrega' : item.forma_pagamento ? 'Aguardando pagamento' : 'Aguardando cobrança da loja';
  const detalhes = [elemento('p', estado)];
  if (item.preco_centavos != null) detalhes.push(elemento('p',
    'Total da compra · ' + moeda.format((item.preco_centavos + item.frete_centavos) / 100)));
  if (item.forma_pagamento && !item.pago_em) {
    const real = item.fluxo_cobranca === 2;
    detalhes.push(elemento('p', (real ? formasReais : formasPagamento)[item.forma_pagamento]));
    if (real && item.forma_pagamento === 'link' && URL.parse(item.instrucao_pagamento)?.protocol === 'https:') {
      const link = elemento('a', 'Abrir pagamento da loja');
      link.href = item.instrucao_pagamento;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      detalhes.push(link);
    } else if (!real && item.instrucao_pagamento) {
      detalhes.push(elemento('p', item.instrucao_pagamento));
    }
  }
  return detalhes;
}

function controlesCobranca(item, fornecedor) {
  const area = elemento('div', '');
  const real = item.fluxo_cobranca === 2;
  area.append(elemento('p', real ? 'A loja recebe o pagamento e confirma o recebimento neste painel.'
    : 'Simulação. Nenhum valor será cobrado ou devolvido.'));
  const dados = { codigo: item.codigo, fornecedor };
  function acao(rotulo, executarAcao) {
    const botao = elemento('button', rotulo);
    botao.type = 'button';
    botao.onclick = executar(async () => {
      botao.disabled = true;
      try { await executarAcao(); await listarPedidosLoja(); }
      finally { botao.disabled = false; }
    });
    return botao;
  }
  if (!item.pago_em) {
    const escolha = elemento('select', '');
    for (const [forma, titulo] of Object.entries(real ? formasReais : formasPagamento)) {
      if (real && forma === 'link' && !configuracao.linkPagamento && item.forma_pagamento !== 'link') continue;
      escolha.add(new Option(titulo, forma));
    }
    escolha.value = item.forma_pagamento ?? (real ? 'entrega' : 'pix');
    const label = elemento('label', 'Forma de pagamento');
    label.append(escolha);
    area.append(label);
    const link = elemento('input', '');
    if (real) {
      const campo = elemento('label', 'URL do pagamento');
      link.type = 'url';
      link.maxLength = 2048;
      link.value = item.instrucao_pagamento ?? '';
      campo.append(link);
      area.append(campo);
      escolha.onchange = () => { campo.hidden = escolha.value !== 'link'; };
      escolha.onchange();
    }
    area.append(acao(real ? 'Publicar forma de pagamento' : 'Publicar cobrança simulada', () => {
      const forma = escolha.value;
      const identificador = item.codigo.replace(/[^a-z0-9-]/gi, '').slice(0, 55);
      const instrucao = forma === 'pix' ? 'SIMULADO-' + identificador :
        forma === 'link' ? (real ? link.value : 'https://example.com/pagamento/' + identificador) : '';
      return api('registrarCobranca', { ...dados, forma, instrucao });
    }));
    if (item.forma_pagamento) area.append(
      acao(real ? 'Confirmar pagamento recebido' : 'Confirmar pagamento simulado', () => {
        if (real && !window.confirm('Você já conferiu o recebimento do pagamento desta compra?')) return;
        return api('confirmarPagamento', dados);
      }));
    area.append(acao(real ? 'Cancelar pedido' : 'Cancelar pedido simulado', () => api('encerrarCobranca', { ...dados, motivo: 'cancelada' })));
  } else {
    area.append(acao(real ? 'Registrar devolução integral já realizada' : 'Registrar devolução integral simulada', () => {
      if (real && !window.confirm('A loja já devolveu o valor integral ao cliente?')) return;
      return api('encerrarCobranca', { ...dados, motivo: 'devolvida' });
    }));
  }
  return area;
}

async function listarAcertos(ativa) {
  const semanas = await api('acertoSemanal');
  if (ativa !== sessao) return;
  const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', dateStyle: 'short' });
  const cards = semanas.map(({ nome, semana, vendas, pendente, recebido, ajuste }) => {
    const card = elemento('article', '');
    card.append(elemento('h3', nome + ' · semana de ' + data.format(new Date(semana + 'T00:00:00Z'))),
      elemento('p', vendas + ' pedido(s) elegível(is) · pendente ' + moeda.format(pendente / 100)),
      elemento('p', 'Comissão recebida ' + moeda.format(recebido / 100)));
    if (ajuste) card.append(elemento('p', 'Crédito da loja por devolução · ' + moeda.format(-ajuste / 100)));
    return card;
  });
  $('acertos-semanais').replaceChildren(...(cards.length ? cards : [elemento('p', 'Nenhum pedido pago e entregue no acerto.')]));
}

async function listarVendas(dados) {
  const ativa = sessao;
  const { gestor, vendas } = dados?.vendas ? dados : await api('vendas');
  if (ativa !== sessao) return;
  $('comissoes').hidden = !gestor || (administradorAtivo && location.hash !== '#administracao-vendas');
  $('sem-gestao-vendas').hidden = gestor || location.hash !== '#administracao-vendas';
  if (!gestor) return;
  await listarAcertos(ativa);
  if (ativa !== sessao) return;
  $('vendas').replaceChildren(...vendas.map(venda => {
    const card = elemento('article', '');
    const dados = { codigo: venda.codigo, fornecedor: venda.fornecedor };
    card.append(elemento('h3', venda.nome_fornecedor), elemento('p', venda.materiais + ' · ' + venda.cidade));
    if (venda.fluxo_cobranca) card.append(...exibirPagamento(venda));
    else card.append(elemento('p', rotuloVenda[venda.status]));
    if (venda.encerramento) return card;
    if (venda.status === 'sinalizada' && venda.itens_vendidos_json) {
      const itens = JSON.parse(venda.itens_vendidos_json);
      for (const item of itens) {
        card.append(elemento('p', item.produto + ' · ' + moeda.format(item.preco / 100) + ' · ' + item.taxa / 100 + '%'));
      }
      card.append(elemento('p', 'Frete · ' + moeda.format(venda.frete_centavos / 100)));
      const comissao = itens.reduce((total, item) => total + Math.floor((item.preco * item.taxa + 5000) / 10000), 0);
      card.append(elemento('p', 'Comissão prevista · ' + moeda.format(comissao / 100)));
      const confirmar = elemento('button', 'Confirmar venda');
      confirmar.onclick = executar(async () => {
        confirmar.disabled = true;
        try {
          await api('confirmarVenda', dados);
          await Promise.all([listarVendas(), listarMeusPedidos()]);
        } finally {
          confirmar.disabled = false;
        }
      });
      card.append(confirmar);
    } else if (venda.status === 'sinalizada') {
      const formulario = document.createElement('form');
      const discriminada = venda.lajes_centavos != null && venda.ferragens_centavos != null;
      if (!discriminada) {
        card.append(elemento('p', 'Orçamento anterior à separação de materiais. Informe os valores de lajes e ferragens para confirmar.'));
      }
      for (const [nome, rotulo] of [
        ['lajes', 'Lajes (R$) · ' + venda.regra_lajes / 100 + '%'],
        ['ferragens', 'Ferragens (R$) · ' + venda.regra_ferragens / 100 + '%'],
        ['frete', 'Frete (R$) · sem comissão'],
      ]) {
        const label = elemento('label', rotulo);
        const input = document.createElement('input');
        Object.assign(input, { name: nome, type: 'text', inputMode: 'decimal',
          value: decimais.format((venda[nome + '_centavos'] ?? 0) / 100),
          readOnly: discriminada, maxLength: 18, required: true });
        label.append(input);
        formulario.append(label);
      }
      formulario.append(elemento('button', 'Confirmar venda'));
      formulario.onsubmit = executar(async () => {
        const valores = Object.fromEntries(['lajes', 'ferragens', 'frete'].map(chave => [
          chave, lerCentavos(formulario.elements[chave]),
        ]));
        await api('confirmarVenda', { ...dados, ...valores });
        await Promise.all([listarVendas(), listarMeusPedidos()]);
      });
      card.append(formulario);
    } else {
      const elegivel = !venda.fluxo_cobranca || (venda.pago_em && venda.entregue_em);
      const rotulo = venda.status === 'recebida' ? 'Comissão recebida' :
        elegivel ? 'Comissão a receber' : 'Comissão prevista · aguarda pagamento e entrega';
      card.append(elemento('p', rotulo + ' · ' + moeda.format(venda.comissao_centavos / 100)));
      if (venda.status === 'confirmada' && elegivel) {
        const receber = elemento('button', 'Marcar comissão como recebida');
        receber.onclick = executar(async () => {
          await api('receberComissao', dados);
          await listarVendas();
        });
        card.append(receber);
      }
    }
    return card;
  }));
  if (!vendas.length) $('vendas').append(elemento('p', 'Nenhuma venda informada.'));
}

$('atualizar-vendas').onclick = executar(listarVendas);

function chaveRascunho(loja, item) {
  // O identificador só separa rascunhos locais. A API valida a conta e o acesso à loja.
  return 'orcamento:' + JSON.stringify([contaAtiva, loja, item.codigo, item.revisao_itens, item.versao]);
}

async function listarPedidosLoja() {
  const ativa = sessao;
  const loja = $('lojas').value;
  if (!loja) return;
  const pedidos = await api('pedidosLoja', { fornecedor: loja });
  if (ativa !== sessao || loja !== $('lojas').value) return;
  const abertas = pedidos.filter(item => !item.status_venda);
  const vendas = pedidos.filter(item => item.status_venda);
  $('vendas-loja').replaceChildren(...(vendas.length ? vendas.map(item => {
    const card = elemento('article', '');
    const materiais = elemento('p', item.materiais);
    materiais.className = 'materiais-cotados';
    const status = item.entregue_em ? 'Entregue' : item.status_venda === 'sinalizada'
      ? 'Compra informada pelo cliente · aguardando confirmação'
      : 'Compra confirmada · aguardando entrega';
    card.append(tituloPedido(item.categoria, item.codigo),
      elemento('p', [item.cidade, item.bairro].filter(Boolean).join(' · ')), materiais);
    if (item.preco_centavos != null) card.append(elemento('p',
      'Materiais ' + moeda.format(item.preco_centavos / 100) +
      ' · frete ' + moeda.format(item.frete_centavos / 100) + ' · ' + item.prazo_dias + ' dia(s)'));
    if (item.fluxo_cobranca) {
      card.append(...exibirPagamento(item));
      if (!item.encerramento) card.append(controlesCobranca(item, loja));
    } else card.append(elemento('p', status));
    return card;
  }) : [elemento('p', 'Nenhuma venda registrada para esta loja.')]));
  $('recebidos').replaceChildren(...abertas.map(item => {
    const bloco = elemento('article', '');
    const materiais = elemento('p', item.materiais);
    materiais.className = 'materiais-cotados';
    bloco.append(tituloPedido(item.categoria, item.codigo), elemento('p', [item.cidade, item.bairro].filter(Boolean).join(' · ')), materiais);
    const resposta = document.createElement('form');
    const itens = JSON.parse(item.itens_json ?? '[]');
    const precos = JSON.parse(item.precos_itens_json ?? '[]');
    const camposMateriais = itens.length
      ? itens.map((produto, indice) => ['item-' + indice, descreverItem(produto) + ' · Valor total (R$)', precos[indice]])
      : [['preco', 'Materiais (R$)', item.preco_centavos]];
    for (const [nome, titulo, valor] of [
      ...camposMateriais,
      ['frete', 'Frete (R$)', item.frete_centavos],
      ['prazo', 'Prazo em dias', item.prazo_dias],
    ]) {
      const rotulo = elemento('label', titulo);
      const campo = document.createElement('input');
      Object.assign(campo, { name: nome, required: true });
      if (nome === 'prazo') {
        Object.assign(campo, { type: 'number', min: '0', step: '1', value: valor ?? '' });
      } else {
        Object.assign(campo, { type: 'text', inputMode: 'decimal', maxLength: 18,
          value: valor == null ? '' : decimais.format(valor / 100) });
      }
      rotulo.append(campo);
      resposta.append(rotulo);
    }
    const enviar = elemento('button', item.versao ? 'Atualizar orçamento' : 'Enviar orçamento');
    const mensagem = elemento('p', '');
    mensagem.setAttribute('role', 'status');
    const campos = [...resposta.querySelectorAll('input')];
    let chave;
    try {
      chave = chaveRascunho(loja, item);
      const rascunho = JSON.parse(sessionStorage.getItem(chave));
      if (rascunho) {
        for (const campo of campos) campo.value = rascunho[campo.name] ?? campo.value;
      }
    } catch { /* O envio continua disponível quando o navegador bloqueia armazenamento. */ }

    resposta.addEventListener('input', () => {
      mensagem.textContent = '';
      if (!chave) return;
      try {
        const valores = Object.fromEntries(campos.map(campo => [campo.name, campo.value]));
        sessionStorage.setItem(chave, JSON.stringify(valores));
      } catch { /* O formulário mantém os valores enquanto estiver aberto. */ }
    });
    resposta.addEventListener('invalid', () => {
      mensagem.textContent = 'Confira o campo destacado. Informe 0 para frete grátis.';
    }, true);
    resposta.append(enviar, mensagem);
    resposta.onsubmit = async evento => {
      evento.preventDefault();
      if (enviar.disabled) return;
      enviar.disabled = true;
      mensagem.textContent = 'Enviando orçamento…';
      try {
        const { preco, frete, prazo } = resposta.elements;
        const precosItens = itens.length ? itens.map((_, i) => lerCentavos(resposta.elements['item-' + i])) : null;
        const precoCentavos = preco ? lerCentavos(preco) : precosItens.reduce((total, valor) => total + valor, 0);
        if (!precoCentavos) {
          (preco ?? resposta.elements['item-0']).focus();
          throw new Error('Informe um valor de materiais maior que zero.');
        }
        const resultado = await api('responder', {
          codigo: item.codigo, fornecedor: loja, versao: item.versao,
          materiaisCotados: item.lote ? null : item.materiais, revisaoItens: item.revisao_itens,
          precoCentavos, precosItens, freteCentavos: lerCentavos(frete), prazoDias: prazo.valueAsNumber,
        });
        if (chave) {
          try { sessionStorage.removeItem(chave); } catch { /* O orçamento já foi gravado. */ }
        }
        item.versao = resultado.versao;
        try { chave = chaveRascunho(loja, item); } catch { chave = undefined; }
        enviar.textContent = 'Atualizar orçamento';
        mensagem.textContent = 'Orçamento registrado.';
      } catch (erro) {
        mensagem.textContent = erro.message || 'Falha ao enviar. Tente novamente.';
      } finally {
        enviar.disabled = false;
      }
    };
    bloco.append(resposta);
    return bloco;
  }));
  if (!abertas.length) $('recebidos').append(elemento('p', 'Nenhuma cotação aberta para esta loja.'));
  if (vendas.length && !$('vendas-pos-venda').hidden) await listarVendas();
}

form.onsubmit = executar(async () => {
  if (solicitar.disabled) return;
  if (produto.value.trim() || indiceEdicao >= 0) throw new Error('Adicione ou salve o item em edição antes de enviar.');
  const destino = fornecedor.value;
  const nomePreferido = fornecedor.selectedOptions[0]?.textContent;
  const observacao = form.elements.observacao.value.trim();
  const materiais = descreverCotacao(itensCotacao, observacao);
  if (materiais.length > 1000) throw new Error('Encurte a descrição dos itens ou a observação para enviar a cotação.');
  solicitar.disabled = true;
  form.inert = true;
  let pedido;
  try {
    const dados = {
      cidade: cidade.value, bairro: form.elements.bairro.value.trim(), observacao, itens: itensCotacao.map(item => ({ ...item })),
      fornecedor: destino === '*' ? null : destino,
    };
    pedido = await api('distribuir', dados);
    if (!pedido.codigo) {
      const nomes = pedido.semDestino.map(item => item.produto).join(', ');
      if (pedido.semDestino.length === itensCotacao.length) {
        throw new Error('Nenhuma loja selecionada tem os itens no catálogo: ' + nomes);
      }
      const avisos = [];
      if (pedido.alternativas.length) {
        avisos.push('Itens sem correspondência no catálogo de ' + nomePreferido + ' serão cotados em outras lojas:',
          ...pedido.alternativas.map(item => item.produto + ' → ' + item.loja));
      }
      if (nomes) avisos.push('Itens sem fornecedor para esta cotação: ' + nomes + '.');
      if (!window.confirm(avisos.join('\n') + '\n\nAutoriza o envio assim?')) return;
      pedido = await api('distribuir', { ...dados, aceitarSemDestino: pedido.semDestino.map(item => item.indice),
        aceitarOutrasLojas: pedido.alternativas.map(item => item.chave) });
      if (!pedido.codigo) throw new Error('A disponibilidade mudou. Confira os itens e tente novamente.');
    }
  } finally {
    form.inert = false;
    mostrarItens();
  }
  $('estado').textContent = pedido.codigo + ' · ' + pedido.codigos.length + ' cotação(ões) enviada(s).';
  itensCotacao.length = 0;
  form.elements.observacao.value = '';
  mostrarItens();
  await listarMeusPedidos();
});
categoria.onchange = executar(async () => {
  limparEditor();
  await listarDestinos();
});
cidade.onchange = executar(async () => {
  if (unidade.readOnly) unidade.value = '';
  unidade.readOnly = false;
  await listarDestinos();
});
$('atualizar').onclick = executar(listarMeusPedidos);
const arquivoCatalogo = $('arquivo-catalogo');
const estadoCatalogo = $('estado-catalogo');
const revisaoCatalogo = $('revisao-catalogo');
const salvarCatalogo = $('salvar-catalogo');
let categoriasCatalogo = new Map();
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

$('atualizar-loja').onclick = $('atualizar-vendas-loja').onclick = executar(listarPedidosLoja);

const contatoLoja = $('contato-loja');

async function carregarContatoLoja() {
  const fornecedor = $('lojas').value;
  const ativa = sessao;
  const campo = contatoLoja.elements.whatsapp;
  contatoLoja.inert = true;
  campo.value = '';
  $('estado-contato-loja').textContent = '';
  const contato = await api('contatoLoja', { fornecedor });
  if (ativa !== sessao || fornecedor !== $('lojas').value) return;
  campo.value = contato.whatsapp;
  contatoLoja.inert = false;
}

contatoLoja.onsubmit = executar(async () => {
  const fornecedor = $('lojas').value;
  const ativa = sessao;
  contatoLoja.inert = true;
  try {
    const contato = await api('salvarContatoLoja', { fornecedor, whatsapp: contatoLoja.elements.whatsapp.value });
    if (ativa !== sessao || fornecedor !== $('lojas').value) return;
    contatoLoja.elements.whatsapp.value = contato.whatsapp;
    $('estado-contato-loja').textContent = 'WhatsApp salvo.';
  } finally {
    if (ativa === sessao && fornecedor === $('lojas').value) contatoLoja.inert = false;
  }
});

$('lojas').onchange = executar(async () => {
  limparRevisao();
  $('enviar-duvida').reset();
  $('estado-duvidas').textContent = '';
  $('recebidos').replaceChildren();
  $('vendas-loja').replaceChildren();
  $('arquivos-catalogo').replaceChildren();
  $('lista-duvidas').replaceChildren();
  await carregarAbaFornecedor(mostrarTela());
});

const catalogo = (acao, dados) => api(acao, dados, '/api/cotacoes/catalogo');

function revisarProdutos() {
  const itens = revisao.produtos;
  salvarCatalogo.disabled = !itens.length;
  revisaoCatalogo.replaceChildren(...itens.map((produto, indice) => {
    const card = elemento('article', '');
    const estado = elemento('p', '');
    const validar = () => {
      estado.textContent = produto.nome.trim() && produto.codigo.trim() && produto.unidade.trim() && revisao.categorias.has(produto.categoria)
        ? 'Pronto para revisar' : 'Revisar · confira o nome, a categoria e a unidade';
    };
    card.append(estado);
    for (const [chave, titulo, limite] of [
      ['nome', 'Produto', 180], ['codigo', 'Código', 80], ['unidade', 'Unidade', 24], ['categoria', 'Categoria', 0],
    ]) {
      const label = elemento('label', titulo);
      const campo = documentoCampo(chave, limite, produto);
      campo.oninput = () => { produto[chave] = campo.value; validar(); };
      label.append(campo);
      card.append(label);
    }
    const excluir = elemento('button', 'Retirar da importação');
    excluir.type = 'button';
    excluir.onclick = () => { itens.splice(indice, 1); revisarProdutos(); };
    card.append(excluir);
    validar();
    return card;
  }));
}

function documentoCampo(chave, limite, produto) {
  if (chave === 'categoria') {
    const campo = elemento('select', '');
    campo.add(new Option('Escolha a categoria', ''));
    for (const [id, nome] of revisao.categorias) campo.add(new Option(nome, id));
    campo.value = revisao.categorias.has(produto.categoria) ? produto.categoria : '';
    return campo;
  }
  const campo = elemento('input', '');
  campo.maxLength = limite;
  campo.value = produto[chave] ?? '';
  return campo;
}

arquivoCatalogo.onchange = async () => {
  const arquivo = arquivoCatalogo.files[0];
  const leitura = ++leituraCatalogo;
  const fornecedor = $('lojas').value;
  revisao = undefined;
  salvarCatalogo.disabled = true;
  estadoCatalogo.textContent = '';
  revisaoCatalogo.replaceChildren();
  if (!arquivo) return;
  const csv = /\.csv$/i.test(arquivo.name);
  const progresso = mensagem => { if (leitura === leituraCatalogo) estadoCatalogo.textContent = mensagem; };
  try {
    if (arquivo.size > (csv ? limiteArquivo : limiteDocumento)) {
      throw new Error(csv ? 'O CSV pode ter até 512 KB.' : 'O PDF ou a foto pode ter até 1 MB.');
    }
    progresso('Lendo catálogo…');
    const permitidas = await catalogo('categoriasCatalogo', { fornecedor });
    const categorias = new Map(permitidas.map(id => [id, categoriasCatalogo.get(id) ?? id]));
    const produtos = csv ? lerCSV(await arquivo.text()) : sugerirProdutos(await extrairTexto(arquivo, progresso), categorias);
    if (leitura !== leituraCatalogo) return;
    if (!produtos.length || produtos.length > maximoProdutos) {
      throw new Error('O arquivo precisa ter entre 1 e ' + maximoProdutos + ' produtos reconhecidos.');
    }
    revisao = { fornecedor, produtos, categorias, original: csv ? null : arquivo };
    revisarProdutos();
    progresso(produtos.length + ' linha(s) para revisar. Retire títulos ou informações que não sejam produtos.');
  } catch (erro) {
    progresso(erro.message);
  }
};

async function codificarArquivo(arquivo) {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const partes = [];
  for (let i = 0; i < bytes.length; i += 8192) partes.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return { nome: arquivo.name, tipo: arquivo.type, conteudo: btoa(partes.join('')) };
}

async function listarArquivos() {
  const ativa = sessao;
  const fornecedor = $('lojas').value;
  if (!fornecedor) return;
  $('arquivos-catalogo').replaceChildren();
  const arquivos = await catalogo('arquivosCatalogo', { fornecedor });
  if (ativa !== sessao || fornecedor !== $('lojas').value) return;
  const lista = arquivos.map(item => {
    const bloco = elemento('article', '');
    const codigos = JSON.parse(item.produtos_json);
    const baixar = elemento('button', 'Baixar original');
    baixar.type = 'button';
    baixar.onclick = executar(async () => {
      const original = await catalogo('baixarArquivo', { fornecedor, codigo: item.id });
      if (ativa !== sessao || fornecedor !== $('lojas').value) return;
      const bytes = Uint8Array.from(atob(original.conteudo), letra => letra.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const link = elemento('a', '');
      link.href = url;
      link.download = original.nome;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    bloco.append(elemento('p', item.nome), elemento('p', codigos.length === 1
      ? 'Produto: ' + codigos[0] : codigos.length + ' produtos vinculados'), baixar);
    return bloco;
  });
  $('arquivos-catalogo').replaceChildren(...(lista.length ? lista : [elemento('p', 'Nenhum PDF ou foto arquivado.')]));
}

$('atualizar-arquivos').onclick = executar(listarArquivos);

async function listarDuvidas() {
  const ativa = sessao;
  const fornecedor = $('lojas').value;
  $('lista-duvidas').replaceChildren();
  if (!fornecedor) return;
  const duvidas = await api('minhasDuvidas', { fornecedor });
  if (ativa !== sessao || fornecedor !== $('lojas').value) return;
  $('lista-duvidas').replaceChildren(...duvidas.map(item => {
    const card = elemento('article', '');
    card.append(elemento('p', item.pergunta), elemento('p', item.resposta ?? 'Aguardando resposta'));
    return card;
  }));
}

$('enviar-duvida').onsubmit = executar(async evento => {
  const formDuvida = evento.currentTarget;
  const botao = formDuvida.querySelector('button');
  const fornecedor = $('lojas').value;
  const ativa = sessao;
  const estado = $('estado-duvidas');
  botao.disabled = true;
  try {
    await api('enviarDuvida', { fornecedor, mensagem: formDuvida.elements.mensagem.value });
    if (ativa !== sessao || fornecedor !== $('lojas').value) return;
    formDuvida.reset();
    estado.textContent = 'Dúvida enviada. Acompanhe a resposta aqui.';
    await listarDuvidas();
  } catch (erro) {
    if (ativa === sessao && fornecedor === $('lojas').value) estado.textContent = erro.message;
  } finally {
    botao.disabled = false;
  }
});

async function listarDuvidasGestor() {
  const ativa = sessao;
  const duvidas = await api('duvidasGestor');
  if (ativa !== sessao) return;
  const lista = duvidas.map(item => {
    const card = elemento('article', '');
    card.append(elemento('h3', item.loja), elemento('p', item.pergunta));
    if (item.resposta) card.append(elemento('p', 'Resposta: ' + item.resposta));
    else {
      const formResposta = elemento('form', '');
      const label = elemento('label', 'Resposta');
      const campo = elemento('textarea', '');
      campo.maxLength = 1200;
      campo.required = true;
      label.append(campo);
      const botao = elemento('button', 'Responder');
      formResposta.append(label, botao);
      formResposta.onsubmit = executar(async () => {
        botao.disabled = true;
        try {
          await api('responderDuvida', { codigo: item.id, mensagem: campo.value });
          await listarDuvidasGestor();
        } finally {
          botao.disabled = false;
        }
      });
      card.append(formResposta);
    }
    return card;
  });
  $('lista-duvidas-gestor').replaceChildren(...(lista.length ? lista : [elemento('p', 'Nenhuma dúvida recebida.')]));
}

$('atualizar-duvidas-gestor').onclick = executar(listarDuvidasGestor);
$('duvidas-gestor').ontoggle = executar(async () => {
  if ($('duvidas-gestor').open) await listarDuvidasGestor();
});

$('catalogo-importar').onsubmit = async evento => {
  evento.preventDefault();
  if (!revisao || revisao.fornecedor !== $('lojas').value || salvarCatalogo.disabled) return;
  const envio = revisao;
  const leitura = leituraCatalogo;
  salvarCatalogo.disabled = true;
  try {
    const { produtos, erros } = validarProdutos(envio.produtos, envio.categorias);
    if (erros.length) throw new Error(erros[0].replace(/Registro (\d+):/, (_, linha) => 'Produto ' + (Number(linha) - 1) + ':'));
    const arquivo = envio.original ? await codificarArquivo(envio.original) : null;
    if (leitura !== leituraCatalogo) return;
    const { total } = await catalogo('importar', { fornecedor: envio.fornecedor, produtos, arquivo });
    if (leitura !== leituraCatalogo) return;
    limparRevisao();
    estadoCatalogo.textContent = total + ' produto(s) salvos no catálogo.';
    if (arquivo) await listarArquivos();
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
    mensageria.onMessage(() => { if (contaAtiva) executar(listarMeusPedidos)(); });
  }
  const codigo = await mensageria.getToken({ serviceWorkerRegistration: registro, vapidKey: configuracao.vapidKey });
  await api('ativarAvisos', { token: codigo });
  codigoAparelho = codigo;
  localStorage.setItem('obrafacil-cotacoes-aparelho', codigo);
  $('estado').textContent = 'Avisos ativados neste aparelho.';
});
window.addEventListener('focus', () => { if (contaAtiva) executar(listarMeusPedidos)(); });
async function requisitarSessao(opcoes) {
  const resposta = await fetch('/api/cotacoes/sessao', opcoes);
  const dados = await resposta.json();
  if (!resposta.ok) throw new Error(dados.erro);
  return dados;
}

$('sair').onclick = executar(async () => {
  const ativa = sessao;
  $('sair').disabled = true;
  try {
    if (codigoAparelho) {
      await api('desativarAvisos', { token: codigoAparelho });
      localStorage.removeItem('obrafacil-cotacoes-aparelho');
    }
    await requisitarSessao({ method: 'DELETE', headers: { 'X-Cotacoes-Conta': contaAtiva } });
    if (ativa === sessao) limparSessao();
  } finally {
    $('sair').disabled = false;
  }
});

function limparSessao() {
  contaAtiva = undefined;
  codigoAparelho = undefined;
  sessao++;
  consulta++;
  $('area').hidden = $('sair').hidden = true;
  $('login').hidden = false;
  $('estado').textContent = '';
  $('arquivos-catalogo').replaceChildren();
  $('lista-duvidas').replaceChildren();
  $('lista-duvidas-gestor').replaceChildren();
  $('enviar-duvida').reset();
  $('estado-duvidas').textContent = '';
  $('pedidos').replaceChildren();
  $('vendas').replaceChildren();
  $('acertos-semanais').replaceChildren();
  $('comissoes').hidden = true;
  administradorAtivo = false;
  gestorAtivo = false;
  $('lista-cadastros-loja').replaceChildren();
  $('form-cadastro-loja').reset();
  $('recebidos').replaceChildren();
  $('vendas-loja').replaceChildren();
  $('lojas').replaceChildren();
  form.reset();
  itensCotacao.length = 0;
  limparEditor();
  mostrarItens();
  limparRevisao();
  navigator.clearAppBadge?.().catch(() => {});
  window.google?.accounts.id.disableAutoSelect();
}

const entrar = executar(async ({ credential }) => {
  const { conta } = await requisitarSessao({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credencial: credential }),
  });
  await abrirSessao(conta);
});

async function abrirSessao(conta) {
  contaAtiva = conta;
  codigoAparelho = localStorage.getItem('obrafacil-cotacoes-aparelho');
  const ativa = ++sessao;
  const [categorias, lojas, dadosVendas] = await Promise.all([api('categorias'), api('minhasLojas'), api('vendas')]);
  if (ativa !== sessao) return;
  categoriasCatalogo = new Map(categorias.map(item => [item.id, item.nome]));
  $('categorias-catalogo').textContent = 'Códigos de categoria: ' + categorias.map(item => item.nome + ' = ' + item.id).join(', ') + '.';
  categoria.replaceChildren(new Option('Escolha a categoria', ''), ...categorias.map(item => new Option(item.nome, item.id)));
  $('lojas').replaceChildren(...lojas.map(item => new Option(item.nome, item.id)));
  administradorAtivo = dadosVendas.administrador === true;
  gestorAtivo = dadosVendas.gestor === true;
  montarCategoriasCadastro(categorias);
  $('login').hidden = true;
  $('area').hidden = $('sair').hidden = false;
  const aba = mostrarTela();
  if (administradorAtivo) {
    await atualizarAdministracao(dadosVendas);
  } else if (aba) {
    await Promise.all([carregarAbaFornecedor(aba), listarVendas(dadosVendas)]);
  } else if (gestorAtivo) {
    await listarVendas(dadosVendas);
  } else {
    if (location.hash === '#cadastro-loja') await carregarCadastroLoja();
    $('avisos').hidden = !(configuracao.firebase && configuracao.vapidKey && window.Notification && navigator.serviceWorker && window.firebase?.messaging?.isSupported());
    await Promise.all([listarDestinos(), listarMeusPedidos(), listarVendas(dadosVendas)]);
    if (ativa === sessao && location.hash === '#meus') $('meus').focus();
  }
}

function montarCategoriasCadastro(categorias) {
  $('categorias-cadastro-loja').querySelector('div').replaceChildren(...categorias.map(categoria => {
    const label = elemento('label', '');
    const campo = elemento('input', '');
    campo.type = 'checkbox';
    campo.name = 'categorias';
    campo.value = categoria.id;
    label.append(campo, ' ' + categoria.nome);
    return label;
  }));
}

async function carregarCadastroLoja() {
  const ativa = sessao;
  const cadastro = await api('meuCadastroLoja');
  if (ativa !== sessao) return;
  const estado = $('estado-cadastro-loja');
  $('form-cadastro-loja').hidden = ['pendente', 'aprovado'].includes(cadastro?.estado);
  estado.textContent = cadastro?.estado === 'pendente' ? 'Cadastro enviado · aguardando aprovação.' :
    cadastro?.estado === 'aprovado' ? 'Cadastro aprovado · ' + cadastro.codigo :
    cadastro?.estado === 'recusado' ? 'Cadastro recusado. Você pode enviar uma nova solicitação.' : '';
}

$('form-cadastro-loja').onsubmit = executar(async evento => {
  const cadastro = evento.currentTarget;
  const dados = new FormData(cadastro);
  const categorias = dados.getAll('categorias');
  if (!categorias.length) throw new Error('Selecione pelo menos uma categoria.');
  cadastro.inert = true;
  try {
    await api('solicitarCadastroLoja', { ...Object.fromEntries(dados), categorias });
    await carregarCadastroLoja();
  } finally { cadastro.inert = false; }
});

async function listarCadastrosLoja() {
  const ativa = sessao;
  const cadastros = await api('listarCadastrosLoja');
  if (ativa !== sessao) return;
  $('lista-cadastros-loja').replaceChildren(...cadastros.map(cadastro => {
    const card = elemento('article', '');
    const categorias = JSON.parse(cadastro.categorias).map(id => categoriasCatalogo.get(id) ?? id);
    card.append(elemento('h4', cadastro.nome), elemento('p', cadastro.cidade + ' · ' + categorias.join(', ')),
      elemento('p', cadastro.whatsapp), elemento('p', cadastro.estado + ' · ' + cadastro.codigo));
    if (cadastro.estado === 'pendente') {
      const decisao = elemento('form', '');
      for (const [nome, titulo] of [['lajes', 'Comissão de lajes (%)'], ['ferragens', 'Comissão de ferragens (%)']]) {
        const label = elemento('label', titulo);
        const campo = elemento('input', '');
        Object.assign(campo, { name: nome, type: 'number', min: '0', max: '100', step: '0.01', required: true });
        label.append(campo);
        decisao.append(label);
      }
      const aprovar = elemento('button', 'Aprovar loja');
      const recusar = elemento('button', 'Recusar cadastro');
      recusar.type = 'button';
      async function decidir(estado) {
        decisao.inert = true;
        try {
          await api('decidirCadastroLoja', { codigo: cadastro.codigo, estado,
            lajes: Math.round(decisao.elements.lajes.valueAsNumber * 100),
            ferragens: Math.round(decisao.elements.ferragens.valueAsNumber * 100) });
          await listarCadastrosLoja();
        } finally { decisao.inert = false; }
      }
      decisao.onsubmit = executar(() => decidir('aprovado'));
      recusar.onclick = executar(() => decidir('recusado'));
      decisao.append(aprovar, recusar);
      card.append(decisao);
    }
    return card;
  }));
  if (!cadastros.length) $('lista-cadastros-loja').textContent = 'Nenhum cadastro recebido.';
}

async function atualizarAdministracao(dadosVendas) {
  if (location.hash === '#administracao-vendas') await listarVendas(dadosVendas);
  else {
    $('comissoes').hidden = true;
    $('sem-gestao-vendas').hidden = true;
    await listarCadastrosLoja();
  }
}

$('atualizar-cadastros-loja').onclick = executar(listarCadastrosLoja);

async function iniciar() {
  const [resposta, { conta }] = await Promise.all([fetch('/api/cotacoes'), requisitarSessao()]);
  configuracao = await resposta.json();
  const { googleClientId } = configuracao;
  if (googleClientId && window.google?.accounts?.id) {
    google.accounts.id.initialize({ client_id: googleClientId, callback: entrar });
    google.accounts.id.renderButton($('login'), { theme: 'outline', size: 'large' });
  } else if (!conta) {
    $('estado').textContent = 'O login Google precisa ser configurado na prévia.';
  }
  if (conta) await abrirSessao(conta);
  else mostrarTela();
}

if (document.readyState === 'complete') executar(iniciar)();
else window.addEventListener('load', executar(iniciar), { once: true });
