import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { leaseProjection, monthlyEstimate, quotedCosts, rentSchedule, utilityDifference, validCosts, type DecisionCosts } from '../src/decision-model.ts';
import { exportHouseBackup, importHouseBackup } from '../src/archive-transfer.ts';
import { housingTypes, profileGuides, validGuideProfile } from '../src/playbook.ts';
import { readDecisionFacts } from '../src/decision-store.ts';
import * as store from '../src/store.ts';

beforeEach(() => {globalThis.indexedDB = new IDBFactory();});

const lease: DecisionCosts = { rent: 2500, property: 100, broadband: 0, waterUnits: 4, waterRate: 3,
  powerUnits: 90, powerRate: 0.6, deposit: 2500, prepaidMonths: 3, agencyFee: 1250, signingExtras: 0, termMonths: 12,
  referenceWaterRate: 5, referencePowerRate: 1.2, exitMonth: 6, exitClause: '第八条：提前退租赔一个月租金。',
  penaltyUnit: '个月月租', exitPenalty: 1, lostPrepayment: 0 };
test('签约现金含可退押金，住满租期和按实际条款退租均只计一次首租、中介与赔付', () => {
  const { firstRent, signing, term, early, difference } = leaseProjection(lease);
  assert.equal(firstRent, 7500);
  assert.deepEqual(signing, { known: 4, complete: true, total: 11250, missing: [] });
  assert.equal(term.complete, true); assert.equal(term.total, 33242);
  assert.equal(early.complete, true); assert.equal(early.total, 19746);
  assert.equal(difference.total, -62); assert.equal(difference.complete, true);
  const fixed = leaseProjection({ ...lease, exitPenalty: 800, penaltyUnit: '元', lostPrepayment: 200 });
  assert.equal(fixed.early.total, 18246);
  assert.equal(leaseProjection({ ...lease, deposit: 6000, prepaidMonths: 6 }).term.total, term.total);
  assert.equal(leaseProjection({ ...lease, exitClause: undefined }).early.complete, false);
  assert.equal(leaseProjection({ ...lease, exitPenalty: undefined }).early.complete, false);
  assert.equal(leaseProjection({ ...lease, deposit: undefined }).signing.complete, false);
  assert.equal(leaseProjection({ ...lease, termMonths: undefined }).term.complete, false);
  assert.equal(leaseProjection({ ...lease, waterRate: undefined }).difference.complete, false);
  assert.equal(utilityDifference(lease, {waterRate:5, powerRate:1.2}, lease).total, 62);
  assert.deepEqual(leaseProjection().early.known, 0);
  for (const bad of [{termMonths: 0}, {prepaidMonths: 1.5}, {exitMonth: 12,termMonths: 12},
    {prepaidMonths: 6,termMonths: 3}, {penaltyUnit:'年'}, {exitClause:' '}]) assert.equal(validCosts(bad), false);
  assert.equal(validCosts({ exitPenalty: 0, exitMonth: 0 }), true);
  assert.deepEqual(rentSchedule({ rent: 2500, termMonths: 5, prepaidMonths: 3 }), [
    { firstMonth: 1, lastMonth: 3, rent: 7500 }, { firstMonth: 4, lastMonth: 5, rent: 5000 },
  ]);
});
test('不同房源类型和地区获取相应现场与签约问法，跳过选填保留四项通用检查', () => {
  assert.deepEqual(profileGuides(), []);
  for (const housingType of housingTypes) assert.ok(profileGuides({ housingType }).some(g => g.action && g.question));
  assert.ok(profileGuides({ housingType: '转租' }, '租金与额外费用').some(g => g.question.includes('书面依据')));
  assert.ok(profileGuides({ area: '北京朝阳' }, '家电与维修').some(g => g.title.includes('采暖')));
  assert.equal(profileGuides({ area: '北京朝阳', heating: false }, '家电与维修').length, 0);
  assert.equal(profileGuides({ area: '南宁' }, '家电与维修').length, 0);
  assert.ok(profileGuides({ heating: true }, '家电与维修').length);
  for (const bad of [{ housingType: '其他' }, { area: ' ' }, { area: '长'.repeat(61) }, { heating: 1 }, { extra: 'x' }]) {
    assert.equal(validGuideProfile(bad), false);
  }
});
test('试算与房型独立写入、拒绝旧页覆盖，备份往返并在删除确认时识别变化', async () => {
  const profile = { housingType: '转租' as const, area: '北京' };
  await store.createHouse('a', 'v', '南门', profile);
  await store.createHouse('b', 'b-v', '北门');
  const before = await store.getHouseDeletionSummary('a');
  await Promise.all([store.saveDecisionCosts('a', lease), store.saveGuideProfile('a', { ...profile, heating: false }, profile)]);
  await store.saveDecisionCosts('a', lease);
  await assert.rejects(store.deleteHouse('a', before), { name: 'SourceChangedError' });
  await assert.rejects(store.saveGuideProfile('a', { housingType: '合租' }, profile), { name: 'ConflictError' });
  const onlyProfileChanged = await store.getHouseDeletionSummary('a');
  await store.saveGuideProfile('a', profile, { ...profile, heating: false });
  await assert.rejects(store.deleteHouse('a', onlyProfileChanged), { name: 'SourceChangedError' });
  assert.equal((await store.loadView('b')).house?.decisionCosts, undefined);
  const backup = await exportHouseBackup('a');
  globalThis.indexedDB = new IDBFactory();
  const broken = JSON.parse(await backup.text());
  broken.data.house.guideProfile.housingType = '未知';
  await assert.rejects(importHouseBackup(new Blob([JSON.stringify(broken)])));
  assert.deepEqual(await importHouseBackup(backup), { status: 'restored', houseId: 'a' });
  assert.equal((await importHouseBackup(backup)).status, 'existing');
  const { house } = await store.loadView('a');
  assert.deepEqual(house?.decisionCosts, lease); assert.deepEqual(house?.guideProfile, profile);
});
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
