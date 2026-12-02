import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  appendRiskEvent, bookForHouse, catalogVersion, followUpRules, paymentChecks, paymentQuestions,
  rankedRules, riskBookReferencesValid, riskBookReport, riskCatalog, ruleStatus, validRiskBook,
  visibleSources, type RiskBook, type RiskEvent,
} from '../src/core/risk-book.ts';

const blank: RiskBook = { tags: [], events: [] };
const receipt: RiskEvent = {
  id: 'first', ruleId: 'FIND-07', stage: 'VIEW', at: 100, status: '待核实',
  fact: '对方说已获房东同意，现场没看到授权期限', material: '聊天 12 月 2 日', nextStage: 'SIGN', catalogVersion,
};

test('91 个稳定编号、六阶段、出处可追溯，地方材料按地区和期限展示', () => {
  assert.equal(new Set(riskCatalog.map(r => r.id)).size, 91);
  assert.deepEqual(['FIND','VIEW','SIGN','MOVE','LIVE','EXIT'].map(stage => riskCatalog.filter(r => r.stage === stage).length), [12,32,20,9,9,9]);
  for (const rule of riskCatalog) {
    assert.ok(rule.sources.length);
    assert.ok(rule.sources.every(source => !!source.title && !!source.kind && !!source.scope));
  }
  const rule = riskCatalog.find(r => r.id === 'FIND-11')!;
  assert.ok(!visibleSources(rule, '北京', '2026-12-02').some(s => s.id === 'SZ'));
  assert.ok(visibleSources(rule, '深圳南山', '2026-12-02').some(s => s.id === 'SZ'));
  assert.ok(!visibleSources(rule, '深圳', '2027-06-12').some(s => s.id === 'SZ'));
  const clause = riskCatalog.find(r => r.id === 'SIGN-12')!;
  assert.equal(clause.sources.find(source => source.id === 'LAW')?.locator, '第9条');
});

test('个性化推荐可叠加房型及生活习惯，已有记录不会因更改标签消失', () => {
  const house = {guideProfile:{housingType:'合租' as const}};
  assert.deepEqual(bookForHouse(house).tags, ['合租']);
  assert.deepEqual(bookForHouse({...house, riskBook:blank}).tags, []);
  const base = rankedRules(blank, 'VIEW').map(r => r.id);
  assert.ok(!base.includes('VIEW-28'));
  const personal = rankedRules({tags:['合租','居家办公'],events:[]},'VIEW').map(r=>r.id);
  assert.ok(personal.slice(0,6).includes('VIEW-28') && personal.slice(0,6).includes('VIEW-23'));
  assert.ok(rankedRules({...blank,events:[{...receipt,ruleId:'VIEW-28'}]},'VIEW').some(r=>r.id==='VIEW-28'));
});

test('付款核对收录授权、收款、退款和房源，未知、待核实、问题都保留具体问法', () => {
  const book: RiskBook = {tags:['转租'],events:[]};
  const ids = paymentChecks(book).map(rule=>rule.id);
  for(const id of ['FIND-04','FIND-05','FIND-06','FIND-07','SIGN-01','SIGN-02']) assert.ok(ids.includes(id));
  assert.equal(ruleStatus(book,'FIND-07'),'未检查');
  assert.match(paymentQuestions(book).join(''), /转租授权/);
  assert.ok(!paymentQuestions(appendRiskEvent(book,{...receipt,status:'已核实无明显问题',nextStage:undefined})).join('').includes('转租授权'));
});

test('同一事项跨阶段保留所有人工依据，重试去重，篡改和虚构引文被拒', () => {
  const version = {id:'v1',segments:[{id:'p1',text:'正文：允许转租至年底。'}]};
  const quote = {versionId:'v1', segmentId:'p1', start:3, end:11, text:'允许转租至年底。'};
  const first = appendRiskEvent(blank, receipt);
  assert.equal(appendRiskEvent(first, {...receipt}),first);
  assert.throws(()=>appendRiskEvent(first,{...receipt, fact:'其他事实'}));
  assert.ok(followUpRules(first,'SIGN').some(r=>r.id===receipt.ruleId));
  const second = appendRiskEvent(first,{...receipt,id:'second',at:101,stage:'SIGN',status:'已核实无明显问题',material:'授权页',quote,nextStage:'MOVE'});
  assert.ok(followUpRules(second,'MOVE').some(r=>r.id===receipt.ruleId));
  const end = appendRiskEvent(second,{...receipt,id:'third',at:102,stage:'MOVE',status:'已处理',fact:'交接核对到同一份授权',material:'交割单',nextStage:undefined});
  assert.equal(end.events.length,3);
  assert.deepEqual(followUpRules(end,'EXIT'),[]);
  assert.ok(riskBookReferencesValid(end,[version]));
  assert.ok(!riskBookReferencesValid(end,[]));
  assert.ok(!riskBookReferencesValid(end,[{...version, segments:[{id:'p1',text:'授权期限不同'}]}]));
  assert.match(riskBookReport(end), /交割单/);
  assert.match(riskBookReport(end), /允许转租至年底/);
  assert.ok(!validRiskBook({tags:[],events:[{...receipt, ruleId:'FIND-00'}]}));
  assert.ok(!validRiskBook({tags:['转租','转租'],events:[]}));
  assert.ok(!validRiskBook({tags:[],events:[receipt,receipt]}));
  assert.ok(!validRiskBook({tags:[],events:[{...receipt, status:'存在问题', fact:' '}]}));
});

test('记录引用本房现场或交接的材料快照，后续阶段优先展示待跟进的同一事项',async()=>{
  const {validRiskProofs,stageTasks,riskBookSummary}=await import('../src/core/risk-book.ts');
  const proof={kind:'finding' as const,id:'note42',label:'管家说可以转租，还没看到授权'};
  const first=appendRiskEvent(blank,{...receipt,proof});
  assert.equal(stageTasks(first,'SIGN')[0].id,'FIND-07');
  assert.equal(riskBookSummary(first).critical,1);
  assert.ok(validRiskProofs(first,{findings:[{id:'note42'}],tenancyEvidence:[]}));
  assert.ok(!validRiskProofs(first,{findings:[],tenancyEvidence:[{id:'note42'}]}));
  assert.match(riskBookReport(first), /管家说可以转租/);
  const handled=appendRiskEvent(first,{...receipt,id:'resolved',status:'已处理',nextStage:undefined,proof:{kind:'handover',id:'receipt',label:'交割单原件'}});
  assert.ok(!stageTasks(handled,'MOVE').some(r=>r.id==='FIND-07'));
  assert.deepEqual(riskBookSummary(handled),{open:0,critical:0,titles:[]});
});
