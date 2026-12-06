import { copyFile, mkdir } from 'node:fs/promises';

const destino = new URL('./cotacoes-preview-assets/leitores/', import.meta.url);
await mkdir(destino, { recursive: true });
const arquivos = [
  ['pdfjs-dist/build/pdf.min.mjs', 'pdf.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.mjs'],
  ['pdfjs-dist/LICENSE', 'pdf-license.txt'],
  ['tesseract.js/dist/tesseract.esm.min.js', 'tesseract.mjs'],
  ['tesseract.js/dist/worker.min.js', 'ocr-worker.js'],
  ['tesseract.js/LICENSE.md', 'tesseract-license.txt'],
  ['tesseract.js-core/LICENSE', 'tesseract-core-license.txt'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz', 'por.traineddata.gz'],
];
await Promise.all(arquivos.map(([origem, nome]) =>
  copyFile(new URL('./node_modules/' + origem, import.meta.url), new URL(nome, destino))));
