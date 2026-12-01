import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url&no-inline';
import { extractPdf } from './pdf-reader';

GlobalWorkerOptions.workerSrc = workerUrl;

// PDF.js requests named character maps for Chinese PDFs without an embedded Unicode map.
// The optional PDF resource pack includes the tables and font data for offline reading.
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

export async function renderScanPage(file: Blob, pageNumber: number, signal: AbortSignal): Promise<Blob> {
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  const task = getDocument({ data, BinaryDataFactory: LocalPdfResources, useWorkerFetch: false, useWasm: false, enableXfa: false, verbosity: 0 });
  let teardown: Promise<void> | undefined;
  const destroy = () => { teardown ??= task.destroy(); };
  signal.addEventListener('abort', destroy, { once: true });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 2400 / Math.max(base.width, base.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    try {
      await page.render({ canvas, viewport }).promise;
      signal.throwIfAborted();
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(new Error('无法读取扫描图像。')), 'image/png'));
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  } finally {
    signal.removeEventListener('abort', destroy);
    destroy();
    await teardown;
  }
}
