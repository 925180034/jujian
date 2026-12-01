import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as store from '../src/store.ts';
import type { AnalysisSources } from '../src/analysis-model.ts';
import type { ContractInput } from '../src/contract-model.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

async function addHouseRecords(houseId: string) {
  const visitId = 'visit-' + houseId;
  const versionId = 'v1-' + houseId;
  const itemId = 'item-' + houseId;
  await store.createHouse(houseId, visitId, '小区' + houseId);
  const finding = {
    id: 'finding-' + houseId, houseId, visitId, checkId: visitId + '/0', kind: '对方承诺' as const,
    body: '七日内维修' + houseId, speaker: '房东', photo: new Blob(['照片' + houseId]),
  };
  await store.saveFinding(finding, 0);
  const pdf: ContractInput = {
    source: 'pdf', scope: 'full', originalFile: new Blob(['原件' + houseId]), pageCount: 1,
    segments: [{ id: 's1', page: 1, text: '承担维修费。' }, { id: 's2', page: 1, text: '七日内修好。' }],
  };
  await store.createContract(houseId, versionId, pdf);
  await store.saveContractItem(houseId, versionId, itemId, {
    category: '维修责任', attention: '需要确认', question: '谁承担维修费？',
    quote: { versionId, segmentId: 's1', start: 0, end: 5, text: '承担维修费' },
  }, 0);
  await store.addContractTodo(houseId, versionId, itemId, 1);
  await store.recordContractReply(houseId, versionId, itemId, 'reply', '房东先垫付', 1);
  await store.recordVerification(houseId, versionId, itemId, {
    id: 'evidence', action: 'verify', basis: '口头答复', note: '已电话核实',
  }, 1);
  const sources: AnalysisSources = { houseId, versionId, scope: 'excerpt', promises: [], segmentIds: ['s1'] };
  const requestId = await store.beginAnalysis(sources, 'hash', 'attempt');
  return { visitId, finding, pdf, sources, requestId };
}

test('确认显示全房历史数量；同时删除两次后，底层各表只剩另一房及其完整附件和核实依据', async () => {
  const { visitId } = await addHouseRecords('a');
  await store.finishVisit('a', visitId, '安排复看', [{ id: visitId + '/0', kind: 'check', revision: 1 }]);
  await store.startRevisit('a', visitId, 'new-a');
  await store.createContract('a', 'v2-a', { source: 'paste', scope: 'full', segments: [{ id: 's3', text: '新版' }] });
  await addHouseRecords('a-long');
  const before = await store.loadView('a-long');
  const preview = await store.getHouseDeletionSummary('a');
  const { houseId, snapshot, ...counts } = preview;
  assert.equal(houseId, 'a');
  assert.equal(typeof snapshot, 'string');
  assert.deepEqual(counts, { visits: 2, checks: 8, findings: 1, photos: 1, handoverEntries: 0, contracts: 2, segments: 3, analyses: 1, contractItems: 1, todos: 2, rentalPlans: 0, layouts: 0 });
  await store.selectHouse('a');
  await Promise.all([store.deleteHouse('a', preview), store.deleteHouse('a', preview)]);
  assert.deepEqual(await store.listDeletedHouseIds(), ['a']);
  await assert.rejects(store.getHouseDeletionSummary('a'));
  const after = await store.loadView();
  assert.deepEqual(after, { ...before, houses: [before.house] });
  assert.equal(await after.findings[0].photo?.text(), '照片a-long');
  assert.equal(await after.contracts[0].originalFile?.text(), '原件a-long');

  const db = await openDB('jujian-viewing');
  for (const name of ['visits', 'checks', 'findings', 'contracts', 'contractItems', 'analyses', 'todos']) {
    const rows = await db.getAll(name);
    assert.ok(rows.length && rows.every(row => row.houseId === 'a-long'), name);
  }
  assert.deepEqual(await db.getAllKeys('locations'), ['house/a-long']);
  assert.deepEqual(await db.getAllKeys('houses'), ['a-long']);
  db.close();
});

test('跨房确认或确认后新增资料、修改原话、追加答复均要求重看，其他房的写入可独立完成', async () => {
  const { finding, sources } = await addHouseRecords('a');
  await addHouseRecords('b');
  await assert.rejects(store.deleteHouse('a', await store.getHouseDeletionSummary('b')), { name: 'SourceChangedError' });
  const beforeCheck = await store.getHouseDeletionSummary('a');
  await store.addCheck('a', finding.visitId, 'extra', '采暖');
  await assert.rejects(store.deleteHouse('a', beforeCheck), { name: 'SourceChangedError' });
  const beforeEdit = await store.getHouseDeletionSummary('a');
  await store.saveFinding({ ...finding, body: '次日维修' }, 1);
  await assert.rejects(store.deleteHouse('a', beforeEdit), { name: 'SourceChangedError' });
  const beforeReply = await store.getHouseDeletionSummary('a');
  await store.recordContractReply('a', sources.versionId, 'item-a', 'late-reply', '房东报销', 1);
  await assert.rejects(store.deleteHouse('a', beforeReply), { name: 'SourceChangedError' });
  assert.equal((await store.loadView('a')).contractItems[0].replies.length, 2);
  const latest = await store.getHouseDeletionSummary('a');
  await store.addCheck('b', 'visit-b', 'b-extra', '通风');
  await store.deleteHouse('a', latest);
  assert.equal((await store.loadView()).house?.id, 'b');
  const db = await openDB('jujian-viewing');
  assert.equal((await db.get('locations', 'last')).houseId, 'b');
  db.close();
});

test('删除中断会回滚房屋、子资料、位置和删除标记；重试成功后旧建档、保存、分析均无法复活资料', async t => {
  const { visitId, finding, pdf, sources, requestId } = await addHouseRecords('a');
  const before = await store.loadView('a');
  const preview = await store.getHouseDeletionSummary('a');
  const originalDelete = IDBObjectStore.prototype.delete;
  const failure = t.mock.method(IDBObjectStore.prototype, 'delete', function (key) {
    if (this.name === 'houses') throw new DOMException('删除中断', 'AbortError');
    return originalDelete.call(this, key);
  });
  await assert.rejects(store.deleteHouse('a', preview), { name: 'AbortError' });
  failure.mock.restore();
  assert.deepEqual(await store.loadView(), before);
  assert.deepEqual(await store.listDeletedHouseIds(), []);

  await store.deleteHouse('a', preview);
  await assert.rejects(store.createHouse('a', visitId, '小区a'));
  await assert.rejects(store.saveFinding(finding, 0));
  await assert.rejects(store.createContract('a', sources.versionId, pdf));
  await assert.rejects(store.finishAnalysis(sources, requestId, 'attempt', { candidates: [], rejected: 0 }));
  await assert.rejects(store.finishAnalysis(sources, requestId, 'attempt', null));
  await assert.rejects(store.beginAnalysis(sources, 'hash', 'again'));
  await assert.rejects(store.selectHouse('a'));
  assert.deepEqual((await store.loadView()).houses, []);
  const db = await openDB('jujian-viewing');
  assert.deepEqual(await db.getAll('locations'), []);
  assert.deepEqual(await db.getAll('analyses'), []);
  db.close();
});

test('v4 升级保留已有合同与分析，确认后仅留下匿名房屋 ID，旧版本连接无法再次写入', async () => {
  const v4 = await openDB('jujian-viewing', 4, {
    upgrade(db) {
      db.createObjectStore('houses', { keyPath: 'id' });
      db.createObjectStore('locations');
      db.createObjectStore('visits', { keyPath: 'id' }).createIndex('byHouse', 'houseId');
      for (const name of ['checks', 'findings']) {
        db.createObjectStore(name, { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      }
      const todos = db.createObjectStore('todos', { keyPath: 'id' });
      todos.createIndex('byHouse', 'houseId');
      todos.createIndex('bySource', ['houseId', 'source.kind', 'source.id'], { unique: true });
      db.createObjectStore('contracts', { keyPath: 'id' }).createIndex('byNumber', ['houseId', 'number'], { unique: true });
      const items = db.createObjectStore('contractItems', { keyPath: 'id' });
      items.createIndex('byVersion', ['houseId', 'versionId']);
      items.createIndex('byPromise', ['houseId', 'versionId', 'promiseId'], { unique: true });
      db.createObjectStore('analyses', { keyPath: 'versionId' }).createIndex('byHouse', 'houseId');
    },
  });
  await v4.add('houses', { id: 'h', name: '旧档案', visitId: 'visit', stage: '看房中', createdAt: 1 });
  await v4.add('visits', { id: 'visit', houseId: 'h', createdAt: 1 });
  const contract = { id: 'v1', houseId: 'h', number: 1, createdAt: 2, source: 'paste', scope: 'full',
    segments: [{ id: 's', text: '旧合同' }] };
  const analysis = { houseId: 'h', versionId: 'v1', scope: 'full', segmentIds: ['s'], promises: [],
    requestId: 'r', attemptId: 't', fingerprint: 'hash', updatedAt: 3, status: 'pending',
    maskTerms: ['旧姓名'], candidates: [], rejected: 0, accepted: [] };
  await v4.add('contracts', contract);
  await v4.add('analyses', analysis);
  v4.close();

  const upgraded = await store.loadView('h');
  assert.deepEqual(upgraded.contracts, [contract]);
  assert.deepEqual(upgraded.analyses, [analysis]);
  assert.deepEqual(await store.listDeletedHouseIds(), []);
  const preview = await store.getHouseDeletionSummary('h');
  assert.equal(preview.segments, 1);
  assert.equal(preview.analyses, 1);
  await store.deleteHouse('h', preview);
  assert.deepEqual(await store.listDeletedHouseIds(), ['h']);
  const db = await openDB('jujian-viewing');
  for (const name of db.objectStoreNames) {
    assert.deepEqual(await db.getAll(name), name === 'deletedHouses' ? ['h'] : [], name);
  }
  db.close();
  await assert.rejects(openDB('jujian-viewing', 4), { name: 'VersionError' });
});
