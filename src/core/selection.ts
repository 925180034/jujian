import { monthlyEstimate, type DecisionFacts } from '../decision-model.ts';
import type { House } from '../model.ts';
import { bookForHouse, rankedRules, riskCatalog, type RiskStage } from './risk-book.ts';
import { periodAtHour, periodLabels, remedyLabels, sourceLabels, type LivingObservation } from './living-experience.ts';
import { activeLedgerEvents, offerStages, type QuoteEvent } from './rental-ledger.ts';

export const priorityLabels = {
  quiet: '睡眠安静', light: '自然采光', privacy: '隐私', commute: '少花通勤时间',
  safety: '日常出行安全感', convenience: '生活便利', comfort: '居住舒适', space: '空间好用', cost: '节省月支出',
} as const;
export type Priority = keyof typeof priorityLabels;
export const discoveryQuestions = [
  {id:'costTime', question:'上班的日子，你更想省下什么？', options:[['cost','每月少花 300 元'],['commute','每天少通勤 40 分钟']]},
  {id:'lightComfort', question:'同样的月租，哪间更适合你？', options:[['comfort','家具更新、坐卧更舒适'],['light','装修普通、白天自然光更好']]},
  {id:'spaceConvenience', question:'回家后的时间，你想怎么过？', options:[['space','住得宽敞些，出门多走一段'],['convenience','房间小些，吃饭取件都顺路']]},
  {id:'costQuiet', question:'关窗后还能听到车声，你愿意怎么选？', options:[['cost','省下每月 200 元'],['quiet','多付 200 元，换安静的卧室']]},
  {id:'commuteQuiet', question:'离车站近，但楼下热闹，你更在意什么？', options:[['commute','离车站近，上下班快'],['quiet','离车站远些，晚上能安静入睡']]},
] as const;
export type SearchPreferences = {
  revision:number; priorities:string[]; workDays:number; wakeTime:string; sleepTime:string;
  maxMonthlyCost?:number; maxCommuteMinutes?:number; needsPets?:boolean; needsPrivateBathroom?:boolean;
  compromises?:string[]; tradeoffs?:Record<string,string>;
};
export const defaultSearchPreferences:SearchPreferences = {
  revision:0,priorities:[],workDays:22,wakeTime:'07:30',sleepTime:'23:30',
};
function bounded(value:unknown, max:number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}
function validChoices(value:unknown): value is Priority[] {
  return Array.isArray(value) && value.length <= Object.keys(priorityLabels).length && new Set(value).size === value.length &&
    value.every(key=>typeof key === 'string' && Object.hasOwn(priorityLabels,key));
}
function record(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function isSearchPreferences(value:unknown):value is SearchPreferences {
  if (!record(value)) return false;
  const {revision,priorities,workDays,wakeTime,sleepTime,maxMonthlyCost,maxCommuteMinutes,needsPets,needsPrivateBathroom,compromises,tradeoffs} = value;
  const fields=['revision','priorities','workDays','wakeTime','sleepTime','maxMonthlyCost','maxCommuteMinutes','needsPets','needsPrivateBathroom','compromises','tradeoffs'];
  const validTime=(v:unknown)=>typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  return Object.keys(value).every(key=>fields.includes(key)) && Number.isSafeInteger(revision) && Number(revision)>=0 &&
    validChoices(priorities) && Number.isInteger(workDays) && bounded(workDays,31) && validTime(wakeTime) && validTime(sleepTime) &&
    (maxMonthlyCost === undefined || bounded(maxMonthlyCost,1_000_000)) &&
    (maxCommuteMinutes === undefined || bounded(maxCommuteMinutes,1440)) &&
    (needsPets === undefined || typeof needsPets === 'boolean') && (needsPrivateBathroom === undefined || typeof needsPrivateBathroom === 'boolean') &&
    (compromises === undefined || (validChoices(compromises) && compromises.every(key=>!priorities.includes(key)))) &&
    (tradeoffs === undefined || (record(tradeoffs) && Object.entries(tradeoffs).every(([id,value])=>
      discoveryQuestions.some(q=>q.id===id && q.options.some(([key])=>key===value)))));
}

export type SelectionFacts = Pick<DecisionFacts,'priority'|'defects'|'preview'|'previewKind'>;
type State = 'pass'|'unknown'|'fail';
export interface DecisionCheck {label:string; state:State; detail:string; source:string; action:string}
export interface PreferenceEvidence {key:Priority; score?:number; context?:string; text:string; references:string[]; basis?:string; action:string}
export const formatNumber = (n:number) => n.toLocaleString('zh-CN',{maximumFractionDigits:2});
export function selectionMonthly(house:House) {
  const estimate = monthlyEstimate(house.decisionCosts);
  const quotes = activeLedgerEvents(house.rentalLedger).filter((event):event is QuoteEvent=>event.kind==='quote');
  const monthlyRent = house.decisionCosts?.rent;
  const alternatives = quotes.filter(row=>row.field==='rent' && (row.unit!=='元/月' || row.amount!==monthlyRent));
  const extra = quotes.filter(row=>(row.field==='other' || row.field==='service') && row.unit!=='元/次' && row.amount!==0);
  const extraValues = new Set(extra.map(row=>JSON.stringify([row.field,row.unit,row.amount])));
  // Only count a clearly identified recurring service once across matching sources. Unspecified other fees may stack.
  const service = extra[0];
  const fixedService = extra.length>0 && extraValues.size===1 && extra.every(row=>row.field==='service' &&
    row.period==='整租期' && row.amount!==null && (row.unit==='元/月' || row.unit==='元/年'));
  const total = estimate.total + (fixedService ? Math.round(service.amount! * 100 / (service.unit==='元/年'?12:1))/100 : 0);
  const missing=[...estimate.missing];
  if (alternatives.length) missing.push('不同租金报价的适用金额和月份');
  if (extra.length && !fixedService) missing.push('其他持续收费的金额和月份');
  const references=[...alternatives,...extra].map(row=>[offerStages[row.stage],row.source,row.on,row.period,
    (row.amount===null?'金额待确认':formatNumber(row.amount)+' '+row.unit)].join(' · '));
  return {total,known:estimate.known+(fixedService?1:0),complete:!missing.length,missing,references,rentUncertain:alternatives.length>0};
}

function riskChecks(house:House,facts?:SelectionFacts):DecisionCheck[] {
  const book=bookForHouse(house);
  const recent=new Map(book.events.map(event=>[event.ruleId,event]));
  const beforeLease:RiskStage[]=['FIND','VIEW','SIGN'];
  const applicable=new Set(beforeLease.flatMap(stage=>rankedRules(book,stage).map(rule=>rule.id)));
  const checks:DecisionCheck[]=riskCatalog.filter(rule=>rule.level==='红线' && (applicable.has(rule.id) || recent.has(rule.id))).map(rule=>{
    const last=recent.get(rule.id);
    const status=last?.status ?? '未检查';
    const state=status==='存在问题'?'fail':status==='未检查' || status==='待核实'?'unknown':'pass';
    const source=['分阶段避坑清单',rule.id,last && new Date(last.at).toLocaleDateString('zh-CN'),last?.material,last?.proof?.label,
      last?.quote && '合同原文「'+last.quote.text+'」'].filter(Boolean).join(' · ');
    return {label:rule.title,state,detail:last ? status+' · '+last.fact : status,source,action:rule.action};
  });
  if (!facts) checks.push({label:'现场硬伤和合同重点待问',state:'unknown',detail:'尚未读到本房记录',source:'现场检查与最新版合同',action:'重读本机的房屋记录。'});
  for (const defect of facts?.defects ?? []) checks.push({label:'你标记的硬伤',state:'fail',detail:defect,source:'看房清单 · 影响选房的硬伤',action:'回到原检查项核对是否已解决。'});
  if (facts?.priority) checks.push({label:'合同重点待问',state:'unknown',detail:facts.priority+' 项尚待核实',source:'最新版合同核对'+
    (facts.previewKind==='合同待问' && facts.preview?' · '+facts.preview:''),action:'定位最新版合同原句，核对后补上依据。'});
  return checks;
}

const sourceDate=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const revisitActions:Record<Priority,string>={
  quiet:'在夜间卧室关窗静听，留意共墙与排水声。',light:'在白天关掉室内灯，记录窗向、遮挡和当时的自然光。',
  privacy:'卧室开灯后从窗边和门口查看对视与遮挡。',commute:'在常用时段实走房门到目的地，计入等梯、换乘与步行。',
  safety:'在平常返家时段核实路灯、门禁和回家路线。',convenience:'按日常购物或取件的时段实走一遍。',
  comfort:'在常用房间检查通风、温度和异味。',space:'按日常动线走一遍，量好家具与门洞的净尺寸。',
  cost:'对照费用明细逐项补上报价、计费周期和预计用量。',
};
function observationRef(row:LivingObservation) {
  const windows=row.window==='open'?'开窗':row.window==='closed'?'关窗':undefined;
  const remedy=row.remedy && remedyLabels[row.remedy];
  const date=sourceDate.format(new Date(row.observedAt));
  return [sourceLabels[row.source],row.reportedBy,date,row.room,periodLabels[row.period],windows,row.conditions,row.note,remedy,
    row.improvementBudget!==undefined && '本条改善估算 ¥'+formatNumber(row.improvementBudget)].filter(Boolean).join(' · ');
}
function preferenceEvidence(house:House,key:Priority,month:ReturnType<typeof selectionMonthly>,prefs:SearchPreferences):PreferenceEvidence {
  const sleepPeriod=periodAtHour(Number(prefs.sleepTime.slice(0,2)));
  const action=key==='quiet'?'在'+periodLabels[sleepPeriod]+'的卧室关窗静听，留意共墙与排水声。':revisitActions[key];
  if (key==='cost') return {key,score:month.complete?-month.total:undefined,context:'monthly',action,
    text:month.complete?'预计月支出 ¥'+formatNumber(month.total):'月支出待补全',
    references:['房屋费用 · '+(month.known?'已知 ¥'+formatNumber(month.total):'尚未填写')+(month.missing.length?' · 缺 '+month.missing.join('、'):''),
      ...month.references]};
  const living=house.livingExperience;
  const rows=(living?.observations ?? []).filter(row=>row.dimension===key);
  if (key==='commute') return {key,score:living?.commuteMinutes===undefined?undefined:-living.commuteMinutes,context:'one-way',action,
    text:living?.commuteMinutes===undefined?'门到门时间未记':'单程 '+living.commuteMinutes+' 分钟',references:[...(living?.commuteMinutes===undefined?[]:['单房生活档案 · 门到门单程通勤']),...rows.map(observationRef)]};
  const relevant=rows.filter(row=>row.source==='observed' && row.period!=='unknown' &&
    (key!=='quiet' || (row.period===sleepPeriod && /卧室|卧房|主卧|次卧|床|睡/.test(row.room))) &&
    (key!=='light' || row.period!=='night'));
  const values=new Set(relevant.map(row=>row.effect));
  const single=values.size===1?relevant[0].effect:undefined;
  const score=single==='positive'?1:single==='negative'?-1:undefined;
  const contexts=new Set(relevant.map(row=>JSON.stringify([row.period,row.room.trim(),row.window??'',row.conditions?.trim()??''])));
  let text = rows.length?'缺少可比较的实地观察':'未记录';
  if (score!==undefined) text=key==='quiet'?periodLabels[sleepPeriod]+'卧室观察':'已记时段的观察';
  if (score!==undefined) text+=' · '+(score>0?'符合期待':'有影响');
  if (single==='neutral') text='本人已观察，感受暂不判断';
  if (values.size>1) text='同一关注项的现场感受有差异';
  const latest=relevant.length ? relevant.reduce((a,b)=>Date.parse(a.observedAt)>Date.parse(b.observedAt)?a:b) : undefined;
  return {key,score,text,context:[...contexts].sort().join('|'),action,references:rows.map(observationRef),basis:latest && observationRef(latest)};
}
export function assessCandidate(house:House,prefs:SearchPreferences,facts?:SelectionFacts) {
  const risks=riskChecks(house,facts);
  const limits:DecisionCheck[]=[];
  const month=selectionMonthly(house);
  const living=house.livingExperience;
  if (prefs.maxMonthlyCost!==undefined) {
    const over=month.total>prefs.maxMonthlyCost && !month.rentUncertain;
    limits.push({label:'月支出上限 ¥'+formatNumber(prefs.maxMonthlyCost),state:over?'fail':month.complete?'pass':'unknown',
      detail:(month.known?'已知 ¥'+formatNumber(month.total):'待填月支出')+(month.missing.length?' · 缺 '+month.missing.join('、'):''),
      source:['本房费用 · 月租、物业、宽带和水电',...month.references].join(' ／ '),action:revisitActions.cost});
  }
  if (prefs.maxCommuteMinutes!==undefined) {
    const minutes=living?.commuteMinutes;
    limits.push({label:'通勤上限 '+prefs.maxCommuteMinutes+' 分钟',state:minutes===undefined?'unknown':minutes>prefs.maxCommuteMinutes?'fail':'pass',
      detail:minutes===undefined?'门到门时间未记':'门到门单程 '+minutes+' 分钟',source:'单房生活档案 · 门到门通勤',action:revisitActions.commute});
  }
  for (const [required,value,label,action] of [
    [prefs.needsPets,living?.petsAllowed,'允许养宠','问清宠物限制并留存答复。'],
    [prefs.needsPrivateBathroom,living?.privateBathroom,'独立卫生间','现场核对卫生间的位置与独用范围。'],
  ] as const) {
    if (required) limits.push({label,state:value===undefined?'unknown':value?'pass':'fail',detail:value===undefined?'尚未填写':value?'本房记录为是':'本房记录为否',
      source:'单房生活档案 · '+label,action});
  }
  const checks=[...risks,...limits];
  const status=checks.some(c=>c.state==='fail')?'excluded':checks.some(c=>c.state==='unknown')?'verify':'ready';
  const preferences=prefs.priorities.map(key=>preferenceEvidence(house,key as Priority,month,prefs));
  const compromises=(prefs.compromises??[]).map(key=>preferenceEvidence(house,key as Priority,month,prefs));
  const otherDimensions=new Set(living?.observations.map(row=>row.dimension));
  const otherObservations=[...otherDimensions].filter(key=>!prefs.priorities.includes(key) && !prefs.compromises?.includes(key))
    .map(key=>preferenceEvidence(house,key,month,prefs));
  return {house,status,risks,limits,month,preferences,compromises,otherObservations} as const;
}
export type CandidateAssessment=ReturnType<typeof assessCandidate>;

function dominates(left:CandidateAssessment,right:CandidateAssessment) {
  let better=false;
  for(let i=0;i<left.preferences.length;i++){
    const a=left.preferences[i], b=right.preferences[i];
    if(a.score===undefined || b.score===undefined || a.context!==b.context || a.score<b.score) return false;
    if(a.score>b.score) better=true;
  }
  return better;
}
function tradeoffNotes(candidates:CandidateAssessment[],keys:string[]):string[] {
  const eligible=candidates.filter(c=>c.status!=='excluded');
  if (eligible.length<2) return [];
  const lines:string[]=[];
  for (const [i,topic] of keys.entries()) {
    const known=eligible.filter(c=>c.preferences[i].score!==undefined);
    const missing=eligible.filter(c=>c.preferences[i].score===undefined);
    const label=priorityLabels[topic as Priority];
    if (topic==='cost' || topic==='commute') {
      const ordered=[...known].sort((a,b)=>b.preferences[i].score!-a.preferences[i].score!);
      if(ordered.length>=2) {
        const best=ordered[0],last=ordered.at(-1)!;
        const delta=best.preferences[i].score!-last.preferences[i].score!;
        if(delta>0) lines.push(best.house.name+' 比 '+last.house.name+(topic==='cost'?'每月少花 ':'单程少花 ')+formatNumber(delta)+(topic==='cost'?' 元。':' 分钟。'));
        else lines.push(label+' · 已有可比记录的 '+known.length+' 套数值相同。');
      }
    } else {
      const positive=known.filter(c=>c.preferences[i].score!>0);
      const negative=known.filter(c=>c.preferences[i].score!<0);
      if(positive.length) lines.push(label+' · '+positive.map(c=>c.house.name).join('、')+'在已记时段符合期待。');
      if(negative.length) lines.push(label+' · '+negative.map(c=>c.house.name).join('、')+'记下了影响生活的问题。');
    }
    if(missing.length) lines.push(label+'仍待核实 · '+missing.map(c=>c.house.name).join('、')+'。');
  }
  return lines;
}
export function compareCandidates(houses:House[],prefs:SearchPreferences,factsByHouse:Record<string,SelectionFacts>={}) {
  const candidates=houses.map(house=>assessCandidate(house,prefs,factsByHouse[house.id]));
  const ready=candidates.filter(c=>c.status==='ready');
  const frontier=ready.filter(c=>!ready.some(other=>other!==c && dominates(other,c)));
  const pending=candidates.some(c=>c.status==='verify' || (c.status==='ready' && c.preferences.some(p=>p.score===undefined)));
  const outcome=!candidates.length?'empty':candidates.every(c=>c.status==='excluded')?'keep-looking':pending?'verify':'revisit';
  const eligible=candidates.filter(c=>c.status!=='excluded');
  const covered=eligible.filter(c=>c.preferences.length && c.preferences.every(p=>p.score!==undefined));
  const reviewVisits=covered.filter(c=>!covered.some(other=>other!==c && dominates(other,c))).flatMap(c=>{
    const supporting=c.preferences.find(p=>p.key!=='cost' && p.key!=='commute' && p.score!>0)
      ?? c.preferences.find(p=>p.key==='cost' || p.key==='commute');
    if(!supporting) return [];
    const pending=[...c.risks,...c.limits].filter(check=>check.state==='unknown');
    return [{house:c.house,reason:priorityLabels[supporting.key]+' · '+supporting.text,
      source:supporting.basis??supporting.references[0],
      pending:pending.length?pending[0].label+(pending.length>1?'等 '+pending.length+' 项':''):undefined}];
  });
  const reviewGaps=eligible.flatMap(c=>{
    const missing=c.preferences.find(p=>p.score===undefined);
    return missing?[{house:c.house,topic:priorityLabels[missing.key],action:missing.action}]:[];
  });
  return {candidates,frontier,outcome,tradeoffNotes:tradeoffNotes(candidates,prefs.priorities),reviewVisits,reviewGaps} as const;
}

// Signed values describe moving from A to B. Rent and time are intentionally independent.
export function commuteTradeoff(rentA:number|undefined,rentB:number|undefined,minutesA:number|undefined,minutesB:number|undefined,workDays:number) {
  const rentDelta=rentA===undefined || rentB===undefined?undefined:Math.round((rentB-rentA)*100)/100;
  const hoursSaved=minutesA===undefined || minutesB===undefined?undefined:(minutesA-minutesB)*2*workDays/60;
  const daysSavedYear=hoursSaved===undefined?undefined:hoursSaved*12/24;
  const extraRentPerHour=hoursSaved!==undefined && hoursSaved>0 && rentDelta!==undefined && rentDelta>0?rentDelta/hoursSaved:undefined;
  return {rentDelta,hoursSaved,daysSavedYear,extraRentPerHour};
}
