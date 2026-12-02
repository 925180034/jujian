import assert from 'node:assert/strict';
import test from 'node:test';
import type { House } from '../src/model.ts';
import { catalogVersion, type RiskEvent } from '../src/core/risk-book.ts';
import { assessCandidate, compareCandidates, commuteTradeoff, defaultSearchPreferences as defaults, isSearchPreferences } from '../src/core/selection.ts';

const baseline = ['FIND-04','FIND-05','FIND-06','VIEW-01','VIEW-02','VIEW-03','SIGN-02'];
const facts = { priority: 0, defects: [], preview: '', previewKind: '现场观察' };
function event(id: string, status: RiskEvent['status'] = '已核实无明显问题'): RiskEvent {
  return {id:id+status, ruleId:id,stage:id.split('-')[0] as RiskEvent['stage'],status,fact:'现场核对留档',material:'实地记录',at:1000,catalogVersion};
}
function house(id: string, rent=2500, commuteMinutes=30): House {
  return {id,name:id,createdAt:1,visitId:id+'-visit',riskBook:{tags:[],events:baseline.map(id=>event(id))},
    decisionCosts:{rent,property:50,broadband:0,waterUnits:0,powerUnits:0},
    livingExperience:{revision:1,observations:[],commuteMinutes}};
}
test('预算按已知月支出下界否决，低于上限而缺少费用不能通过',()=>{
  const a = {...house('A'), decisionCosts:{rent:2500}};
  assert.equal(assessCandidate(a,{...defaults,maxMonthlyCost:2450},facts).status,'excluded');
  assert.equal(assessCandidate(a,{...defaults,maxMonthlyCost:2600},facts).status,'verify');
  assert.equal(assessCandidate(house('A'),{...defaults,maxMonthlyCost:2550},facts).status,'ready');
});
test('已知禁止养宠直接排除，缺独卫资料保留为待核',()=>{
  const a=house('A');
  assert.equal(assessCandidate(a,{...defaults,needsPrivateBathroom:true},facts).status,'verify');
  a.livingExperience!.petsAllowed=false;
  assert.equal(assessCandidate(a,{...defaults,needsPets:true,needsPrivateBathroom:true},facts).status,'excluded');
});
test('红线沿用本房最新记录，缺证、已标记硬伤及合同重点待问不能被正面体验抵消',()=>{
  const a=house('A');
  assert.equal(assessCandidate({...a,riskBook:undefined},defaults,facts).status,'verify');
  a.riskBook!.events.push(event('VIEW-02','存在问题'));
  assert.equal(assessCandidate(a,defaults,facts).status,'excluded');
  a.riskBook!.events.push(event('VIEW-02','已处理'));
  assert.equal(assessCandidate(a,defaults,facts).status,'ready');
  assert.equal(assessCandidate(a,defaults,{...facts,defects:['卧室在车道旁']}).status,'excluded');
  assert.equal(assessCandidate(a,defaults,{...facts,priority:1}).status,'verify');
  assert.equal(assessCandidate(a,defaults).status,'verify');
  a.riskBook!.tags.push('转租');
  assert.equal(assessCandidate(a,defaults,facts).status,'verify');
});
test('三房在时间与支出间保留两个非劣房，改变关注项可改变候选',()=>{
  const options=[house('远',2500,55),house('近',2900,25),house('贵且远',3200,60)];
  const evidence=Object.fromEntries(options.map(h=>[h.id,facts]));
  const both=compareCandidates(options,{...defaults,priorities:['commute','cost']},evidence);
  assert.equal(both.outcome,'revisit');
  assert.deepEqual(both.frontier.map(x=>x.house.id),['远','近']);
  assert.deepEqual(compareCandidates(options,{...defaults,priorities:['commute']},evidence).frontier.map(x=>x.house.id),['近']);
  assert.equal(compareCandidates(options,{...defaults,maxCommuteMinutes:20},evidence).outcome,'keep-looking');
});
test('单纯白天听感或转述不能用于睡眠安静排序，缺证阻止最终结论',()=>{
  const a=house('A'), b=house('B');
  const o={id:'1',dimension:'quiet',period:'night',room:'卧室',observedAt:'2026-12-02T21:30:00+08:00',source:'observed',effect:'positive',note:'卧室关窗安静'} as const;
  a.livingExperience!.observations.push(o);
  b.livingExperience!.observations.push({...o,id:'2',period:'noon'}, {...o,id:'3',source:'reported'});
  const result=compareCandidates([a,b],{...defaults,priorities:['quiet']},{A:facts,B:facts});
  assert.equal(result.outcome,'verify');
  assert.equal(result.candidates[1].preferences[0].score,undefined);
  assert.ok(result.candidates[1].preferences[0].references.some(source=>source.includes('卧室关窗安静')));
});
test('不同渠道或未计入的服务费不能把预算标为满足',()=>{
  const h=house('A');
  const offer={id:'f',kind:'quote',field:'service',amount:400,unit:'元/月',period:'整租期',source:'房东报价单',on:'2026-12-02',enteredAt:1000,stage:'onsite'} as const;
  h.rentalLedger={events:[offer]};
  assert.notEqual(assessCandidate(h,{...defaults,maxMonthlyCost:2600},facts).status,'ready');
  h.rentalLedger.events=[{...offer,id:'alt',field:'rent',amount:4000}];
  assert.equal(assessCandidate(h,{...defaults,maxMonthlyCost:2600},facts).status,'verify');
});
test('通勤按往返与每月到岗天数计算，未知数、无通勤和相同耗时不产生单位价格',()=>{
  assert.deepEqual(commuteTradeoff(2500,2900,55,25,22),{rentDelta:400,hoursSaved:22,daysSavedYear:11,extraRentPerHour:400/22});
  assert.deepEqual(commuteTradeoff(undefined,0,55,25,22),{rentDelta:undefined,hoursSaved:22,daysSavedYear:11,extraRentPerHour:undefined});
  assert.equal(commuteTradeoff(2500,2900,undefined,25,22).hoursSaved,undefined);
  assert.equal(commuteTradeoff(2500,2900,25,25,22).extraRentPerHour,undefined);
  assert.equal(commuteTradeoff(2500,2900,55,25,0).extraRentPerHour,undefined);
  assert.equal(commuteTradeoff(2900,2500,25,55,22).hoursSaved,-22);
});
test('偏好校验允许跳过、零到岗与取消底线，拒绝脏数据',()=>{
  assert.ok(isSearchPreferences({...defaults,workDays:0,tradeoffs:{},priorities:[]}));
  for(const patch of [{workDays:32},{wakeTime:'25:00'},{maxCommuteMinutes:-1},{revision:1.5},{priorities:['quiet','quiet']},{priorities:['unknown']},{tradeoffs:{madeUp:'A'}},{needsPets:'yes'}]) {
    assert.equal(isSearchPreferences({...defaults,...patch}),false);
  }
});
test('感受暂不判断不能当成中等，夜班作息只比较实际睡觉时段',()=>{
  const h=house('夜班');
  const obs={id:'morning',dimension:'quiet',room:'卧室',source:'observed',period:'morning',effect:'positive',note:'清早补觉时卧室很安静',observedAt:'2026-12-02T08:30:00+08:00'} as const;
  h.livingExperience!.observations.push(obs);
  assert.equal(assessCandidate(h,{...defaults,priorities:['quiet'],sleepTime:'08:00'},facts).preferences[0].score,1);
  h.livingExperience!.observations[0]={...obs,effect:'neutral'};
  assert.equal(assessCandidate(h,{...defaults,priorities:['quiet'],sleepTime:'08:00'},facts).preferences[0].score,undefined);
});
test('取舍说明指出更省钱与更省时间的对应房源及差额，未知值标出房名',()=>{
  const homes=[house('近',2900,25),house('远',2500,55),house('缺记录')];
  homes[2].decisionCosts={rent:1};
  homes[2].livingExperience!.commuteMinutes=undefined;
  const result=compareCandidates(homes,{...defaults,priorities:['commute','cost']},Object.fromEntries(homes.map(h=>[h.id,facts])));
  const lines=result.tradeoffNotes.join('\n');
  for(const expected of ['近','远','30 分钟','400 元','缺记录']) assert.ok(lines.includes(expected));
  assert.equal(result.outcome,'verify');
});
test('硬性核验待补时仍凭夜间卧室观察安排复看，下一步补查白天房的夜间，已有硬伤不能入围',()=>{
  const homes=['临街','朝院','仅白天','有硬伤'].map(id=>({...house(id),riskBook:undefined}));
  for (const [i,h] of homes.entries()) h.livingExperience!.observations.push({id:'在场',dimension:'quiet',room:'卧室',source:'observed',
    period:i===2?'noon':'night',effect:i===0?'negative':'positive',note:i===0?'床头仍听到车声':'关窗后安静',
    observedAt:'2026-12-02T22:00:00+08:00'});
  const evidence=Object.fromEntries(homes.map(h=>[h.id,h.id==='有硬伤'?{...facts,defects:['明确不能养猫']}:facts]));
  const result=compareCandidates(homes,{...defaults,priorities:['quiet']},evidence);
  assert.equal(result.outcome,'verify');
  assert.deepEqual(result.reviewVisits.map(v=>v.house.id),['朝院']);
  assert.match(result.reviewVisits[0].reason,/夜间卧室/);
  assert.match(result.reviewVisits[0].source,/关窗后安静/);
  assert.ok(result.reviewVisits[0].pending);
  assert.deepEqual(result.reviewGaps.map(g=>g.house.id),['仅白天']);
  assert.match(result.reviewGaps[0].action,/夜间/);
});
