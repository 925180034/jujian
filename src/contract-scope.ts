import type { ContractVersion } from './contract-model.ts';

export function segmentLabel(version: ContractVersion, index: number) {
  const page = version.segments[index]?.page;
  return page === undefined ? `第 ${index + 1} 段` : `第 ${page} 页`;
}

export function selectedRange(version: ContractVersion, segmentIds: string[], scope: ContractVersion['scope']) {
  const selected = new Set(segmentIds);
  const ranges: { first: number; last: number }[] = [];
  version.segments.forEach((segment, index) => {
    if (!selected.has(segment.id)) return;
    const position = segment.page ?? index + 1;
    const previous = ranges.at(-1);
    if (previous && position === previous.last + 1) previous.last = position;
    else if (previous?.last !== position) ranges.push({ first: position, last: position });
  });
  const label = scope === 'full' ? '已导入的全文' : scope === 'partial' ? 'PDF 的可读部分' : '本次所选节选';
  const positions = ranges.map(r => r.first === r.last ? r.first : r.first + '–' + r.last).join('、');
  return positions ? `${label} · 第 ${positions} ${version.source === 'pdf' ? '页' : '段'}` : label;
}

export function scopeLabel(version: ContractVersion) {
  if (version.source === 'paste') {
    return `${version.scope === 'full' ? '全文' : '仅核对本次节选'} · 已粘贴 ${version.segments.length} 段条款`;
  }
  const readable = new Set(version.segments.map(segment => segment.page)).size;
  const range = version.scope === 'full' ? '全文' : version.scope === 'excerpt' ? '仅核对 PDF 节选' : '仅核对已读部分';
  return `${range} · 共 ${version.pageCount} 页，已读取 ${readable} 页`;
}
