import type { ContractItem } from './contract-model.ts';
import type { Check, Finding } from './model.ts';

export const amountFields = {
  rent: '月租（元）', property: '物业费（元/月）', broadband: '宽带（元/月）',
  waterRate: '水价（元/吨）', waterUnits: '预计月用水（吨）',
  powerRate: '电价（元/度）', powerUnits: '预计月用电（度）',
} as const;
export const tariffs = ['居民', '商业', '其他'] as const;
type Tariff = typeof tariffs[number];
export const leaseFields = {
  deposit: '可退押金（元）', prepaidMonths: '首期支付月数', agencyFee: '中介费（元）', signingExtras: '签约时其他一次性费用（元）',
  termMonths: '合同租期（月）', referenceWaterRate: '对照水价（元/吨）', referencePowerRate: '对照电价（元/度）',
  exitMonth: '退租时已住月数', exitPenalty: '提前解约赔付', lostPrepayment: '额外不退的预付租金（元）',
} as const;
export const penaltyUnits = ['元', '个月月租'] as const;
export type DecisionCosts = Partial<Record<keyof typeof amountFields | keyof typeof leaseFields, number>> & {
  waterTariff?: Tariff; powerTariff?: Tariff; exitClause?: string; penaltyUnit?: typeof penaltyUnits[number];
};
export function validCosts(value: unknown): value is DecisionCosts {
  if (!value || Object.prototype.toString.call(value) !== '[object Object]') return false;
  const valid = Object.entries(value).every(([key, v]) => {
    if (key === 'waterTariff' || key === 'powerTariff') return tariffs.includes(v);
    if (key === 'penaltyUnit') return penaltyUnits.includes(v);
    if (key === 'exitClause') return typeof v === 'string' && v.trim().length > 0 && v.length <= 1000;
    if (!(Object.hasOwn(amountFields, key) || Object.hasOwn(leaseFields, key))) return false;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1_000_000) return false;
    if (key === 'exitMonth' || key === 'prepaidMonths' || key === 'termMonths') {
      return Number.isInteger(v) && v <= 600 && (key === 'exitMonth' || v > 0);
    }
    return true;
  });
  const { termMonths, prepaidMonths, exitMonth } = value as DecisionCosts;
  return valid && (termMonths === undefined || ((prepaidMonths === undefined || prepaidMonths <= termMonths) &&
    (exitMonth === undefined || exitMonth < termMonths)));
}
export function sameCosts(a: DecisionCosts = {}, b: DecisionCosts = {}) {
  return Object.keys({...a, ...b}).every(key => a[key as keyof DecisionCosts] === b[key as keyof DecisionCosts]);
}
function product(a?: number, b?: number) {
  if (a === 0 || b === 0) return 0;
  return a === undefined || b === undefined ? undefined : a * b;
}
function monthlyParts(cost: DecisionCosts) {
  return { 月租: cost.rent, 物业: cost.property, 宽带: cost.broadband,
    水费: product(cost.waterRate, cost.waterUnits), 电费: product(cost.powerRate, cost.powerUnits) };
}
function estimate(parts: Record<string, number | undefined>) {
  const missing = Object.entries(parts).filter(([,v]) => v === undefined).map(([key]) => key);
  const total = Object.values(parts).reduce<number>((sum, n) => sum + Math.round((n ?? 0) * 100), 0) / 100;
  return { total, missing, complete: !missing.length, known: Object.keys(parts).length - missing.length };
}
export function monthlyEstimate(cost: DecisionCosts = {}) {
  return estimate(monthlyParts(cost));
}
export type CostEstimate = ReturnType<typeof estimate>;

// Compare the billed amounts at identical consumption, rounding each bill to cents first.
export function utilityDifference(usage: DecisionCosts, actual: DecisionCosts, reference: DecisionCosts) {
  function difference(units?: number, rate?: number, referenceRate?: number) {
    const actualBill = product(units, rate);
    const referenceBill = product(units, referenceRate);
    return actualBill === undefined || referenceBill === undefined ? undefined :
      (Math.round(actualBill * 100) - Math.round(referenceBill * 100)) / 100;
  }
  return estimate({ 水费差额: difference(usage.waterUnits, actual.waterRate, reference.waterRate),
    电费差额: difference(usage.powerUnits, actual.powerRate, reference.powerRate) });
}

export function leaseProjection(cost: DecisionCosts = {}) {
  const monthly = monthlyParts(cost);
  const charges = { 中介费: cost.agencyFee, 其他一次性费用: cost.signingExtras };
  const monthlyRent = cost.rent === undefined ? undefined : Math.round(cost.rent * 100) / 100;
  const firstRent = product(monthlyRent, cost.prepaidMonths);
  const signing = estimate({ 首期租金: firstRent, 可退押金: cost.deposit, ...charges });
  function stay(months: number | undefined, extras: Record<string, number | undefined>) {
    const parts = Object.fromEntries(Object.entries(monthly).map(([key, value]) => [
      key, product(value === undefined ? undefined : Math.round(value * 100) / 100, months),
    ]));
    return estimate({ ...parts, ...charges, ...extras });
  }
  const term = stay(cost.termMonths, {});
  if (cost.termMonths === undefined) { term.complete = false; term.missing.unshift('租期'); }
  const penalty = cost.penaltyUnit === '个月月租' ? product(cost.exitPenalty, monthlyRent) : cost.exitPenalty;
  const early = stay(cost.exitMonth, { 按条款赔付: cost.exitClause?.trim() ? penalty : undefined, 额外不退的预付租金: cost.lostPrepayment });
  if (!cost.exitClause?.trim()) early.missing.unshift('提前解约条款');
  if (cost.exitMonth === undefined) early.missing.unshift('退租时已住月数');
  if (cost.termMonths === undefined) early.missing.unshift('合同租期');
  early.complete = !early.missing.length;
  const difference = utilityDifference(cost, cost, { waterRate: cost.referenceWaterRate, powerRate: cost.referencePowerRate });
  return { firstRent, signing, term, early, penalty, difference };
}

export function rentSchedule(cost: DecisionCosts) {
  const { termMonths, prepaidMonths, rent } = cost;
  if (!termMonths || !prepaidMonths || rent === undefined || !validCosts({ termMonths, prepaidMonths, rent })) return [];
  return Array.from({ length: Math.ceil(termMonths / prepaidMonths) }, (_, index) => {
    const firstMonth = index * prepaidMonths + 1;
    const lastMonth = Math.min(termMonths, firstMonth + prepaidMonths - 1);
    return { firstMonth, lastMonth, rent: Math.round(rent * 100) * (lastMonth - firstMonth + 1) / 100 };
  });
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
