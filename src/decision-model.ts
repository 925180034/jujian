import type { ContractItem } from './contract-model.ts';
import type { Check, Finding } from './model.ts';

export const amountFields = {
  rent: '月租（元）', property: '物业费（元/月）', broadband: '宽带（元/月）',
  waterRate: '水价（元/吨）', waterUnits: '预计月用水（吨）',
  powerRate: '电价（元/度）', powerUnits: '预计月用电（度）',
} as const;
export const tariffs = ['居民', '商业', '其他'] as const;
type Tariff = typeof tariffs[number];
export type DecisionCosts = Partial<Record<keyof typeof amountFields, number>> & { waterTariff?: Tariff; powerTariff?: Tariff };
export function validCosts(value: unknown): value is DecisionCosts {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, number]) =>
    key === 'waterTariff' || key === 'powerTariff' ? tariffs.includes(number) :
      Object.hasOwn(amountFields, key) && typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= 1000000);
}
export function sameCosts(a: DecisionCosts = {}, b: DecisionCosts = {}) {
  return Object.keys({...a, ...b}).every(key => a[key as keyof DecisionCosts] === b[key as keyof DecisionCosts]);
}
export function monthlyEstimate(cost: DecisionCosts = {}) {
  function bill(rate?: number, units?: number) {
    if (rate === 0) return 0;
    if (rate === undefined || units === undefined) return undefined;
    return rate * units;
  }
  const parts = { 月租: cost.rent, 物业: cost.property, 宽带: cost.broadband,
    水费: bill(cost.waterRate, cost.waterUnits), 电费: bill(cost.powerRate, cost.powerUnits) };
  const missing = Object.entries(parts).filter(([,v]) => v === undefined).map(([key]) => key);
  const total = Object.values(parts).reduce<number>((sum, n) => sum + Math.round((n ?? 0) * 100), 0) / 100;
  return { total, missing, complete: !missing.length, known: Object.keys(parts).length - missing.length };
}
type AmountKey = keyof typeof amountFields;
const amountHints: [AmountKey, RegExp][] = [
  ['rent', /月租(?:金)?(?:为|是|约|人民币|[ ：:]|￥|¥)*([0-9]+(?:\.[0-9]+)?)\s*(?:元|块)(?:每月|每个月|\/月)?$/],
  ['property', /物业费(?:用)?(?:为|是|约|另收|[ ：:])*每(?:个)?月\s*([0-9]+(?:\.[0-9]+)?)\s*(?:元|块)?(?:[ ，]*(?:由)?租客(?:出|承担|支付))?$/],
  ['broadband', /宽带费?(?:为|是|约|另收|[ ：:])*每(?:个)?月\s*([0-9]+(?:\.[0-9]+)?)\s*(?:元|块)$/],
  ['waterRate', /水(?:费|价)(?:为|是|按|[ ：:])*([0-9]+(?:\.[0-9]+)?)\s*元\s*(?:每|\/)吨$/],
  ['powerRate', /电(?:费|价)(?:为|是|按|[ ：:])*([0-9]+(?:\.[0-9]+)?)\s*元\s*(?:每|\/)度$/],
];
export function quotedCosts(findings: Pick<Finding, 'body'>[]) {
  const unique = new Map<AmountKey, Map<number, string>>();
  for (const finding of findings) {
    for (const part of finding.body.match(/[^，。；;！!？?、\n]+[？?]?/gu) ?? []) {
      const clause = part.trim();
      if (/房东(?:出|付|支付|承担)|出租人(?:出|付|支付|承担)|不确定|不含|不是|原来|原本|之前|曾经|去年|以前|原价|改为|待确认|待核实|(?:还是|或者)/.test(clause)) continue;
      for (const [key, pattern] of amountHints) {
        const match = pattern.exec(clause);
        if (!match) continue;
        const value = Number(match[1]);
        if (!validCosts({[key]:value})) continue;
        const entries = unique.get(key) ?? new Map<number,string>();
        entries.set(value, clause);
        unique.set(key, entries);
      }
    }
  }
  return [...unique].flatMap(([key, entries]) => entries.size === 1
    ? [...entries].map(([value, source]) => ({key,value,source})) : []);
}

export function hasWrittenBasis(item: ContractItem) {
  const last = item.history?.at(-1);
  return item.verified && last?.action === 'verify' && (last.basis === '补充约定' ||
    (last.basis === '合同原文' && item.comparison === '文字相符'));
}
type VisitFacts = { visit: {createdAt: number}; findings: Finding[]; checks: Check[] };
export function decisionFacts(visits: VisitFacts[], items: ContractItem[], versionId?: string) {
  const ordered = [...visits].sort((a,b) => a.visit.createdAt - b.visit.createdAt);
  const defects = new Map<string, string>();
  for (const {checks} of ordered) for (const check of checks) {
    if (check.defect !== undefined) {
      if (check.defect) defects.set(check.title, check.defect);
      else defects.delete(check.title);
    }
  }
  const current = items.filter(item => item.versionId === versionId);
  const written = new Map(current.filter(hasWrittenBasis).map(item => [item.promiseId, item.promiseRevision]));
  const findings = ordered.flatMap(v => v.findings);
  const pending = findings.filter(f => f.kind === '对方承诺' && written.get(f.id) !== f.revision)
    .sort((a,b) => b.updatedAt - a.updatedAt);
  const priority = current.filter(item => item.attention === '重点关注' && !item.verified);
  const latestObservation = findings.filter(f => f.kind === '现场观察').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return {
    unwritten: pending.length,
    priority: priority.length,
    checked: ordered.flatMap(v => v.checks).filter(c => c.status !== '未查').length,
    reviewed: current.length,
    hasContract: !!versionId,
    suggestions: quotedCosts(findings),
    preview: priority[0]?.question || pending[0]?.body || latestObservation?.body || '',
    previewKind: priority.length ? '合同待问' : pending.length ? '现场承诺' : '现场观察',
    defects: [...defects.values()],
  };
}
export type DecisionFacts = ReturnType<typeof decisionFacts>;
