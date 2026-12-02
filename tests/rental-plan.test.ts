import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from 'idb';
import * as store from '../src/store.ts';
import { handoverRows } from '../src/handover.ts';
import { journeyAction } from '../src/rental-journey.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

const layout = { version: 1 as const, time: 17, positions: {
  bed: { x: 26, y: 35, r: 0 }, wardrobe: { x: 32, y: 328, r: 0 },
  desk: { x: 288, y: 12, r: 0 }, table: { x: 372, y: 208, r: 0 },
} };

test('租房步骤和布置归属于各自房屋，重试幂等，过期写入和删除确认可识别', async () => {
  await store.createHouse('a', 'a1', '一号');
  await store.createHouse('b', 'b1', '二号');
  await store.setRentalPhase('a', 'movein', 'viewing');
  await store.setRentalPhase('a', 'movein', 'viewing');
  await assert.rejects(store.setRentalPhase('a', 'leaving', 'viewing'), { name: 'ConflictError' });
  await Promise.all([store.setRentalTask('a', 'movein', 'condition-photos', true), store.setRentalTask('a', 'movein', 'meter-readings', true)]);
  await store.setRentalTask('a', 'movein', 'condition-photos', true);
  assert.deepEqual((await store.loadRoomLayoutHouse('a')).rentalTasks, { 'movein/condition-photos': true, 'movein/meter-readings': true });
  await assert.rejects(store.setRentalTask('a', 'leaving', 'final-meter', true), { name: 'ConflictError' });
  await store.setRentalPhase('a', 'prepare', 'movein');
  const before = await store.getHouseDeletionSummary('a');
  const budget = { rent: 2300, deposit: 2000, extras: 600 };
  await Promise.all([store.setRentalBudget('a', budget, undefined), store.saveRoomLayout('a', 'reading', layout, null)]);
  await store.saveRoomLayout('a', 'reading', layout, null);
  await assert.rejects(store.saveRoomLayout('a', 'reading', { ...layout, time: 17, positions: { ...layout.positions, desk: { x: 290, y: 12, r: 0 } } }, 17));
  await assert.rejects(store.saveRoomLayout('a', 'reading', { ...layout, time: 18 }, null), { name: 'ConflictError' });
  await assert.rejects(store.setRentalBudget('a', { ...budget, rent: 2100 }, undefined), { name: 'ConflictError' });
  assert.deepEqual((await store.loadRoomLayoutHouse('a')).rentalBudget, budget);
  assert.deepEqual((await store.loadRoomLayoutHouse('a')).roomLayouts?.reading, layout);
  assert.equal((await store.loadRoomLayoutHouse('b')).roomLayouts, undefined);
  await assert.rejects(store.deleteHouse('a', before), { name: 'SourceChangedError' });
  await store.deleteHouse('a', await store.getHouseDeletionSummary('a'));
  await assert.rejects(store.saveRoomLayout('a', 'flow', layout, null));
  await assert.rejects(store.setRentalPhase('a', 'prepare', 'viewing'));
});

test('只有本房最新版本的未核实问题会阻止推进，询问和加入待办均不算核实', async () => {
  const input = { source: 'paste' as const, scope: 'full' as const, segments: [{ id: 'p', text: '维修由双方协商。' }] };
  const question = { attention: '需要确认' as const, category: '维修责任' as const, question: '谁付维修费？' };
  await store.createHouse('a', 'visit', '一号');
  await store.createContract('a', 'c1', input);
  const writes = await Promise.allSettled([
    store.saveContractItem('a', 'c1', 'q', question, 0),
    store.setRentalPhase('a', 'living', 'viewing'),
  ]);
  assert.equal(writes[0].status, 'fulfilled');
  assert.equal(writes[1].status, 'rejected');
  await store.addContractTodo('a', 'c1', 'q', 1);
  await store.recordContractReply('a', 'c1', 'q', 'reply', '口头说会维修', 1);
  for (const phase of ['movein', 'living', 'leaving'] as const) {
    await assert.rejects(store.setRentalPhase('a', phase, 'viewing'), /核实/);
  }
  await store.createHouse('b', 'b1', '二号');
  await store.setRentalPhase('b', 'movein', 'viewing');
  await store.recordVerification('a', 'c1', 'q', {
    id: 'verify', action: 'verify', basis: '补充约定', note: '房东承担维修费',
  }, 1);
  await store.setRentalPhase('a', 'movein', 'viewing');
  await store.recordVerification('a', 'c1', 'q', { id: 'open', action: 'reopen', note: '' }, 2);
  await assert.rejects(store.setRentalPhase('a', 'living', 'movein'), /核实/);
  await store.createContract('a', 'c2', input);
  await store.setRentalPhase('a', 'living', 'movein');
  assert.equal((await store.loadView('a')).house?.stage, '正在居住');
});

test('离场预约按本地时间隔离到一套房，重试核对时间和来源，换阶段不会覆盖到访快照', async () => {
  const appointment = '2028-02-29T00:05';
  await store.createHouse('a', 'a1', '一号');
  await store.createHouse('b', 'b1', '二号');
  await assert.rejects(store.finishVisit('a', 'a1', '安排复看', [], '2026-02-30T09:00'));
  await assert.rejects(store.finishVisit('a', 'a1', '继续谈', [], appointment));
  await store.finishVisit('a', 'a1', '安排复看', [], appointment);
  await store.finishVisit('a', 'a1', '安排复看', [], appointment);
  await assert.rejects(store.finishVisit('a', 'a1', '安排复看', []), { name: 'ConflictError' });
  assert.equal((await store.loadView('a')).house?.revisitAt, appointment);
  assert.equal((await store.loadView('b')).house?.revisitAt, undefined);
  const deletion = await store.getHouseDeletionSummary('a');
  const rescheduled = '2028-03-02T10:00';
  await store.setRevisitAppointment('a', 'a1', rescheduled, appointment);
  await assert.rejects(store.setRevisitAppointment('a', 'a1', undefined, appointment), { name: 'ConflictError' });
  await assert.rejects(store.deleteHouse('a', deletion), { name: 'SourceChangedError' });
  await assert.rejects(store.setRentalPhase('a', 'living', '看房中'), { name: 'ConflictError' });
  await store.startRevisit('a', 'a1', 'a2');
  await assert.rejects(store.setRevisitAppointment('a', 'a1', appointment, rescheduled), { name: 'ConflictError' });
  const next = await store.loadView('a');
  assert.equal(next.house?.revisitAt, undefined);
  assert.equal(next.visits[0].visit.revisitAt, appointment);
  await store.finishVisit('a', 'a2', '放弃此房', []);
  await assert.rejects(store.setRentalPhase('a', 'living', 'viewing'));
  await store.restoreHouse('a', 'a2');
  assert.equal((await store.loadView('a')).house?.stage, '待复看');
});

test('入住时按现场承诺的原话与修订验收，另一房、观察和日常维修责任不会进入交接清单', async () => {
  await store.createHouse('a', 'a1', '一号');
  await store.createHouse('b', 'b1', '二号');
  const promise = { id: 'source', houseId: 'a', visitId: 'a1', checkId: 'a1/0', kind: '对方承诺' as const,
    speaker: '房东', body: '房东说入住前会修好这里的空调。' };
  await store.saveFinding(promise, 0);
  await store.saveFinding({ ...promise, id: 'observation', kind: '现场观察' }, 0);
  await store.saveFinding({ ...promise, id: 'routine', body: '以后空调自然损坏由房东维修。' }, 0);
  await store.saveFinding({ ...promise, id: 'after', body: '入住后出问题可以联系房东。' }, 0);
  await store.createContract('a', 'v1', { source: 'paste', scope: 'full', segments: [{ id: 'p', text: '双方当面交接。' }] });
  await store.setRentalPhase('a', 'movein', 'viewing');
  const before = await store.loadView('a');
  const first = handoverRows(before.house!, before.visits);
  assert.deepEqual(first.map(row => [row.body, row.sourceRevision, row.accepted]), [[promise.body, 1, false]]);
  const deletion = await store.getHouseDeletionSummary('a');
  await assert.rejects(store.setHandoverAccepted('b', 'source', 1, true, 0));
  await store.setHandoverAccepted('a', 'source', 1, true, 0);
  await store.setHandoverAccepted('a', 'source', 1, true, 0);
  await assert.rejects(store.deleteHouse('a', deletion), { name: 'SourceChangedError' });
  await store.saveFinding({ ...promise, body: '交付前师傅会来保洁。' }, 1);
  await assert.rejects(store.setHandoverAccepted('a', 'source', 1, false, 1));
  const changed = await store.loadView('a');
  assert.equal(changed.contractItems.length, 0);
  const rows = handoverRows(changed.house!, changed.visits);
  assert.deepEqual(rows.map(row => [row.sourceRevision, row.accepted, row.historical]), [[2, false, false], [1, true, true]]);
  assert.equal(rows[1].body, promise.body);
  assert.equal(rows[1].speaker, '房东');
  assert.equal(rows[1].checkTitle, before.checks[0].title);
  assert.equal((await store.loadView('b')).house?.handoverReceipts, undefined);
});

test('旧双字段合并成唯一阶段并落盘，放弃决定、人工选择及到访资料完整保留', async () => {
  const cases = [
    ['a', '已放弃', 'living', '已放弃'], ['b', '待复看', 'viewing', '待复看'],
    ['c', '看房中', 'movein', '刚刚入住'], ['d', '谈判签约', 'viewing', '谈判签约'],
  ];
  const db = await openDB('jujian-viewing', 1, { upgrade(old) {
    old.createObjectStore('houses', { keyPath: 'id' });
    old.createObjectStore('visits', { keyPath: 'id' });
    old.createObjectStore('checks', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
    old.createObjectStore('findings', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
    old.createObjectStore('locations');
  } });
  // The v2–v5 upgrades only added stores and indexes. These are the house records written by v5.
  for (const [id, stage, rentalPhase] of cases) {
    await db.put('houses', { id, visitId: id + '-v', name: id, createdAt: 100, stage, rentalPhase, rentalBudget: { rent: 10, deposit: 1, extras: 0 } });
    await db.put('visits', { id: id + '-v', houseId: id, createdAt: 100 });
  }
  db.close();
  const migrated = await store.openViewingDatabase();
  for (const [id, , , stage] of cases) {
    const house = await migrated.get('houses', id);
    assert.equal(house?.stage, stage);
    assert.equal('rentalPhase' in house!, false);
    assert.deepEqual(house?.rentalBudget, { rent: 10, deposit: 1, extras: 0 });
    assert.equal((await migrated.get('visits', id + '-v'))?.houseId, id);
  }
  migrated.close();
});

test('下一步跟随离场决定、当前合同版本和本房预约', async () => {
  await store.createHouse('a', 'a1', '一号');
  let view = await store.loadView('a');
  assert.equal(journeyAction(view.house!, view).destination, 'visit');
  await store.finishVisit('a', 'a1', '安排复看', [], '2028-01-02T00:30');
  view = await store.loadView('a');
  assert.equal(journeyAction(view.house!, view).destination, 'todos');
  assert.match(journeyAction(view.house!, view).detail, /2028年1月2日 00:30/);
  await store.setRentalPhase('a', 'signing', '待复看');
  await store.createContract('a', 'v1', { source: 'paste', scope: 'full', segments: [{ id: 'p', text: '押金线下退。' }] });
  await store.saveContractItem('a', 'v1', 'i1', { attention: '需要确认', category: '租金押金', question: '何时退押金？' }, 0);
  view = await store.loadView('a');
  assert.equal(journeyAction(view.house!, view).destination, 'contracts');
  assert.match(journeyAction(view.house!, view).detail, /V1.*1 项待核实/);
  await store.setRentalPhase('a', 'viewing', '谈判签约');
  view = await store.loadView('a');
  assert.equal(view.house?.stage, '待复看');
  assert.equal(view.house?.revisitAt, undefined);
});

test('登记实际入住会保留当时待核实问题，旧版本的知悉记录不能用于新版本', async () => {
  await store.createHouse('a', 'visit', '一号');
  const input = { source: 'paste' as const, scope: 'full' as const, segments: [{ id: 'p', text: '双方协商。' }] };
  await store.createContract('a', 'c1', input);
  const question = { attention: '重点关注' as const, category: '维修责任' as const, question: '由谁承担？' };
  await store.saveContractItem('a', 'c1', 'q1', question, 0);
  const { pendingReview } = await import('../src/rental-journey.ts');
  const acknowledgement = pendingReview((await store.loadView('a')).contractItems, 'c1');
  await store.createContract('a', 'c2', input);
  await store.saveContractItem('a', 'c2', 'q2', question, 0);
  await assert.rejects(store.setRentalPhase('a', 'movein', 'viewing', acknowledgement));
  const latest = pendingReview((await store.loadView('a')).contractItems, 'c2');
  await store.setRentalPhase('a', 'movein', 'viewing', latest);
  await store.setRentalPhase('a', 'movein', 'viewing', latest);
  const saved = await store.loadView('a');
  assert.equal(saved.house?.stage, '刚刚入住');
  assert.deepEqual(saved.house?.phaseAcknowledgements?.map(row => row.review), [latest]);
  assert.equal(saved.contractItems.find(row => row.id === 'q2')?.verified, false);
});

test('只有一般信息提示时可以直接登记入住', async () => {
  await store.createHouse('a', 'visit', '一号');
  await store.createContract('a', 'c1', { source: 'paste', scope: 'full', segments: [{ id: 'p', text: '留存合同。' }] });
  await store.saveContractItem('a', 'c1', 'q', { attention: '信息提示', category: '维修责任', question: '保留条款原文。' }, 0);
  await store.setRentalPhase('a', 'movein', 'viewing');
  assert.equal((await store.loadView('a')).house?.stage, '刚刚入住');
});
