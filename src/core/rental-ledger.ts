import { equalValue } from './equal-value.ts';

export const offerStages = {advert:'房源广告', onsite:'现场报价', contract:'合同约定', paid:'实际支付'} as const;
export const feeFields = {rent:'租金', property:'物业费', broadband:'宽带费', service:'服务费', water:'水费', power:'电费', agency:'中介费', deposit:'押金', other:'其他费用'} as const;
export const units = ['元/月','元/次','元/年','元/吨','元/度','元/期'] as const;
export const depositKinds = {depositPaid:'实付押金', refund:'收到退款', deduction:'对方提出扣款', decision:'扣款处理', deadline:'约定退款日', attach:'后补档案材料', void:'撤回误录'} as const;
export const outcomes = {pending:'待协商',disputed:'有争议',agreed:'已同意',waived:'已取消扣款'} as const;
export type LedgerProof = {kind:'finding'|'contract'|'handover'; id:string; label:string; revision?:number};
interface EventBase {
  id:string;
  on:string;
  enteredAt:number;
  source:string;
  proof?:LedgerProof;
}
export interface FeeOffer {
  field:keyof typeof feeFields;
  amount:number|null;
  unit:typeof units[number];
  period:string;
}
export type QuoteEvent = EventBase & FeeOffer & {kind:'quote'; stage:keyof typeof offerStages; validUntil?:string};
export type LedgerEvent = QuoteEvent
  | (EventBase & {kind:'depositPaid'|'refund'; cents:number; legacyHandoverId?:string; independentTransfer?:string})
  | (EventBase & {kind:'deduction'; cents:number})
  | (EventBase & {kind:'decision'; target:string; outcome:keyof typeof outcomes})
  | (EventBase & {kind:'deadline'; dueOn:string})
  | (EventBase & {kind:'attach'; target:string; proof:LedgerProof; independentTransfer?:string})
  | (EventBase & {kind:'void'; target:string});
export interface LegacyDeposit {id:string; phase:'movein'|'leaving'; deposit:number; at:number; place:string}
export interface RentalLedger { events: LedgerEvent[] }
const empty: RentalLedger = {events:[]};

function object(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function shape(value:Record<string,unknown>, keys:string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}
function short(value:unknown,max:number) {
  return typeof value === 'string' && !!value.trim() && value.length <= max;
}
function validDate(value:unknown):value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
}
function validProof(value:unknown) {
  return object(value) && shape(value,['kind','id','label','revision']) && ['finding','contract','handover'].includes(String(value.kind)) &&
    (value.revision === undefined || (value.kind === 'finding' && Number.isSafeInteger(value.revision) && Number(value.revision) > 0)) &&
    short(value.id,512) && short(value.label,500);
}
function validEvent(value:unknown):value is LedgerEvent {
  if (!object(value) || !short(value.id,512) || !validDate(value.on) || !Number.isSafeInteger(value.enteredAt) ||
      Number(value.enteredAt) < 0 || Number(value.enteredAt) > 8640000000000000 || !short(value.source,2000) ||
      (value.proof !== undefined && !validProof(value.proof))) return false;
  const keys = ['kind','id','on','enteredAt','source','proof'];
  switch (value.kind) {
    case 'quote': {
      const amount = value.amount;
      return shape(value,[...keys,'stage','field','amount','unit','period','validUntil']) &&
        typeof value.stage === 'string' && Object.hasOwn(offerStages,value.stage) &&
        typeof value.field === 'string' && Object.hasOwn(feeFields,value.field) &&
        units.some(unit => unit === value.unit) && short(value.period,120) &&
        (amount === null ? value.stage !== 'paid' :
          typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 && amount <= 99_999_999 && Number(amount.toFixed(4)) === amount) &&
        (value.stage !== 'paid' || value.field !== 'deposit') && (value.validUntil === undefined || validDate(value.validUntil));
    }
    case 'depositPaid': case 'refund': case 'deduction':
      if (value.independentTransfer !== undefined && (value.kind === 'deduction' || !short(value.independentTransfer,120))) return false;
      if (!shape(value,[...keys,'cents','legacyHandoverId','independentTransfer']) || !Number.isSafeInteger(value.cents) || Number(value.cents) > 9_999_999_999) return false;
      if (value.legacyHandoverId === undefined) return Number(value.cents) > 0;
      return value.kind !== 'deduction' && Number(value.cents) >= 0 && short(value.legacyHandoverId,512) &&
        object(value.proof) && value.proof.kind === 'handover' && value.proof.id === value.legacyHandoverId;
    case 'decision':
      return shape(value,[...keys,'target','outcome']) && short(value.target,512) && typeof value.outcome === 'string' && Object.hasOwn(outcomes,value.outcome);
    case 'deadline': return shape(value,[...keys,'dueOn']) && validDate(value.dueOn);
    case 'attach': return shape(value,[...keys,'target','independentTransfer']) && short(value.target,512) && validProof(value.proof) &&
      (value.independentTransfer === undefined || short(value.independentTransfer,120));
    case 'void': return shape(value,[...keys,'target']) && short(value.target,512);
    default: return false;
  }
}

export function isRentalLedger(value:unknown):value is RentalLedger {
  if (!object(value) || !shape(value,['events']) || !Array.isArray(value.events) || value.events.length > 10_000) return false;
  const seen = new Map<string,LedgerEvent>();
  const voids = new Set<string>();
  const imported = new Set<string>();
  for (const event of value.events) {
    if (!validEvent(event) || seen.has(event.id)) return false;
    if (event.kind === 'decision' || event.kind === 'void' || event.kind === 'attach') {
      const target = seen.get(event.target);
      if (!target || voids.has(event.target) || target.kind === 'void' || (event.kind === 'decision' && target.kind !== 'deduction') ||
          (event.kind === 'attach' && target.kind === 'attach')) return false;
      if (event.kind === 'void') {
        voids.add(event.target);
        if ('legacyHandoverId' in target && target.legacyHandoverId) imported.delete(target.legacyHandoverId);
      }
    }
    if ('legacyHandoverId' in event && event.legacyHandoverId) {
      if (imported.has(event.legacyHandoverId)) return false;
      imported.add(event.legacyHandoverId);
    }
    seen.set(event.id,event);
  }
  return distinctHandoverPayments({events:[...seen.values()]});
}

// Matching amounts may represent separate transfers. Distinguish them using the receipt reference
// the renter entered. Both the first linked handover and evidence added later count.
function distinctHandoverPayments(ledger:RentalLedger) {
  const active = activeLedgerEvents(ledger);
  const paid = new Map(active.map(event => [event.id,event]));
  const groups = new Map<string,Map<string,string>>();
  for (const event of active) {
    if (event.proof?.kind !== 'handover') continue;
    const cash = event.kind === 'attach' ? paid.get(event.target) : event;
    if (!cash || (cash.kind !== 'depositPaid' && cash.kind !== 'refund')) continue;
    const key = JSON.stringify([event.proof.id,cash.kind,cash.cents]);
    const group = groups.get(key) ?? new Map<string,string>();
    const serial = ((event.kind === 'attach' && event.independentTransfer) || cash.independentTransfer || '').normalize('NFKC').trim().toLowerCase();
    const previous = group.get(cash.id);
    if (previous === undefined || serial) group.set(cash.id,serial);
    groups.set(key,group);
  }
  for (const group of groups.values()) {
    if (new Set(group.values()).size !== group.size) return false;
  }
  return true;
}
export function isLedgerExtension(previous:RentalLedger|undefined,next:RentalLedger):boolean {
  return isRentalLedger(next) && (previous ?? empty).events.every((event,i) => equalValue(event,next.events[i]));
}
export function appendLedgerEvent(ledger:RentalLedger|undefined,event:LedgerEvent):RentalLedger {
  const old = ledger ?? empty;
  const previous = old.events.find(row => row.id === event.id);
  if (previous && equalValue(previous,event)) return old;
  const next = {events:[...old.events,event]};
  if (!isRentalLedger(next)) {
    if (validEvent(event) && !distinctHandoverPayments(next)) {
      throw new Error('同一份交接凭据已记过同方向、同金额的款项。若确有另一笔交易，请核对回单并填写独立流水号。');
    }
    throw new Error('账目无效，请核对日期、金额和对应的原始记录。');
  }
  return next;
}
export function validLedgerReferences(ledger:RentalLedger,refs:{
  findings:readonly {id:string;revision?:number}[]; contracts:readonly {id:string}[]; tenancyEvidence:readonly {id:string; phase?:string; deposit?:number}[];
}) {
  const revisions = new Map(refs.findings.map(row => [row.id,row.revision]));
  const byKind = {finding:new Set(refs.findings.map(row => row.id)),contract:new Set(refs.contracts.map(row => row.id)),
    handover:new Set(refs.tenancyEvidence.map(row => row.id))};
  const handovers = new Map(refs.tenancyEvidence.map(row => [row.id,row]));
  return ledger.events.every(event => {
    if (event.proof?.revision !== undefined && event.proof.revision > (revisions.get(event.proof.id) ?? 0)) return false;
    if (event.proof && !byKind[event.proof.kind].has(event.proof.id)) return false;
    if (!('legacyHandoverId' in event) || !event.legacyHandoverId) return true;
    const source = handovers.get(event.legacyHandoverId);
    return source?.deposit === event.cents/100 && source.phase === (event.kind === 'refund' ? 'leaving' : 'movein');
  });
}

export function activeLedgerEvents(ledger:RentalLedger = empty) {
  const voidIds = new Set(ledger.events.filter(event => event.kind === 'void').map(event => event.target));
  return ledger.events.filter(event => event.kind !== 'void' && !voidIds.has(event.id) &&
    (!('target' in event) || !voidIds.has(event.target)));
}
export function ledgerComparison(ledger:RentalLedger = empty) {
  const groups = new Map<string,{field:FeeOffer['field']; unit:FeeOffer['unit']; period:string; offers:QuoteEvent[]}>();
  for (const event of activeLedgerEvents(ledger)) {
    if (event.kind !== 'quote') continue;
    const key = JSON.stringify([event.field,event.unit,event.period]);
    const group = groups.get(key) ?? {field:event.field,unit:event.unit,period:event.period,offers:[]};
    group.offers.push(event);
    groups.set(key,group);
  }
  return [...groups.values()];
}
export function offerDifferences(row:ReturnType<typeof ledgerComparison>[number]) {
  const changes:{from:QuoteEvent['stage']; to:QuoteEvent['stage']; delta:number}[] = [];
  if (['未说明','未知','待确认'].includes(row.period)) return changes;
  let previous:QuoteEvent|undefined;
  for (const stage of Object.keys(offerStages) as QuoteEvent['stage'][]) {
    const values = row.offers.filter(event => event.stage === stage);
    if (!values.length) continue;
    const current = values.length === 1 && values[0].amount !== null ? values[0] : undefined;
    if (current && previous && current.amount !== previous.amount) {
      changes.push({from:previous.stage,to:stage,delta:Number((current.amount! - previous.amount!).toFixed(4))});
    }
    previous = current;
  }
  return changes;
}

export function depositSummary(ledger:RentalLedger = empty) {
  const active = activeLedgerEvents(ledger);
  const decisions = new Map<string,keyof typeof outcomes>();
  for (const row of active) if (row.kind === 'decision') decisions.set(row.target,row.outcome);
  let paidCents = 0, refundedCents = 0, disputedCents = 0, agreedCents = 0, pendingCents = 0;
  let dueOn:string|undefined;
  for (const row of active) {
    if (row.kind === 'depositPaid') paidCents += row.cents;
    if (row.kind === 'refund') refundedCents += row.cents;
    if (row.kind === 'deadline') dueOn = row.dueOn;
    if (row.kind === 'deduction') {
      const state = decisions.get(row.id) ?? 'pending';
      if (state === 'agreed') agreedCents += row.cents;
      if (state === 'disputed') disputedCents += row.cents;
      if (state === 'pending') pendingCents += row.cents;
    }
  }
  const linked = new Set(active.filter(row => row.kind === 'attach').map(row => row.target));
  return {paidCents,refundedCents,agreedCents,disputedCents,pendingCents,decisions,dueOn,
    balanceCents:active.some(row => row.kind === 'depositPaid') ? paidCents - refundedCents - agreedCents : null,
    missing:active.filter(row => row.kind !== 'quote' && row.kind !== 'attach' && !row.proof && !linked.has(row.id))};
}
export function legacyDepositEvent(row:LegacyDeposit,id:string,enteredAt:number):LedgerEvent {
  if (!Number.isFinite(row.deposit) || row.deposit < 0 || row.deposit !== Number(row.deposit.toFixed(2))) {
    throw new Error('交接押金精度超出分，请核对原始金额后手动记录。');
  }
  const label = (row.phase === 'movein' ? '入住' : '退租')+' · '+row.place;
  const recorded = new Date(row.at);
  const on = [recorded.getFullYear(),String(recorded.getMonth()+1).padStart(2,'0'),String(recorded.getDate()).padStart(2,'0')].join('-');
  return {id,enteredAt,on,kind:row.phase === 'movein' ? 'depositPaid' : 'refund', cents:Math.round(row.deposit*100),
    source:label+'交接记录', proof:{kind:'handover',id:row.id,label}, legacyHandoverId:row.id};
}
export function legacyDepositOptions(ledger:RentalLedger|undefined,rows:readonly LegacyDeposit[]) {
  const active = activeLedgerEvents(ledger);
  const amounts = new Map<string,Set<string>>();
  const paid = new Set<string>();
  const attached = new Map<string,string[]>();
  for (const e of active) if (e.kind === 'attach' && e.proof.kind === 'handover') {
    const sources = attached.get(e.target) ?? [];
    sources.push(e.proof.id); attached.set(e.target,sources);
  }
  function count(key:string,id:string) {
    const ids = amounts.get(key) ?? new Set<string>(); ids.add(id); amounts.set(key,ids);
  }
  for (const row of rows) count(row.phase+'/'+row.deposit,row.id);
  for (const e of active) {
    if (e.kind !== 'depositPaid' && e.kind !== 'refund') continue;
    const key = (e.kind === 'refund' ? 'leaving' : 'movein')+'/'+(e.cents/100);
    const sources = [...(attached.get(e.id) ?? []),...(e.proof?.kind === 'handover' ? [e.proof.id] : [])];
    for (const id of sources) paid.add(key+'/'+id);
    count(key, sources[0] ?? 'cash/'+e.id);
  }
  return rows.map(row => {
    const key = row.phase+'/'+row.deposit;
    return {row, posted:paid.has(key+'/'+row.id), sameAmount:(amounts.get(key)?.size ?? 0) > 1,
      exact:row.deposit === Number(row.deposit.toFixed(2))};
  });
}
export function amountText(offer:Pick<FeeOffer,'amount'|'unit'>) {
  return offer.amount === null ? '金额待确认' : offer.amount.toLocaleString('zh-CN',{maximumFractionDigits:4}) + ' ' + offer.unit;
}
export function yuan(cents:number) {
  return (cents/100).toLocaleString('zh-CN',{maximumFractionDigits:2}) + ' 元';
}
export function eventText(row:LedgerEvent,ledger:RentalLedger):string {
  if (row.kind === 'quote') return [offerStages[row.stage],feeFields[row.field],amountText(row),row.period,row.validUntil && '报价有效至 '+row.validUntil].filter(Boolean).join(' · ');
  if (row.kind === 'deadline') return '约定退款日 · '+row.dueOn;
  if (row.kind === 'void' || row.kind === 'decision' || row.kind === 'attach') {
    const target = ledger.events.find(e => e.id === row.target);
    const label = target && ('cents' in target ? depositKinds[target.kind]+' '+yuan(target.cents) : target.kind === 'quote' ? feeFields[target.field] : depositKinds[target.kind]);
    return [depositKinds[row.kind],label,target?.source,row.kind === 'decision' && outcomes[row.outcome],row.kind === 'attach' && row.independentTransfer && '独立流水号 '+row.independentTransfer].filter(Boolean).join(' · ');
  }
  return depositKinds[row.kind]+' · '+yuan(row.cents)+('independentTransfer' in row && row.independentTransfer ? ' · 独立流水号 '+row.independentTransfer : '');
}
export function rentalLedgerReport(ledger?:RentalLedger, formatProof?: (proof:LedgerProof)=>string):string {
  if (!ledger?.events.length) return '';
  const summary = depositSummary(ledger);
  const balance = summary.balanceCents;
  const lines = ['报价与押金账目',...ledger.events.map(row => [row.on,eventText(row,ledger),row.source,
    row.proof ? (formatProof ? formatProof(row.proof) : '档案依据 '+row.proof.label+' ['+row.proof.kind+'/'+row.proof.id+']') : '未关联档案材料'].join(' · '))];
  if (ledger.events.some(row => ['depositPaid','refund','deduction','deadline'].includes(row.kind))) {
    lines.push('已记录实付 '+yuan(summary.paidCents)+' · 已退 '+yuan(summary.refundedCents)+' · 同意扣款 '+yuan(summary.agreedCents)+
      ' · 待协商 '+yuan(summary.pendingCents)+' · 争议 '+yuan(summary.disputedCents));
    lines.push(balance === null ? '缺少实付押金记录，结算余额待核对' : balance < 0 ? '超出已记实付 '+yuan(-balance)+'，请补核流水' : '按已记账目尚应退 '+yuan(balance));
    if (summary.dueOn) lines.push('约定退款日 '+summary.dueOn);
  }
  return lines.join('\n');
}

const feeNames:Record<string,FeeOffer['field']> = {租金:'rent',月租:'rent',房租:'rent',物业费:'property',宽带费:'broadband',
  服务费:'service',管理费:'service',水费:'water',水价:'water',电费:'power',电价:'power',中介费:'agency',押金:'deposit'};
const shortUnits:Record<string,FeeOffer['unit']> = {月:'元/月',年:'元/年',度:'元/度',吨:'元/吨',次:'元/次',期:'元/期'};
export type ListingCandidate = Omit<FeeOffer,'field'> & {field?:FeeOffer['field']; line:string};
const periodNames:Record<string,string> = {
  首月:'首月',第一个月:'首月',第1个月:'首月',次月起:'第2个月起',第二个月起:'第2个月起',第2个月起:'第2个月起',
  次月:'第2个月',第二个月:'第2个月',第2个月:'第2个月',全租期:'整租期',整个租期:'整租期',整租期:'整租期',
};
const priceMarkers = new RegExp([...Object.keys(periodNames),...Object.keys(feeNames)].sort((a,b) => b.length-a.length).join('|'),'gu');
// Require the entire value to match. Ranges, other currencies and compound units belong in manual review.
const priceValue = /^\s*[:为是]?\s*(?:每([月年度吨次期]))?\s*(¥?)\s*((?:\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.\d{1,4})?)\s*([万千]?)\s*(元?)\s*(?:[\/每]\s*([月年度吨次期]))?\s*$/u;
function parseListingPrice(raw:string,label:string|undefined,period:string,line:string):ListingCandidate|undefined {
  const value = priceValue.exec(raw);
  if (!value) return;
  const [,before,currency,digits,magnitude,yuan,after] = value;
  if (before && after && before !== after) return;
  if (label === '月租' && (before || after) && (before || after) !== '月') return;
  if (!label && (!currency && !yuan || !after)) return;
  if (!before && !after && !currency && !yuan && label !== '月租') return;
  const field = label ? feeNames[label] : undefined;
  const unit = shortUnits[after || before] ?? (label === '月租' ? '元/月' : field === 'deposit' || field === 'agency' ? '元/次' : undefined);
  if (!unit) return;
  const scale = magnitude === '万' ? 10_000 : magnitude === '千' ? 1000 : 1;
  const amount = Number((Number(digits.replaceAll(',','')) * scale).toFixed(4));
  if (amount > 99_999_999) return;
  return {field,amount,unit,period,line:line.slice(0,500)};
}

export function listingCandidates(raw:string):ListingCandidate[] {
  const result:ListingCandidate[] = [];
  const text = raw.slice(0,20_000).normalize('NFKC');
  // Keep commas between digits for validating thousands grouping as one amount.
  for (const part of text.split(/[\n;。；、]|(?<!\d),|,(?!\d)/u)) {
    const line = part.trim();
    const normalized = line.replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1');
    let start = 0, period = '未说明', blocked = false;
    let label:string|undefined;
    function finish(body:string) {
      if (!body.trim()) return;
      const price = !blocked && parseListingPrice(body,label,period,line);
      if (price && result.length < 30) result.push(price);
      period = '未说明';
      label = undefined;
      blocked = false;
    }
    for (const marker of normalized.matchAll(priceMarkers)) {
      const prefix = normalized.slice(start,marker.index);
      finish(prefix);
      // A ceiling, range endpoint or shared charge does not establish a single fee.
      if (/(?:不含|非|低至|最高|最低|不超过|不低于|最多|至少|原价|大约|约|到|至|及|和|与|[-–—~～])\s*$/u.test(prefix)) blocked = true;
      if (Object.hasOwn(periodNames,marker[0])) period = periodNames[marker[0]];
      else label = marker[0];
      start = marker.index + marker[0].length;
    }
    finish(normalized.slice(start));
    if (result.length >= 30) break;
  }
  return result;
}
