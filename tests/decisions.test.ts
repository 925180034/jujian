import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { monthlyEstimate, quotedCosts, validCosts } from '../src/decision-model.ts';
import { readDecisionFacts } from '../src/decision-store.ts';
import * as store from '../src/store.ts';

beforeEach(() => {globalThis.indexedDB = new IDBFactory();});
test('费用估算仅汇总已知项目，租金含水电与未知单价分开', () => {
  assert.equal(monthlyEstimate().known,0);
  const cost = {rent:2500,property:0,broadband:0,waterRate:0,powerUnits:60,powerRate:0.587};
  assert.deepEqual(monthlyEstimate(cost),{total:2535.22,known:5,complete:true,missing:[]});
  assert.deepEqual(monthlyEstimate({...cost,powerRate:undefined}).missing,['电费']);
  for (const bad of [{rent:-1},{waterRate:NaN},{powerTariff:'猜测'},{random:0},[]]) assert.equal(validCosts(bad),false);
});
test('费用和硬伤的重试、旧页面冲突、跨房与多次复看隔离', async () => {
  await store.createHouse('a','v','青禾 1'); await store.createHouse('b','w','青禾 2');
  await store.saveDecisionCosts('a',{rent:1000}); await store.saveDecisionCosts('a',{rent:1000});
  await assert.rejects(store.saveDecisionCosts('a',{rent:1500}),{name:'ConflictError'});
  assert.equal((await store.loadView('b')).house?.decisionCosts,undefined);
  const check=(await store.loadView('a')).checks[0];
  await store.setCheckDefect(check,'水槽渗水'); await store.setCheckDefect(check,'水槽渗水');
  await assert.rejects(store.setCheckDefect(check,'改写'),{name:'ConflictError'});
  await store.finishVisit('a','v','安排复看',[]);
  await store.startRevisit('a','v','v2');
  const old=await readDecisionFacts(['a','b']);
  assert.deepEqual(old.a.defects,['水槽渗水']); assert.deepEqual(old.b.defects,[]);
  await assert.rejects(store.setCheckDefect(check,''),{name:'ConflictError'});
  await store.setCheckDefect((await store.loadView('a')).checks[0],'');
  assert.deepEqual((await readDecisionFacts(['a'])).a.defects,[]);
});
test('横评仅计本房最新版书面依据，现场原话变更、旧版核实或口头答复仍待落实', async () => {
  await store.createHouse('a','v','桂花里'); await store.createHouse('b','x','新桥');
  const note = {id:'p', houseId:'a', visitId:'v', checkId:'v/0', kind:'对方承诺' as const, body:'房东承担费用', speaker:'房东'};
  const material = {source:'paste' as const,scope:'excerpt' as const,segments:[{id:'p1',text:'房东承担费用'}]};
  await store.saveFinding(note,0);
  await store.createContract('a','v1',material);
  const quote = {versionId:'v1',segmentId:'p1',start:0,end:6,text:'房东承担费用'};
  await store.saveContractItem('a','v1','i',{question:'费用由谁承担？',attention:'重点关注',promiseId:'p',promiseRevision:1,comparison:'文字相符',quote},0);
  const get = async()=> (await readDecisionFacts(['a','b']));
  const first=await get(); assert.equal(first.a.priority,1); assert.equal(first.b.hasContract,false); assert.equal(first.b.unwritten,0);
  await store.recordVerification('a','v1','i',{id:'e1',action:'verify',basis:'口头答复',note:'电话确认'},1);
  assert.equal((await get()).a.unwritten,1);
  await store.recordVerification('a','v1','i',{id:'e2',action:'reopen',note:''},2);
  await store.recordVerification('a','v1','i',{id:'e3',action:'verify',basis:'合同原文',note:'',quote},3);
  assert.equal((await get()).a.unwritten,0);
  await store.saveFinding({...note,body:'房东承担所有费用'},1);
  assert.equal((await get()).a.unwritten,1);
  await store.createContract('a','v2',material);
  const updated=await get(); assert.equal(updated.a.reviewed,0); assert.equal(updated.a.priority,0);
});


test('现场报价可带入，同时有两种说法或只有提问时保留空白', () => {
  const hints = quotedCosts([{body:'房东说月租2500元，物业费每月 180 租客出。宽带每月30元？电价0.6元/度。'},
    {body:'上次说月租2600元。水费3元/吨。'}]);
  assert.deepEqual(hints.map(h => [h.key,h.value]), [['property',180],['powerRate',0.6],['waterRate',3]]);
});
