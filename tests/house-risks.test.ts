import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHouse, deleteHouse, getHouseDeletionSummary, loadView } from '../src/store.ts';
import { saveHouseRiskBook, saveHouseLedger } from '../src/platform/house-records.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

test('单房核验资料与账目独立写入，幂等重试且不能复活已删除房屋', async () => {
  await createHouse('a','va','甲');
  await createHouse('b','vb','乙');
  const old = await getHouseDeletionSummary('a');
  const book = {tags: [], events: []};
  const ledger = {events: []};
  await Promise.all([saveHouseRiskBook('a', book, undefined), saveHouseLedger('a', ledger, undefined)]);
  await saveHouseRiskBook('a', book, undefined);
  assert.deepEqual((await loadView('a')).house?.rentalLedger, ledger);
  assert.equal((await loadView('b')).house?.riskBook, undefined);
  await assert.rejects(deleteHouse('a', old));
  await deleteHouse('a', await getHouseDeletionSummary('a'));
  await assert.rejects(saveHouseLedger('a', ledger, undefined));
});

test('引文和凭据归属逐房验证，旧标签页不能覆盖记录，恢复后保留时间线和可选报告', async () => {
  const { catalogVersion } = await import('../src/core/risk-book.ts');
  const { createContract, saveFinding } = await import('../src/store.ts');
  const { exportHouseBackup, importHouseBackup } = await import('../src/archive-transfer.ts');
  const { exportEvidenceReport } = await import('../src/evidence-report.ts');
  await createHouse('a','va','甲');
  await createHouse('b','vb','乙');
  await createContract('a','contract-a',{source:'paste',scope:'full',segments:[{id:'p',text:'维修由房东负责。'}]});
  await saveFinding({ id:'f',houseId:'a',visitId:'va',checkId:'va/0',kind:'现场观察',body:'已见授权页',speaker:'' },0);
  const proof = {kind:'finding' as const,id:'f',label:'已见授权页'};
  const quote = {versionId:'contract-a',segmentId:'p',start:0,end:7,text:'维修由房东负责'};
  const event = {id:'e',at:1,stage:'SIGN' as const,ruleId:'SIGN-01',status:'待核实' as const,
    fact:'<事实>',material:'授权页',proof,quote,catalogVersion};
  const book = {tags:[],events:[event]};
  const deposit = {id:'d',kind:'depositPaid' as const,enteredAt:1,on:'2026-12-02',source:'<回单>',cents:250000,proof};
  const ledger = {events:[deposit]};
  await assert.rejects(saveHouseRiskBook('b',book));
  await assert.rejects(saveHouseLedger('b',ledger));
  await saveHouseRiskBook('a',book);
  await saveHouseLedger('a',ledger);
  await assert.rejects(saveHouseRiskBook('a',{tags:[],events:[]},book));
  await assert.rejects(saveHouseLedger('a',{events:[]},ledger));
  const updated = {...book,events:[event,{...event,id:'e2',fact:'已见补充约定',status:'已处理' as const}]};
  await saveHouseRiskBook('a',updated,book);
  await assert.rejects(saveHouseRiskBook('a',book,book),{name:'ConflictError'});
  const backup = await exportHouseBackup('a');
  globalThis.indexedDB = new IDBFactory();
  const damaged = JSON.parse(await backup.text());
  damaged.data.house.riskBook.events[0].proof.id = 'other';
  await assert.rejects(importHouseBackup(new Blob([JSON.stringify(damaged)])),/凭证/);
  assert.equal((await loadView()).houses.length,0);
  await importHouseBackup(backup);
  const restored = (await loadView('a')).house;
  assert.deepEqual(restored?.riskBook,updated);
  assert.deepEqual(restored?.rentalLedger,ledger);
  const selections = {visits:false,photos:false,contracts:false,todos:false,fullText:false};
  const risk = await (await exportEvidenceReport('a',{...selections,risks:true})).text();
  assert.match(risk,/&lt;事实&gt;/);
  assert.match(risk,/合同 V1/);
  assert.doesNotMatch(risk,/&lt;回单&gt;/);
  const cash = await (await exportEvidenceReport('a',{...selections,ledger:true})).text();
  assert.match(cash,/&lt;回单&gt;/);
  assert.doesNotMatch(cash,/&lt;事实&gt;/);
});

test('新档案启用后旧版 v7 页面无法用旧字段覆盖照片原件与核验资料', async () => {
  await createHouse('a','va','原有房屋');
  const {openDB} = await import('idb');
  await assert.rejects(async () => {
    const old = await openDB('jujian-viewing',7);
    old.close();
  }, {name:'VersionError'});
  assert.equal((await loadView('a')).house?.name,'原有房屋');
});

test('新关联拒绝已变更的现场凭据，旧引证随原修订保留并可恢复', async () => {
  const {saveFinding} = await import('../src/store.ts');
  const {catalogVersion} = await import('../src/core/risk-book.ts');
  const {exportHouseBackup, importHouseBackup} = await import('../src/archive-transfer.ts');
  await createHouse('a','v','甲');
  const finding = {id:'f', houseId:'a', visitId:'v', checkId:'v/0', kind:'现场观察' as const, speaker:'',body:'回单'};
  await saveFinding(finding,0);
  const proof = {kind:'finding' as const,id:'f',label:'回单',revision:1};
  const event = {id:'r',ruleId:'SIGN-01',stage:'SIGN' as const,status:'待核实' as const,fact:'有回单',material:'',at:1,catalogVersion,proof};
  const book = {tags:[],events:[event]};
  await saveHouseRiskBook('a',book);
  await saveFinding({...finding, body:'换了一张水表照片'},1);
  await assert.rejects(saveHouseRiskBook('a',{tags:[],events:[event,{...event,id:'r2'}]},book),/更新/);
  const backup = await exportHouseBackup('a');
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(backup);
  assert.equal((await loadView('a')).house?.riskBook?.events[0].proof?.revision,1);
});
