export const campos = ['codigo', 'nome', 'categoria', 'unidade', 'variacao', 'foto', 'ficha_tecnica', 'cartela'];
export const maximoProdutos = 500;
export const limiteArquivo = 512 * 1024;

export function lerCSV(entrada) {
  const texto = entrada.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  const separador = texto.split('\n', 1)[0].includes(';') ? ';' : ',';
  const linhas = [];
  let linha = [];
  let campo = '';
  let entreAspas = false;
  let aposAspas = false;

  for (let i = 0; i <= texto.length; i++) {
    const caractere = texto[i] ?? '\n';
    if (entreAspas) {
      if (caractere !== '"') campo += caractere;
      else if (texto[i + 1] === '"') { campo += '"'; i++; }
      else { entreAspas = false; aposAspas = true; }
    } else if (caractere === separador || caractere === '\n') {
      linha.push(campo.trim());
      campo = '';
      aposAspas = false;
      if (caractere === '\n') {
        if (linha.some(Boolean)) linhas.push(linha);
        linha = [];
      }
    } else if (caractere === '"' && !campo && !aposAspas) {
      entreAspas = true;
    } else {
      if (aposAspas || caractere === '"') throw new Error('O arquivo tem aspas fora de posição.');
      campo += caractere;
    }
  }
  if (entreAspas) throw new Error('O arquivo tem um campo com aspas abertas.');
  const cabecalho = linhas.shift()?.map(nome => nome.toLowerCase());
  if (!cabecalho || campos.slice(0, 4).some(nome => !cabecalho.includes(nome)) ||
      new Set(cabecalho).size !== cabecalho.length || cabecalho.some(nome => !campos.includes(nome))) {
    throw new Error('Use as colunas do modelo CSV.');
  }
  return linhas.map((valores, i) => {
    if (valores.length !== cabecalho.length) throw new Error('Colunas incompletas no registro ' + (i + 2) + '.');
    return Object.fromEntries(cabecalho.map((nome, j) => [nome, valores[j]]));
  });
}

export function validarProdutos(itens, categorias) {
  if (!Array.isArray(itens) || !itens.length || itens.length > maximoProdutos) {
    return { produtos: [], erros: ['Inclua entre 1 e ' + maximoProdutos + ' produtos por arquivo.'] };
  }
  const erros = [];
  const codigos = new Set();
  const produtos = itens.map((item, i) => {
    const produto = Object.fromEntries(campos.map(chave => [
      chave, typeof item?.[chave] === 'string' ? item[chave].trim() : '',
    ]));
    const { codigo, nome, categoria, unidade, variacao, ...links } = produto;
    const erro = mensagem => erros.push('Registro ' + (i + 2) + ': ' + mensagem);
    if (!codigo || codigo.length > 80 || !nome || nome.length > 180 ||
        !unidade || unidade.length > 24 || variacao.length > 100) erro('confira código, nome, unidade e variação.');
    if (!categorias.has(categoria)) erro('categoria inválida. Use o código indicado no painel.');
    if (codigos.has(codigo)) erro('código duplicado no arquivo.');
    codigos.add(codigo);
    for (const [chave, valor] of Object.entries(links)) {
      if (!valor) continue;
      let url;
      try { url = new URL(valor); } catch {}
      if (valor.length > 500 || url?.protocol !== 'https:' || url.username || url.password) {
        erro(chave + ' precisa ter um endereço HTTPS válido.');
      }
    }
    return produto;
  });
  return { produtos, erros };
}
