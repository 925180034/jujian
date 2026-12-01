import { DOMParser, type Element } from '@xmldom/xmldom';
import { unzipSync } from 'fflate';
import { docxMime, type ContractInput, type ContractSegment, type WordWarning } from './contract-model.ts';

const mainPart = 'word/document.xml';
const typesPart = '[Content_Types].xml';
const wordNamespaces = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'];
const maxXmlBytes = 4 * 1024 * 1024;

function parseXml(bytes: Uint8Array) {
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  const xml = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Word XML 类型无法读取。');
  return new DOMParser({ onError() { throw new Error('Word XML 损坏。'); } }).parseFromString(xml, 'application/xml');
}

export async function readWord(file: File, signal: AbortSignal): Promise<ContractInput> {
  if (file.size > 40 * 1024 * 1024) throw new Error('请选择 40 MiB 以内的 Word 文档。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const warnings = new Set<WordWarning>();
  const names = new Set<string>();
  const parts = unzipSync(bytes, { filter(entry) {
    if (names.has(entry.name) || names.size > 4096) throw new Error('Word 文件结构无法读取。');
    names.add(entry.name);
    if (/^word\/(header|footer|comments|footnotes|endnotes)[^/]*\.xml$/i.test(entry.name)) warnings.add('ancillary');
    if (/^word\/(media|embeddings)\//.test(entry.name)) warnings.add('embedded');
    if (![mainPart, typesPart].includes(entry.name)) return false;
    if (entry.originalSize > maxXmlBytes || entry.size > maxXmlBytes) throw new Error('Word 正文过长，请分开导入或粘贴条款。');
    return true;
  } });
  if (!parts[mainPart] || !parts[typesPart]) throw new Error('请选择有效的 .docx 文档。旧版 .doc 请先另存为 .docx。');
  const types = parseXml(parts[typesPart]);
  if (!Array.from(types.getElementsByTagNameNS('*', 'Override')).some(t =>
    t.getAttribute('PartName') === '/' + mainPart && t.getAttribute('ContentType') === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')) {
    throw new Error('请选择标准 .docx 文档。');
  }
  const root = parseXml(parts[mainPart]).documentElement;
  if (!root?.namespaceURI || !wordNamespaces.includes(root.namespaceURI) || root.localName !== 'document') throw new Error('Word 正文无法读取。');
  const ns = root.namespaceURI;
  const body = Array.from(root.children).find(el => el.localName === 'body' && el.namespaceURI === ns);
  if (!body) throw new Error('Word 缺少正文。');
  const segments: ContractSegment[] = [];
  let tableNumber = 0, bodyParagraph = 0;
  const revision = new Set(['ins', 'del', 'moveFrom', 'moveTo']);
  function paragraphText(node: Element): string {
    const tag = node.localName ?? '';
    if (node.namespaceURI !== ns) { warnings.add('layout'); return ''; }
    if (revision.has(tag)) warnings.add('revisions');
    if (['del', 'delText', 'moveFrom', 'instrText'].includes(tag)) return '';
    if (['drawing', 'pict', 'object', 'txbxContent'].includes(tag)) { warnings.add('embedded'); return ''; }
    if (['fldSimple', 'fldChar', 'sym', 'numPr', 'footnoteReference', 'endnoteReference'].includes(tag)) warnings.add('layout');
    if (tag === 't') return node.textContent ?? '';
    if (tag === 'tab') return '\t';
    if (tag === 'br' || tag === 'cr') return '\n';
    if (tag === 'noBreakHyphen') return '\u2011';
    if (tag === 'softHyphen') return '\u00ad';
    return Array.from(node.children).map(paragraphText).join('');
  }
  function blocks(parent: Element, cell?: { prefix: string; paragraphs: number }) {
    for (const node of Array.from(parent.children)) {
      const tag = node.localName ?? '';
      if (node.namespaceURI !== ns) { warnings.add('layout'); continue; }
      if (tag === 'p') {
        const id = cell ? cell.prefix + '-p' + ++cell.paragraphs : 'word-p' + ++bodyParagraph;
        const text = paragraphText(node);
        if (text.trim()) segments.push({ id, text });
      } else if (tag === 'tbl') {
        const table = ++tableNumber;
        let rowIndex = 0;
        for (const row of Array.from(node.children)) {
          if (row.namespaceURI !== ns || row.localName !== 'tr') {
            if (!['tblGrid', 'tblPr'].includes(row.localName ?? '')) warnings.add('layout');
            continue;
          }
          rowIndex++;
          const props = Array.from(row.children).find(el => el.localName === 'trPr');
          if (props?.getElementsByTagNameNS(ns, 'del').length) { warnings.add('revisions'); continue; }
          let cellIndex = 0;
          for (const entry of Array.from(row.children)) {
            if (entry.namespaceURI !== ns || entry.localName !== 'tc') {
              if (!['trPr', 'tblPrEx'].includes(entry.localName ?? '')) warnings.add('layout');
              continue;
            }
            cellIndex++;
            if (entry.getElementsByTagNameNS(ns, 'cellDel').length) { warnings.add('revisions'); continue; }
            blocks(entry, { prefix: `word-t${table}-r${rowIndex}-c${cellIndex}`, paragraphs: 0 });
          }
        }
      } else if (['sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(tag)) {
        if (revision.has(tag)) warnings.add('revisions');
        blocks(node, cell);
      } else if (revision.has(tag)) warnings.add('revisions');
      else if (!['sectPr', 'tcPr', 'sdtPr', 'sdtEndPr', 'bookmarkStart', 'bookmarkEnd'].includes(tag)) warnings.add('layout');
    }
  }
  for (const tag of ['gridSpan', 'vMerge', 'hMerge', 'numPr', 'fldChar', 'altChunk', 'pStyle']) {
    if (body.getElementsByTagNameNS(ns, tag).length) warnings.add('layout');
  }
  for (const tag of revision) if (body.getElementsByTagNameNS(ns, tag).length) warnings.add('revisions');
  blocks(body);
  if (segments.length > 20000) throw new Error('Word 段落过多，请分开导入。');
  // File pickers may report the legacy Word MIME. The checked package determines the download type.
  const originalFile = file.type === docxMime ? file : file.slice(0, file.size, docxMime);
  return { source: 'docx', scope: warnings.size ? 'partial' : 'excerpt', segments, originalFile,
    filename: file.name, wordWarnings: [...warnings] };
}
