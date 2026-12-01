import { wordWarningLabels, type ContractInput } from './contract-model.ts';

export function pasteContract(text: string, scope: 'excerpt' | 'full' = 'excerpt'): ContractInput {
  const paragraphs = text.split(/\r\n|[\r\n\u2029]/).filter(line => line.trim().length > 0);
  return {
    source: 'paste',
    scope,
    segments: paragraphs.map((paragraph, index) => ({ id: 'paragraph-' + (index + 1), text: paragraph })),
  };
}

export function validateContract(input: Omit<ContractInput, 'originalFile'> & { originalFile?: unknown }) {
  const { source, scope, segments, pageCount, failedPages = [] } = input;
  if (!segments.length || segments.some(s => !s.id || !s.text.trim()) ||
      new Set(segments.map(s => s.id)).size !== segments.length) {
    throw new Error('请提供带有唯一段落位置的可读合同文字。');
  }
  if (segments.some(s => s.transcription ? !['ocr', 'manual'].includes(s.transcription) ||
      !['pdf', 'image'].includes(source) || s.reviewed !== true : s.reviewed !== undefined || source === 'image')) {
    throw new Error('请先逐页对照原件，确认校对文字。');
  }
  if (source === 'docx') {
    const warnings = input.wordWarnings ?? [];
    if (!input.originalFile || segments.some(s => s.page !== undefined || !/^word-(?:p[1-9]\d*|t[1-9]\d*-r[1-9]\d*-c[1-9]\d*-p[1-9]\d*)$/.test(s.id)) ||
        pageCount !== undefined || failedPages.length || !warnings.every(w => Object.hasOwn(wordWarningLabels, w)) ||
        !['full', 'partial', 'excerpt'].includes(scope) || (scope === 'partial') !== !!warnings.length) {
      throw new Error('请确认 Word 正文、表格段落和未读内容。');
    }
    return;
  }
  if (input.wordWarnings !== undefined) throw new Error('合同来源与读取说明不符。');
  if (source === 'paste') {
    if ((scope !== 'full' && scope !== 'excerpt') || segments.some(s => s.page !== undefined) ||
        pageCount !== undefined || failedPages.length || input.originalFile) {
      throw new Error('请确认粘贴合同的段落和核对范围。');
    }
    return;
  }
  const singleImage = source === 'image' && pageCount === 1 && segments.length === 1;
  if ((source !== 'pdf' && !singleImage) || !pageCount || !Number.isSafeInteger(pageCount) || pageCount < 1 ||
      !input.originalFile || !['full', 'excerpt', 'partial'].includes(scope)) {
    throw new Error('请重新选择原件并确认可读取的页码。');
  }
  const pageInRange = (page: number | undefined) => page !== undefined && Number.isInteger(page) && page >= 1 && page <= pageCount;
  const read = new Set(segments.map(s => s.page));
  const failed = new Set(failedPages.map(f => f.page));
  if (segments.some(s => !pageInRange(s.page)) || failedPages.some(f => !pageInRange(f.page) || !f.reason.trim() || read.has(f.page)) ||
      failed.size !== failedPages.length || read.size + failed.size !== pageCount || (scope === 'partial') !== (failed.size > 0)) {
    throw new Error('可读页与未读取页必须覆盖所选原件，并与核对范围一致。');
  }
}
