import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocumentInitParameters, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import type { ContractInput, ContractSegment } from './contract-model.ts';

type ResourceOptions = Pick<DocumentInitParameters, 'BinaryDataFactory' | 'cMapUrl' | 'standardFontDataUrl'>;
const encryptedMessage = '文件已加密。请选择未加密的文字 PDF，或粘贴相关条款。';

function unreadableReason(text: string): string | undefined {
  if (!text.trim()) return '未提取到文字，可能是扫描页或空白页。';
  if (text.length > 100) return;
  const label = text.normalize('NFKC').replace(/\s+/g, '').replace(/^[-–—]+|[-–—]+$/g, '');
  const counter = /^(?:\d+(?:\/\d+)?|page\d+(?:(?:of|\/)\d+)?|第?[\d零〇一二三四五六七八九十百千]+页(?:[,，]?共[\d零〇一二三四五六七八九十百千]+页)?)$/i;
  if (counter.test(label)) return '仅提取到页码，正文可能是扫描图像。';
}

export async function extractPdf(
  file: File,
  signal: AbortSignal,
  resources: ResourceOptions,
  onPage?: (page: number, total: number) => void,
): Promise<ContractInput> {
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const task = getDocument({
    ...resources, data: bytes, useWorkerFetch: false, useWasm: false,
    stopAtErrors: true, enableXfa: false, verbosity: 0,
  });
  let teardown: Promise<void> | undefined;
  const destroy = () => { teardown ??= task.destroy(); };
  signal.addEventListener('abort', destroy, { once: true });
  try {
    const pdf = await task.promise;
    if (await pdf.getPermissions()) throw new Error(encryptedMessage);
    const segments: ContractSegment[] = [];
    const failedPages: NonNullable<ContractInput['failedPages']> = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      onPage?.(pageNumber, pdf.numPages);
      signal.throwIfAborted();
      let page: PDFPageProxy | undefined;
      try {
        page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent({ disableNormalization: true });
        const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').replace(/\n+$/, '');
        const reason = unreadableReason(text);
        if (reason) failedPages.push({ page: pageNumber, reason });
        else segments.push({ id: 'page-' + pageNumber, page: pageNumber, text });
      } catch {
        signal.throwIfAborted();
        failedPages.push({ page: pageNumber, reason: '此页内容或字体无法解析。' });
      } finally {
        page?.cleanup();
      }
    }
    signal.throwIfAborted();
    return {
      source: 'pdf', scope: failedPages.length ? 'partial' : 'excerpt', segments,
      filename: file.name, originalFile: file, pageCount: pdf.numPages, failedPages,
    };
  } catch (cause) {
    signal.throwIfAborted();
    if (cause instanceof Error && cause.name === 'PasswordException') throw new Error(encryptedMessage);
    if (cause instanceof Error && cause.name === 'InvalidPDFException') {
      throw new Error('PDF 格式无法识别，文件可能已损坏。请重新选择文件或粘贴相关条款。');
    }
    throw cause;
  } finally {
    signal.removeEventListener('abort', destroy);
    destroy();
    await teardown;
  }
}
