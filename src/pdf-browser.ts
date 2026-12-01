import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url&no-inline';
import { extractPdf } from './pdf-reader';

GlobalWorkerOptions.workerSrc = workerUrl;

// PDF.js requests named character maps for Chinese PDFs without an embedded Unicode map.
// Bundle the tables and font data with the application shell, including for first offline use.
const resources = import.meta.glob<string>([
  '../node_modules/pdfjs-dist/cmaps/*.bcmap',
  '../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
], { eager: true, query: '?url&inline', import: 'default' });

class LocalPdfResources {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const directory = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts';
    const url = resources['../node_modules/pdfjs-dist/' + directory + '/' + filename];
    if (!url) throw new Error('本机缺少此 PDF 的字形或编码表。');
    const response = await fetch(url);
    return new Uint8Array(await response.arrayBuffer());
  }
}

export function readLocalPdf(file: File, signal: AbortSignal, onPage: (page: number, total: number) => void) {
  return extractPdf(file, signal, { BinaryDataFactory: LocalPdfResources }, onPage);
}
