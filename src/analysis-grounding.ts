import type { AnalysisMaterial, AnalysisResult, AnalysisSources, Candidate } from './analysis-model.ts';
import { attentionLevels, comparisons, contractCategories } from './contract-model.ts';
import type { ContractVersion, Quote } from './contract-model.ts';
import type { Finding } from './model.ts';

const mask = '[已遮盖]';
const genericSpeakers = new Set(['房东', '原房东', '二房东', '中介', '房产中介', '业主', '出租人', '承租人', '出租方', '承租方', '甲方', '乙方', '代理人', '经纪人', '租客']);
const labelledName = /(?:真实姓名|测试姓名|姓名|出租人|承租人|出租方|承租方|代理人|联系人|甲方|乙方|房东|业主|中介)(?:\s*[（(](?:姓名|签字)[）)])?\s*[：:]\s*([\p{Script=Han}a-zA-Z·]{2,24})/gu;
const exampleName = /(?:测试姓名|真实姓名)\s*([\p{Script=Han}·]{2,12})/gu;
const identifyingPatterns = [
  /(?<!\d)\d{17}[\dXx](?!\d)/g,
  /(?<!\d)1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g,
  /(?<!\d)0\d{2,3}[ -]?\d{7,8}(?!\d)/g,
  /(?<!\d)(?:\d[ -]?){15,18}\d(?!\d)/g,
  /[\w.%+-]+@[a-z\d.-]+\.[a-z]{2,}/gi,
  /(?:微信号?|支付宝(?:账号)?|电子邮箱|电子邮件|证件号(?:码)?|银行卡号|收款账号)\s*[：:]\s*[^\s,，。；;、\n]+/g,
  /(?:住址|(?:房屋|联系|通讯|租赁|详细|家庭)?地址|房屋(?:坐落(?:于|在)?|位于)|坐落于)\s*[：:]?\s*[^,，。；;\n]+/g,
  /[\p{Script=Han}\da-zA-Z]{1,48}(?:街道|大街|路|街|巷|弄|胡同|小区|公寓|花园|里|苑|村)\s*\d+\s*(?:号楼|号院|号|栋|幢|弄)(?:[\d\sA-Za-z-]*(?:单元|号楼|号|楼|栋|幢|室|房|层))*(?:\s*\d+)?/gu,
];

// The start/end arrays use the same UTF-16 offsets as ContractItem's local Quote.
// A placeholder has mappable boundaries only at its two ends.
interface GroundingSegment {
  id: string;
  original: string;
  normalized: string;
  starts: number[];
  ends: number[];
}

export interface PreparedAnalysis {
  material: AnalysisMaterial;
  sources: AnalysisSources;
  grounding: GroundingSegment[];
}

interface Span { start: number; end: number }

function maskingTerms(texts: string[], speakers: string[], extra: string[]) {
  const terms = new Set(extra.map(term => term.trim()).filter(Boolean));
  for (const speaker of speakers) {
    for (const part of [speaker, ...speaker.split(/[\s，,、／/（）()：:·-]+/)]) {
      const value = part.trim();
      if (!value || genericSpeakers.has(value)) continue;
      terms.add(value);
      for (const role of genericSpeakers) {
        if (value.startsWith(role) && value.length > role.length + 1) terms.add(value.slice(role.length));
        if (value.endsWith(role) && value.length > role.length + 1) terms.add(value.slice(0, -role.length));
      }
    }
  }
  for (const text of texts) {
    for (const pattern of [labelledName, exampleName]) {
      for (const match of text.matchAll(pattern)) terms.add(match[1]);
    }
  }
  return terms;
}

function redact(source: string, terms: Set<string>) {
  const spans: Span[] = [];
  // Full-width digits and Latin letters have one UTF-16 code unit on either side.
  const comparable = source.replace(/[０-９Ａ-Ｚａ-ｚ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0));
  for (const pattern of identifyingPatterns) {
    for (const match of comparable.matchAll(pattern)) spans.push({ start: match.index, end: match.index + match[0].length });
  }
  for (const term of terms) {
    let start = source.indexOf(term);
    while (start !== -1) {
      spans.push({ start, end: start + term.length });
      start = source.indexOf(term, start + 1);
    }
  }
  // Merge overlapping manual and automatic masks before creating any offset map.
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const masks: Span[] = [];
  for (const span of spans) {
    const previous = masks.at(-1);
    if (previous && previous.end >= span.start) previous.end = Math.max(previous.end, span.end);
    else masks.push(span);
  }
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  function addPlain(until: number) {
    parts.push(source.slice(offset, until));
    for (let i = offset; i < until; i++) {
      if (/\s/.test(source[i])) continue;
      starts.push(i);
      ends.push(i + 1);
    }
  }
  for (const span of masks) {
    addPlain(span.start);
    parts.push(mask);
    for (let i = 0; i < mask.length; i++) {
      starts.push(i === 0 ? span.start : -1);
      ends.push(i === mask.length - 1 ? span.end : -1);
    }
    offset = span.end;
  }
  addPlain(source.length);
  const text = parts.join('');
  return { text, normalized: text.replace(/\s/g, ''), starts, ends };
}

export function prepareAnalysis(
  version: ContractVersion, promises: Finding[], extraMasks: string[], selectedSegmentIds?: string[], houseName?: string,
): PreparedAnalysis {
  const selected = new Set(selectedSegmentIds ?? version.segments.map(s => s.id));
  const segments = version.segments.filter(s => selected.has(s.id));
  if (!segments.length || segments.length !== selected.size) throw new Error('请选择此版本中可读取的合同段落。');
  if (new Set(promises.map(p => p.id)).size !== promises.length ||
      promises.some(p => p.kind !== '对方承诺' || p.houseId !== version.houseId || !p.body.trim())) {
    throw new Error('请重新选择这套房屋中有文字的现场承诺。');
  }
  const terms = maskingTerms(
    [...version.segments.map(s => s.text), ...promises.map(p => p.body)], promises.map(p => p.speaker),
    [...extraMasks, houseName ?? '', version.filename ?? '', version.id, version.houseId,
      ...segments.map(s => s.id), ...promises.flatMap(p => [p.id, p.visitId, p.checkId])],
  );
  const scope = version.scope === 'full' && segments.length < version.segments.length ? 'excerpt' : version.scope;
  const material: AnalysisMaterial = {
    scope, segments: [], promises: promises.map((p, i) => ({ id: 'p' + (i + 1), text: redact(p.body, terms).text })),
  };
  const grounding = segments.map((segment, i) => {
    const { text, ...mapping } = redact(segment.text, terms);
    material.segments.push({ id: 's' + (i + 1), text });
    return { id: segment.id, original: segment.text, ...mapping };
  });
  return {
    material, grounding, sources: {
      houseId: version.houseId, versionId: version.id, scope, segmentIds: segments.map(s => s.id),
      promises: promises.map(p => ({ id: p.id, revision: p.revision })),
    },
  };
}

export function groundedQuote(prepared: PreparedAnalysis, segmentId: unknown, quote: unknown): Quote | undefined {
  if (typeof quote !== 'string' || quote.length > 8000 || typeof segmentId !== 'string') return;
  const normalized = quote.replace(/\s/g, '');
  const meaningful = normalized.replaceAll(mask, '').match(/[\p{L}\p{N}]/gu);
  if (!meaningful || meaningful.length < 4) return;
  const index = prepared.material.segments.findIndex(s => s.id === segmentId);
  const target = prepared.grounding[index];
  if (!target) return;
  const position = target.normalized.indexOf(normalized);
  if (position < 0 || target.normalized.indexOf(normalized, position + 1) >= 0 ||
      prepared.grounding.some((s, i) => i !== index && s.normalized.includes(normalized))) return;
  const start = target.starts[position];
  const end = target.ends[position + normalized.length - 1];
  if (start < 0 || end < 0) return;
  return { versionId: prepared.sources.versionId, segmentId: target.id, start, end, text: target.original.slice(start, end) };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function member<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

// Only locally sourced legal information can be presented as legal guidance.
const legalClaim = /《[^》]{1,80}(?:法|条例|规定|解释|办法)[^》]{0,24}》|民法典|法律|法规|法定|依法|违法|合法|效力|无效|无权主张|法院|霸王条款|不受保护|https?:\/\/|www\./i;
const wholeContractClaim = /(?:整份|整个|全份|所有|全部)(?:租赁)?合同|合同(?:的)?(?:全文|全部|所有条款)|全文(?:均|都|没|未|无)/;
const candidateFields = new Set(['promiseId', 'category', 'comparison', 'attention', 'segmentId', 'quote', 'question', 'reason']);

function hasUnsupportedCitation(prose: string, quote: unknown, promise?: string) {
  // Only the local reader supplies locations. Direct snippets in prose must also have a source.
  if (/第\s*[\d０-９一二三四五六七八九十百千万〇零]+\s*[页段条款]|(?:原文|原句|原话|写道)\s*[:：]/.test(prose)) return true;
  const evidence = [typeof quote === 'string' ? quote : '', promise ?? ''].map(s => s.replace(/\s/g, ''));
  const rest = prose.replace(/[“「『‘"]([^“”「」『』‘’"]+)[”」』’"]/g, (match, body: string) =>
    evidence.some(s => s.includes(body.replace(/\s/g, ''))) ? '' : match);
  return /[“”「」『』‘’"]/.test(rest);
}

function checkCandidate(prepared: PreparedAnalysis, input: unknown): Candidate | undefined {
  if (!record(input) || Object.keys(input).some(key => !candidateFields.has(key)) ||
      !member(attentionLevels, input.attention) || typeof input.question !== 'string' || typeof input.reason !== 'string') return;
  const question = input.question.trim();
  const reason = input.reason.trim();
  if (!question || !reason || question.length > 600 || reason.length > 1200 ||
      legalClaim.test(question) || legalClaim.test(reason)) return;
  if (prepared.material.scope !== 'full' && (wholeContractClaim.test(question) || wholeContractClaim.test(reason))) return;
  const index = prepared.material.promises.findIndex(p => p.id === input.promiseId);
  const promiseText = prepared.material.promises[index]?.text;
  if (hasUnsupportedCitation(question, input.quote, promiseText) || hasUnsupportedCitation(reason, input.quote, promiseText)) return;
  const attention = input.attention;
  if (input.promiseId !== undefined) {
    if (input.category !== undefined || !member(comparisons, input.comparison)) return;
    const promise = prepared.sources.promises[index];
    if (!promise) return;
    const comparison = input.comparison;
    const promiseDraft = { attention, question, promiseId: promise.id, promiseRevision: promise.revision, comparison };
    const key = 'promise:' + promise.id;
    if (comparison === '当前材料未找到') {
      if (input.quote !== undefined || input.segmentId !== undefined) return;
      return { key, draft: promiseDraft, reason: '在本次选送的合同文字中未定位到对应原句。' };
    }
    const quote = groundedQuote(prepared, input.segmentId, input.quote);
    if (quote) return { key, reason, draft: { ...promiseDraft, quote } };
    return;
  }
  if (!member(contractCategories, input.category) || input.comparison !== undefined) return;
  const quote = groundedQuote(prepared, input.segmentId, input.quote);
  if (quote) {
    const key = ['issue', input.category, quote.segmentId, quote.start, quote.end].join(':');
    return { key, reason, draft: { category: input.category, attention, question, quote } };
  }
}

export function validateAnalysis(prepared: PreparedAnalysis, requestId: string, response: unknown): AnalysisResult {
  if (!record(response) || !requestId || response.requestId !== requestId ||
      !Array.isArray(response.candidates) || response.candidates.length > 128) {
    throw new Error('分析服务返回的数据与本次请求不符，请继续手动核对或重试。');
  }
  const byKey = new Map<string, Candidate>();
  const ambiguous = new Set<string>();
  for (const raw of response.candidates) {
    const item = checkCandidate(prepared, raw);
    if (!item) continue;
    if (byKey.has(item.key)) ambiguous.add(item.key);
    else byKey.set(item.key, item);
  }
  for (const key of ambiguous) byKey.delete(key);
  const candidates = [...byKey.values()];
  return { candidates, rejected: response.candidates.length - candidates.length };
}
