import type { ContractVersion, Quote } from '../contract-model.ts';
import type { GuideProfile } from '../playbook.ts';
import { catalogRows } from './risk-catalog.ts';
import { catalogVersion, sources, type RuleSource } from './risk-catalog-sources.ts';
export { catalogVersion };

export const stageTitles = { FIND: '找房', VIEW: '看房', SIGN: '签约', MOVE: '入住', LIVE: '居住', EXIT: '退租' } as const;
export type RiskStage = keyof typeof stageTitles;
export const riskStages = Object.keys(stageTitles) as RiskStage[];
export const riskStatuses = ['未检查', '待核实', '已核实无明显问题', '存在问题', '已处理', '不适用'] as const;
export type RiskStatus = typeof riskStatuses[number];
type Level = '红线' | '重点' | '体验' | '提醒';

export interface RiskRule {
  id: string;
  stage: RiskStage;
  level: Level;
  title: string;
  applicable: string;
  action: string;
  trigger: string;
  material: string;
  sources: RuleSource[];
}
export const riskCatalog: RiskRule[] = catalogRows.map(([id, level, title, applicable, action, trigger, material, refs]) => ({
  id, stage: id.split('-')[0] as RiskStage, level, title, applicable, action, trigger, material,
  sources: refs.map(([sourceId, locator]) => ({ ...sources[sourceId], id: sourceId, locator })),
}));
const byId = new Map(riskCatalog.map(rule => [rule.id, rule]));
export function visibleSources(rule: RiskRule, area: string, date: string) {
  return rule.sources.filter(source => (!source.city || area.includes(source.city))
    && (!source.validFrom || date >= source.validFrom) && (!source.validUntil || date <= source.validUntil));
}

// Only explicitly indicated conditions affect recommendations. The full catalog remains searchable.
const tagPriorities = {
  整租: ['SIGN-03','MOVE-01'],
  合租: ['VIEW-28','VIEW-29','VIEW-06','SIGN-03','SIGN-13'],
  转租: ['FIND-07','SIGN-02','SIGN-10','EXIT-01'],
  长租公寓: ['FIND-09','FIND-11','SIGN-16','EXIT-08'],
  城中村: ['VIEW-02','VIEW-03','VIEW-30','VIEW-12'],
  首次租房: ['FIND-06','FIND-05','SIGN-02','SIGN-06','MOVE-06'],
  异地找房: ['FIND-04','FIND-05','FIND-06'],
  独居: ['VIEW-05','VIEW-06','VIEW-07','SIGN-12'],
  居家办公: ['VIEW-23','VIEW-13','VIEW-11'],
  宠物家庭: ['SIGN-13','VIEW-05','EXIT-04'],
  学生或实习: ['FIND-03','VIEW-32','SIGN-04','SIGN-09','SIGN-10'],
  短租: ['FIND-10','SIGN-04','SIGN-09','SIGN-10'],
  新装修或异味: ['VIEW-08','VIEW-12'],
  使用燃气: ['VIEW-04','MOVE-04'],
  需要做饭: ['VIEW-22','SIGN-13'],
  配备空调: ['VIEW-19','VIEW-21'],
  配有家电: ['VIEW-20','VIEW-21','MOVE-03'],
  中介或托管: ['FIND-08','FIND-09','FIND-11','FIND-07'],
  涉及预付款: ['FIND-05','SIGN-01','SIGN-02'],
  有整改承诺: ['SIGN-15','MOVE-07','LIVE-02'],
  计划布置: ['VIEW-24','SIGN-14','LIVE-06','LIVE-07','LIVE-08'],
  办理居住登记: ['MOVE-09'],
  使用自动支付: ['LIVE-01','EXIT-08'],
  已有争议: ['EXIT-09','EXIT-03','EXIT-07'],
} satisfies Record<string, string[]>;
export type RiskTag = keyof typeof tagPriorities;
export const riskTags = Object.keys(tagPriorities) as RiskTag[];

export interface RiskProof {kind: 'finding' | 'handover'; id: string; label: string; revision?: number}
export interface RiskEvent {
  id: string;
  ruleId: string;
  stage: RiskStage;
  status: RiskStatus;
  fact: string;
  material: string;
  quote?: Quote;
  proof?: RiskProof;
  nextStage?: RiskStage;
  at: number;
  catalogVersion: string;
}
export interface RiskBook { tags: RiskTag[]; events: RiskEvent[] }
export function bookForHouse(house: {riskBook?: RiskBook; guideProfile?: GuideProfile}): RiskBook {
  return house.riskBook ?? {tags: house.guideProfile?.housingType ? [house.guideProfile.housingType] : [], events: []};
}

export function ruleStatus(book: RiskBook, id: string): RiskStatus {
  return book.events.filter(event => event.ruleId === id).at(-1)?.status ?? '未检查';
}
export function unresolved(status: RiskStatus) {
  return status === '待核实' || status === '存在问题' || status === '未检查';
}
export function rankedRules(book: RiskBook, stage: RiskStage): RiskRule[] {
  const priorities = new Map<string, number>();
  for (const tag of book.tags) {
    tagPriorities[tag].forEach((id, index) => priorities.set(id, Math.min(priorities.get(id) ?? Infinity, index)));
  }
  const last = new Map(book.events.map(event => [event.ruleId, event]));
  const levelPriority: Record<Level,number> = {红线:0,重点:1,体验:2,提醒:3};
  function rank(rule: RiskRule) {
    const status = last.get(rule.id)?.status;
    if (status === '待核实' || status === '存在问题') return -1;
    if (status && !unresolved(status)) return 100;
    return priorities.get(rule.id) ?? 10 + levelPriority[rule.level];
  }
  return riskCatalog.filter(rule => rule.stage === stage && (
    rule.applicable === '全部' || priorities.has(rule.id) || last.has(rule.id)
  )).sort((a,b) => rank(a) - rank(b));
}
export function followUpRules(book: RiskBook, stage?: RiskStage) {
  const last = new Map(book.events.map(event => [event.ruleId, event]));
  return [...last.values()].filter(event => {
    if (event.nextStage) return !stage || riskStages.indexOf(event.nextStage) <= riskStages.indexOf(stage);
    return unresolved(event.status) && (!stage || riskStages.indexOf(event.stage) <= riskStages.indexOf(stage));
  }).map(event => byId.get(event.ruleId)!);
}

export function stageTasks(book: RiskBook, stage: RiskStage) {
  const carried = followUpRules(book,stage).filter(rule=>rule.stage !== stage);
  return [...carried, ...rankedRules(book,stage)];
}

const paymentPrompts: Record<string, string> = {
  'FIND-04':'能先确认准确房号、实际可看时间，并安排实地核对吗？',
  'FIND-05':'这笔钱具体叫什么、为什么要在看房前交？我想先看房并核对资料。',
  'FIND-06':'方便现场核对签约人的身份、房屋权属或合法出租证明吗？',
  'FIND-07':'如果是转租或托管，能核对原合同、原出租人的转租授权和剩余期限吗？',
  'SIGN-02':'收款账户户名和签约方是否一致？如由他人代收，能核对书面授权吗？',
  'SIGN-01':'这笔预付款的用途是什么，哪些情况可以退、何时退？能先把条件写清吗？',
  'FIND-09':'能提供机构全称及登记信息，让我核对签约主体吗？',
  'FIND-11':'是否涉及贷款、分期或长周期预付？账户及每期付款计划可以先核对吗？',
};
export function paymentChecks(book: RiskBook) {
  const ids = ['FIND-04','FIND-05','FIND-06','FIND-07','SIGN-02','SIGN-01'];
  if (book.tags.some(tag => tag === '长租公寓' || tag === '中介或托管')) ids.push('FIND-09','FIND-11');
  return ids.map(id => byId.get(id)!);
}
export function paymentQuestions(book: RiskBook) {
  return paymentChecks(book).filter(rule => unresolved(ruleStatus(book, rule.id))).map(rule => paymentPrompts[rule.id]);
}
export function paymentPrompt(id: string) { return paymentPrompts[id]; }

function fields(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key));
}
function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max;
}
function isId(value: unknown): value is string {
  return isText(value,512) && !!value.trim() && !/[\u0000-\u001f]/.test(value);
}
function validQuote(value: unknown): value is Quote {
  return fields(value,['versionId','segmentId','text','start','end']) && isId(value.versionId) && isId(value.segmentId) &&
    typeof value.text === 'string' && !!value.text.trim() && Number.isSafeInteger(value.start) && Number(value.start) >= 0 &&
    Number.isSafeInteger(value.end) && Number(value.end) - Number(value.start) === value.text.length;
}
function validEvent(value: unknown): value is RiskEvent {
  return fields(value,['id','ruleId','stage','status','fact','material','quote','nextStage','at','catalogVersion','proof']) &&
    isId(value.id) && typeof value.ruleId === 'string' && byId.has(value.ruleId) &&
    riskStages.includes(value.stage as RiskStage) && riskStatuses.includes(value.status as RiskStatus) &&
    isText(value.fact,1500) && !!value.fact.trim() && isText(value.material,1000) &&
    (value.quote === undefined || validQuote(value.quote)) &&
    (value.proof === undefined || (fields(value.proof,['kind','id','label','revision']) && (value.proof.kind === 'finding' || value.proof.kind === 'handover') &&
      (value.proof.revision === undefined || (value.proof.kind === 'finding' && Number.isSafeInteger(value.proof.revision) && Number(value.proof.revision) > 0)) &&
      isId(value.proof.id) && isText(value.proof.label,4000) && !!value.proof.label.trim())) &&
    (value.nextStage === undefined || (riskStages.includes(value.nextStage as RiskStage) && value.status !== '不适用')) &&
    Number.isSafeInteger(value.at) && Number(value.at) >= 0 && Number(value.at) <= 8640000000000000 && value.catalogVersion === catalogVersion;
}
export function validRiskBook(value: unknown): value is RiskBook {
  if (!fields(value,['tags','events']) || !Array.isArray(value.tags) || !Array.isArray(value.events) ||
    value.tags.length > riskTags.length || value.events.length > 20000 ||
    !value.tags.every(tag => riskTags.includes(tag)) || new Set(value.tags).size !== value.tags.length ||
    !value.events.every(validEvent)) return false;
  return new Set(value.events.map(event => event.id)).size === value.events.length;
}
export function appendRiskEvent(book: RiskBook, event: RiskEvent): RiskBook {
  if (!validEvent(event)) throw new Error('请填写当时核对到的事实或待问的问题，并检查所选原句。');
  const existing = book.events.find(row => row.id === event.id);
  if (existing) {
    const sameQuote = existing.quote === event.quote || (existing.quote && event.quote &&
      existing.quote.versionId === event.quote.versionId && existing.quote.segmentId === event.quote.segmentId &&
      existing.quote.start === event.quote.start && existing.quote.end === event.quote.end && existing.quote.text === event.quote.text);
    const sameProof = existing.proof === event.proof || (existing.proof && event.proof &&
      existing.proof.kind === event.proof.kind && existing.proof.id === event.proof.id && existing.proof.revision === event.proof.revision && existing.proof.label === event.proof.label);
    if (sameProof && sameQuote && (['ruleId','stage','status','fact','material','at','catalogVersion','nextStage'] as const).every(key=>existing[key]===event[key])) return book;
    throw new Error('该次核验已保留，请另记一次进展。');
  }
  if (book.events.length >= 20000) throw new Error('本套房已达到核验记录容量上限。');
  return {...book,events:[...book.events,event]};
}
export function riskBookReferencesValid(book: RiskBook, versions: readonly Pick<ContractVersion,'id'|'segments'>[]): boolean {
  const byVersion = new Map(versions.map(version => [version.id,version]));
  return book.events.every(({quote}) => {
    if (!quote) return true;
    const segment = byVersion.get(quote.versionId)?.segments.find(row=>row.id===quote.segmentId);
    return !!segment && quote.end <= segment.text.length && segment.text.slice(quote.start,quote.end) === quote.text;
  });
}
export function validRiskProofs(book: RiskBook, refs: {findings:readonly {id:string;revision?:number}[]; tenancyEvidence:readonly {id:string}[]}) {
  const findings = new Map(refs.findings.map(row=>[row.id,row.revision]));
  const handovers = new Set(refs.tenancyEvidence.map(row=>row.id));
  return book.events.every(({proof})=>!proof || (proof.kind === 'finding'
    ? findings.has(proof.id) && (proof.revision === undefined || proof.revision <= (findings.get(proof.id) ?? 0))
    : handovers.has(proof.id)));
}
export function riskBookReport(book?: RiskBook, versions: readonly Pick<ContractVersion,'id'|'number'|'segments'>[] = [],
  options: {formatProof?: (proof: RiskProof) => string; includeQuoteText?: boolean} = {}): string {
  if (!book) return '';
  const lines = book.tags.length ? ['房型与需求 · '+book.tags.join('、')] : [];
  for (const event of book.events) {
    const rule = byId.get(event.ruleId)!;
    lines.push(new Date(event.at).toISOString()+' · '+stageTitles[event.stage]+' · '+rule.title+'（'+rule.id+'） · '+event.status,
      event.fact);
    if (event.material) lines.push('材料 · '+event.material);
    if (event.proof) lines.push(options.formatProof ? options.formatProof(event.proof) :
      (event.proof.kind === 'finding' ? '现场记录' : '交接记录')+' · '+event.proof.label);
    if (event.quote) {
      const q = event.quote;
      const version = versions.find(v => v.id === q.versionId);
      const index = version?.segments.findIndex(s=>s.id===q.segmentId) ?? -1;
      const page = version?.segments[index]?.page;
      lines.push('合同 '+(version ? 'V'+version.number : q.versionId)+' · '+
        (page ? '第 '+page+' 页' : (index>=0 ? '第 '+(index+1)+' 段' : q.segmentId))+
        ' · 字符 '+(q.start+1)+'–'+q.end+(options.includeQuoteText === false ? ' · 来源未附' : '「'+q.text+'」'));
    }
    if (event.nextStage) lines.push('跟进阶段 · '+stageTitles[event.nextStage]);
  }
  return lines.join('\n');
}

export function riskBookSummary(book?: RiskBook) {
  const last = new Map(book?.events.map(event=>[event.ruleId,event]));
  const openRules = [...last.values()].filter(event=>event.status==='待核实' || event.status==='存在问题')
    .map(event=>byId.get(event.ruleId)!).sort((a,b)=>Number(b.level==='红线')-Number(a.level==='红线'));
  return { open: openRules.length, critical: openRules.filter(rule=>rule.level==='红线').length, titles: openRules.map(rule=>rule.title) };
}
