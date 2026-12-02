import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { candidateMatches, extractListing, validCandidateSources, type CandidateSource } from '../src/core/candidate-import.ts';
import { confirmListing } from '../src/platform/candidate-import-store.ts';
import { createHouse, deleteHouse, getHouseDeletionSummary, loadView } from '../src/store.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
const source: CandidateSource = { id:'ad1', recordedAt:123, name:'桂花里 402', address:'桂花里', room:'402', channel:'贝壳找房', transcript:'月租2500', offers:[{field:'rent',amount:2500,unit:'元/月',period:'未说明'}] };
const target = {kind:'new', houseId:'h1', visitId:'v1', reviewedIds:[]} as const;

test('广告文字提取门牌、渠道及逐条报价，房号不会变成租金', () => {
  const parsed = extractListing('贝壳找房\n房源名称：桂花里 402\n小区：桂花里\n房号：402室\n首月租金 1500 元/月，次月起月租 2500 元/月\n物业费80元/月');
  assert.deepEqual([parsed.name,parsed.address,parsed.room,parsed.channel],['桂花里 402','桂花里','402','贝壳找房']);
  assert.deepEqual(parsed.offers.map(x=>[x.amount,x.period]),[[1500,'首月'],[2500,'第2个月起'],[80,'未说明']]);
  assert.equal(extractListing('地址：青年路17号\n三室一厅').room,'');
  assert.equal(extractListing('桂花里 402\n￥1,200/月').offers[0].field,undefined);
});

test('同小区不同门牌、同价不同址和相同图片的线索分开，均由人决定', () => {
  const houses = [{id:'h1',visitId:'v1',createdAt:0,name:'桂花里 402',candidateSources:[source]}];
  assert.equal(candidateMatches({...source,room:'403',name:'桂花里 403'},houses)[0].roomConflict,true);
  assert.deepEqual(candidateMatches({...source,name:'翠庭 402',address:'翠庭'},houses),[]);
  const hash = 'a'.repeat(64);
  assert.match(candidateMatches({...source,name:'新名称',address:'',room:'',imageHash:hash},[{...houses[0],candidateSources:[{...source,imageHash:hash}]}])[0].reasons.join(' '),/截图/);
  assert.equal(validCandidateSources([source,source]),false);
});

test('并发确认只建一套，重导同渠道不重复记账；不同渠道并列，已有选择和现场资料保留', async () => {
  await Promise.all([confirmListing(source,target),confirmListing(source,target)]);
  assert.equal((await loadView()).houses.length,1);
  await confirmListing({...source,id:'reupload',recordedAt:567},{kind:'existing',houseId:'h1'});
  await confirmListing({...source,id:'ad2',channel:'小红书',transcript:'月租2800',offers:[{...source.offers[0],amount:2800}]},{kind:'existing',houseId:'h1'});
  const view = await loadView('h1');
  assert.deepEqual(view.house?.candidateSources?.map(x=>x.channel),['贝壳找房','小红书']);
  assert.deepEqual(view.house?.rentalLedger?.events.map(e=>e.kind==='quote' && e.amount),[2500,2800]);
  assert.equal(view.house?.decisionCosts?.rent,2500);
  assert.equal(view.checks.length,4);
  await createHouse('other','other-visit','另一套房');
  await assert.rejects(confirmListing(source,{kind:'existing',houseId:'other'}));
  assert.equal((await loadView('other')).house?.candidateSources,undefined);
});

test('新出现的疑似重复需再看；明确选为不同套可建档；被删除房源与坏数据不会产生半份档案', async () => {
  await confirmListing(source,target);
  const other = {...source,id:'ad3',room:'403',name:'桂花里 403'};
  const newTarget = {kind:'new',houseId:'h2',visitId:'v2',reviewedIds:[]} as const;
  await assert.rejects(confirmListing(other,newTarget),/重新|核对/);
  await confirmListing(other,{...newTarget,reviewedIds:['h1']});
  assert.equal((await loadView()).houses.length,2);
  await deleteHouse('h1',await getHouseDeletionSummary('h1'));
  await assert.rejects(confirmListing(source,target));
  await assert.rejects(confirmListing({...source,id:'ad4',offers:[{...source.offers[0],amount:-3}]},{...newTarget,houseId:'h3'}));
  assert.equal((await loadView()).houses.length,1);
});

test('换设备恢复已核对的广告与逐笔报价，报价被修改或缺少来源明细时拒绝备份', async () => {
  const {exportHouseBackup,importHouseBackup} = await import('../src/archive-transfer.ts');
  const {validCandidateQuotes} = await import('../src/core/candidate-import.ts');
  await confirmListing(source,target);
  const backup = await exportHouseBackup('h1');
  globalThis.indexedDB = new IDBFactory();
  assert.equal((await importHouseBackup(backup)).status,'restored');
  const house = (await loadView('h1')).house!;
  assert.deepEqual(house.candidateSources,[source]);
  assert.equal(validCandidateQuotes(house),true);
  assert.equal(validCandidateQuotes({...house,rentalLedger:undefined}),false);
  const edited = JSON.parse(await backup.text());
  edited.data.house.rentalLedger.events[0].amount = 9999;
  globalThis.indexedDB = new IDBFactory();
  await assert.rejects(importHouseBackup(new Blob([JSON.stringify(edited)])),/广告来源与报价/);
  assert.equal((await loadView()).houses.length,0);
});

test('新建事务中写报价失败会连同空房和清单回滚，然后可使用同一组 ID 重试', async t=>{
  const original=IDBObjectStore.prototype.put;
  const failure=t.mock.method(IDBObjectStore.prototype,'put',function(value,...args) {
    if (value?.candidateSources) throw new DOMException('本机空间不足','QuotaExceededError');
    return original.call(this,value,...args);
  });
  await assert.rejects(confirmListing(source,target),{name:'QuotaExceededError'});
  assert.equal((await loadView()).houses.length,0);
  failure.mock.restore();
  await confirmListing(source,target);
  assert.equal((await loadView('h1')).house?.rentalLedger?.events.length,1);
});
