import type { ContractInput } from './contract-model.ts';

export function segmentLabel(version: ContractInput, index: number) {
  const segment = version.segments[index];
  if (version.source === 'docx' && segment) {
    const cell = /^word-t(\d+)-r(\d+)-c(\d+)-p(\d+)$/.exec(segment.id);
    if (cell) return `表 ${cell[1]} · 行 ${cell[2]} · 列 ${cell[3]} · 第 ${cell[4]} 段`;
    return '正文第 ' + segment.id.slice(6) + ' 段';
  }
  const transcription = segment?.transcription;
  const suffix = transcription ? ' · ' + (transcription === 'ocr' ? 'OCR 已校对' : '人工誊录已校对') : '';
  return segment?.page === undefined ? `第 ${index + 1} 段` : `第 ${segment.page} 页` + suffix;
}

export function selectedRange(version: ContractInput, segmentIds: string[], scope: ContractInput['scope']) {
  const selected = new Set(segmentIds);
  const ranges: { first: number; last: number }[] = [];
  version.segments.forEach((segment, index) => {
    if (!selected.has(segment.id)) return;
    const position = segment.page ?? index + 1;
    const previous = ranges.at(-1);
    if (previous && position === previous.last + 1) previous.last = position;
    else if (previous?.last !== position) ranges.push({ first: position, last: position });
  });
  const label = scope === 'full' ? '已导入的全文' : scope === 'partial' ? (version.source === 'docx' ? 'Word 的可读部分' : 'PDF 的可读部分') : '本次所选节选';
  const positions = ranges.map(r => r.first === r.last ? r.first : r.first + '–' + r.last).join('、');
  if (version.source === 'docx') {
    if (!positions) return label;
    if (selected.size <= 4) {
      const locations = version.segments.flatMap((segment, index) => selected.has(segment.id) ? [segmentLabel(version, index)] : []);
      return label + ' · ' + locations.join('、');
    }
    return label + ' · 按导入顺序第 ' + positions + ' 段（含表格段落）';
  }
  return positions ? `${label} · 第 ${positions} ${version.pageCount ? '页' : '段'}` : label;
}

export function scopeLabel(version: ContractInput) {
  if (version.source === 'paste') {
    return `${version.scope === 'full' ? '全文' : '仅核对本次节选'} · 已粘贴 ${version.segments.length} 段条款`;
  }
  if (version.source === 'docx') {
    const label = version.scope === 'full' ? '全文' : version.scope === 'partial' ? '仅核对可读部分' : '仅核对节选';
    return `${label} · Word · ${version.segments.length} 段（按正文与表格位置引用）`;
  }
  const readable = new Set(version.segments.map(segment => segment.page)).size;
  const range = version.scope === 'full' ? '全文' : version.scope === 'excerpt' ? '仅核对' + (version.source === 'image' ? '图片' : ' PDF ') + '节选' : '仅核对已读部分';
  const reviewed = version.segments.filter(s => s.transcription).map(s => s.page);
  return `${range} · 共 ${version.pageCount} 页，已读取 ${readable} 页` + (reviewed.length ? ' · 第 ' + reviewed.join('、') + ' 页为人工校对文字' : '');
}
