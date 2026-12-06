const recursos = new URL('./leitores/', import.meta.url);
export const limiteDocumento = 1024 * 1024;
const maximoPaginas = 12;
const de = nome => new URL(nome, recursos).href;

async function prepararOCR() {
  const { default: { createWorker } } = await import(de('tesseract.mjs'));
  return createWorker('por', 1, {
    workerPath: de('ocr-worker.js'),
    corePath: recursos.href,
    langPath: recursos.href.replace(/\/$/, ''),
    workerBlobURL: false,
  });
}

export async function extrairTexto(arquivo, progresso) {
  let ocr;
  async function reconhecer(imagem) {
    ocr ??= await prepararOCR();
    return (await ocr.recognize(imagem)).data.text;
  }
  try {
    if (arquivo.type === 'image/png' || arquivo.type === 'image/jpeg') {
      const imagem = await createImageBitmap(arquivo);
      try {
        const proporcao = Math.min(1, 2200 / Math.max(imagem.width, imagem.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(imagem.width * proporcao));
        canvas.height = Math.max(1, Math.round(imagem.height * proporcao));
        canvas.getContext('2d').drawImage(imagem, 0, 0, canvas.width, canvas.height);
        return await reconhecer(canvas);
      } finally {
        imagem.close();
      }
    }
    if (arquivo.type !== 'application/pdf') throw new Error('Escolha um PDF, uma foto JPG/PNG ou um CSV.');
    const { getDocument, GlobalWorkerOptions } = await import(de('pdf.mjs'));
    GlobalWorkerOptions.workerSrc = de('pdf.worker.mjs');
    const tarefa = getDocument({ data: await arquivo.arrayBuffer(), isEvalSupported: false, stopAtErrors: true });
    try {
      const pdf = await tarefa.promise;
      if (pdf.numPages > maximoPaginas) throw new Error('Divida o PDF em arquivos de até 12 páginas.');
      const textos = [];
      for (let numero = 1; numero <= pdf.numPages; numero++) {
        progresso('Lendo página ' + numero + ' de ' + pdf.numPages + '…');
        const pagina = await pdf.getPage(numero);
        const conteudo = await pagina.getTextContent();
        const texto = conteudo.items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join('').trim();
        if (texto.length >= 12) textos.push(texto);
        else {
          const viewport = pagina.getViewport({ scale: 1 });
          const escala = Math.min(2, 1800 / Math.max(viewport.width, viewport.height));
          const render = pagina.getViewport({ scale: escala });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(render.width);
          canvas.height = Math.ceil(render.height);
          await pagina.render({ canvasContext: canvas.getContext('2d'), viewport: render }).promise;
          textos.push(await reconhecer(canvas));
        }
        pagina.cleanup();
      }
      return textos.join('\n');
    } finally {
      await tarefa.destroy();
    }
  } finally {
    await ocr?.terminate();
  }
}

const normalizar = v => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const regras = [
  ['eletrica', /\b(disjuntor|tomada|interruptor|eletroduto|lampada|fio eletrico|cabo eletrico)\b/],
  ['hidraulica', /\b(tubo|joelho|registro|torneira|sifao|ralo|valvula|caixa d.agua)\b/],
  ['pintura', /\b(tinta|selador|verniz|pincel|massa corrida)\b/],
  ['paisagismo', /\b(grama|muda|substrato|adubo|pedrisco decorativo)\b/],
  ['lajes', /\b(laje|lajes|vigota|trelica)\b/],
  ['ferragens', /\b(vergalhao|parafuso|porca|arame|chapa de aco)\b/],
  ['material-construcao', /\b(cimento|argamassa|tijolo|areia|brita|rejunte|bloco de concreto|telha)\b/],
];

export function sugerirProdutos(texto, categorias) {
  const vistos = new Set();
  const produtos = [];
  for (const linha of texto.split(/\r?\n/)) {
    const nome = linha.replace(/^\s*[-•–]\s*|^\s*\d+[.)]\s+/g, '').replace(/\s+/g, ' ').trim();
    const chave = normalizar(nome);
    if (nome.length < 3 || nome.length > 180 || !/\p{L}/u.test(nome) || vistos.has(chave) ||
        /^(?:catalogo|pagina|ficha tecnica|lista de produtos|codigo\s+produto)(?:$|\s|:)/.test(chave)) continue;
    vistos.add(chave);
    const correspondencias = regras.filter(([id, padrao]) => categorias.has(id) && padrao.test(chave));
    const categoria = correspondencias.length === 1 ? correspondencias[0][0] : '';
    const unidade = /\b(saco|sacos)\b/.test(chave) ? 'saco' :
      /\b(barra|barras)\b/.test(chave) ? 'barra' : /m²/.test(nome) ? 'm²' : '';
    produtos.push({ codigo: 'DOC-' + crypto.randomUUID(), nome, categoria, unidade });
  }
  return produtos;
}
