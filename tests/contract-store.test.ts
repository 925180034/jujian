import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as store from '../src/store.ts';
import type { ContractInput, ContractItemDraft, Quote } from '../src/contract-model.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

test('已使用过复看的 v2 数据库升级后，可原样找回待办及口头答复', async () => {
  const old = await openDB('jujian-viewing', 2, {
    upgrade(db) {
      db.createObjectStore('houses', { keyPath: 'id' });
      db.createObjectStore('visits', { keyPath: 'id' }).createIndex('byHouse', 'houseId');
      db.createObjectStore('checks', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('findings', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('locations');
      const todos = db.createObjectStore('todos', { keyPath: 'id' });
      todos.createIndex('byHouse', 'houseId');
      todos.createIndex('bySource', ['houseId', 'source.kind', 'source.id'], { unique: true });
    },
  });
  const todo = {
    id: 't', houseId: 'a', visitId: 'visit-a', source: { kind: 'check', id: 'water' },
    label: '用水与渗漏', context: '检查项 · 待复看', revision: 2, done: false,
    replies: [{ id: 'old-reply', body: '管道已维修', createdAt: 3 }], createdAt: 2,
  };
  await old.add('houses', { id: 'a', visitId: 'visit-a', name: '桂花里', createdAt: 1, stage: '待复看' });
  await old.add('visits', { id: 'visit-a', houseId: 'a', createdAt: 1, endedAt: 2, decision: '安排复看' });
  await old.add('todos', todo);
  old.close();

  const view = await store.loadView('a');
  assert.deepEqual(view.todos, [todo]);
  assert.deepEqual(view.contracts, []);
  assert.deepEqual(view.contractItems, []);
});

const paste: ContractInput = {
  source: 'paste', scope: 'excerpt', segments: [{ id: 'p1', text: '空调🔧：双方协商处理。' }],
};
const quote: Quote = { versionId: 'v1', segmentId: 'p1', start: 5, end: 11, text: '双方协商处理' };
const repair: ContractItemDraft = { category: '维修责任', attention: '需要确认', question: '谁安排维修？', quote };

async function firstVersion() {
  await store.createHouse('a', 'visit-a', '桂花里');
  await store.createContract('a', 'v1', paste);
}

test('合同同 ID 重试只导入一次，新导入按房屋独立编号并保留历史', async () => {
  await store.createHouse('a', 'visit-a', '桂花里');
  await store.createHouse('b', 'visit-b', '桃园');
  await Promise.all([store.createContract('a', 'v1', paste), store.createContract('a', 'v1', paste)]);
  await Promise.all([store.createContract('a', 'v2', paste), store.createContract('a', 'v3', paste)]);
  await store.createContract('b', 'b1', paste);
  assert.deepEqual((await store.loadView('a')).contracts.map(v => v.number), [3, 2, 1]);
  assert.deepEqual((await store.loadView('b')).contracts.map(v => [v.id, v.number]), [['b1', 1]]);
  await assert.rejects(store.createContract('b', 'v1', paste));
  await assert.rejects(store.createContract('a', 'v1', { ...paste, scope: 'full' }));
  await assert.rejects(store.createContract('gone', 'v4', paste));
  await assert.rejects(store.createContract('a', 'empty', { ...paste, segments: [] }));
  await assert.rejects(store.createContract('a', 'dupe', { ...paste, segments: [...paste.segments, ...paste.segments] }));
});

test('部分可读 PDF 保留页范围和原件，等长但不同的 PDF 重试不能替换原件', async () => {
  await store.createHouse('a', 'visit-a', '桂花里');
  const pdf: ContractInput = {
    source: 'pdf', scope: 'partial', pageCount: 2, filename: '示例.pdf',
    originalFile: new Blob(['one'], { type: 'application/pdf' }),
    segments: [{ id: 'p2', page: 2, text: '第二页' }], failedPages: [{ page: 1, reason: '无文字' }],
  };
  await store.createContract('a', 'pdf', pdf);
  await store.createContract('a', 'pdf', pdf);
  await assert.rejects(store.createContract('a', 'pdf', { ...pdf, originalFile: new Blob(['two'], { type: 'application/pdf' }) }));
  await assert.rejects(store.createContract('a', 'wrong', { ...pdf, scope: 'full' }));
  await assert.rejects(store.createContract('a', 'wrong', { ...pdf, failedPages: [{ page: 2, reason: '无文字' }] }));
  const [saved] = (await store.loadView()).contracts;
  assert.deepEqual(saved.failedPages, [{ page: 1, reason: '无文字' }]);
  assert.equal(saved.segments[0].page, 2);
  assert.equal(await saved.originalFile?.text(), 'one');
});

test('合同原句逐字使用段内 UTF-16 区间，拒绝虚构、错版、跨房和无效区间', async () => {
  await firstVersion();
  await store.createHouse('b', 'visit-b', '桃园');
  await store.createContract('b', 'b1', paste);
  await assert.rejects(store.saveContractItem('b', 'v1', 'q', repair, 0));
  for (const wrong of [
    { ...quote, versionId: 'b1' }, { ...quote, segmentId: 'other' }, { ...quote, start: 4 },
    { ...quote, end: 20 }, { ...quote, start: 5.5 }, { ...quote, text: '双方协商处置' },
  ]) {
    await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...repair, quote: wrong }, 0));
  }
  await Promise.all([store.saveContractItem('a', 'v1', 'q', repair, 0), store.saveContractItem('a', 'v1', 'q', repair, 0)]);
  const [saved] = (await store.loadView('a')).contractItems;
  assert.deepEqual(saved.quote, quote);
  assert.equal(saved.revision, 1);
  assert.deepEqual((await store.loadView('b')).contractItems, []);
});

test('手动引用已结束到访的观察，保留原分类、时间及出处，同房同版去重', async () => {
  await firstVersion();
  const note = { id: 'tap', houseId: 'a', visitId: 'visit-a', checkId: 'visit-a/0',
    kind: '现场观察' as const, body: '交钥匙前换龙头', speaker: '' };
  await store.saveFinding(note, 0);
  const [original] = (await store.loadView('a')).findings;
  await store.finishVisit('a', 'visit-a', '安排复看', []);
  const ask: ContractItemDraft = { promiseId: note.id, promiseRevision: 1, sourceKind: '现场观察',
    attention: '需要确认', question: '什么时候换龙头？', comparison: '表述有差异', quote };
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...ask, promiseRevision: 2 }, 0));
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...ask, sourceKind: undefined }, 0));
  await store.createHouse('b', 'vb', '桃园');
  await store.createContract('b', 'b1', paste);
  await assert.rejects(store.saveContractItem('b', 'b1', 'q', { ...ask, quote: { ...quote, versionId: 'b1' } }, 0));
  await store.saveContractItem('a', 'v1', 'q', ask, 0);
  await store.saveContractItem('a', 'v1', 'q', ask, 0);
  await assert.rejects(store.saveContractItem('a', 'v1', 'q2', ask, 0), { name: 'ConflictError' });
  await store.saveContractItem('a', 'v1', 'q', { ...ask, question: '交付日能试水吗？' }, 1);
  const view = await store.loadView('a');
  const [saved] = view.contractItems;
  assert.deepEqual(view.findings, [original]);
  assert.equal(saved.sourceKind, original.kind);
  assert.equal(saved.sourceCreatedAt, original.createdAt);
  assert.equal(saved.sourceVisitId, original.visitId);
  assert.equal(saved.promiseText, original.body);
  assert.equal(saved.verified, false);
});

test('承诺保存当时原话与说话人，纠正关联保护修订并阻止同版同承诺双建', async () => {
  await firstVersion();
  const finding = { id: 'promise', houseId: 'a', visitId: 'visit-a', checkId: 'visit-a/2',
    kind: '对方承诺' as const, body: '自然损坏我修', speaker: '房东' };
  await store.saveFinding(finding, 0);
  const ask: ContractItemDraft = {
    promiseId: 'promise', promiseRevision: 1, attention: '重点关注', question: '谁出钱？', comparison: '当前材料未找到',
  };
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...ask, comparison: '表述有差异' }, 0));
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...ask, quote }, 0));
  await store.saveContractItem('a', 'v1', 'q', ask, 0);
  await assert.rejects(store.saveContractItem('a', 'v1', 'duplicate', ask, 0), { name: 'ConflictError' });
  await store.saveFinding({ ...finding, body: '联系我' }, 1);
  const update = { ...ask, comparison: '表述有差异' as const, quote };
  await store.saveContractItem('a', 'v1', 'q', update, 1);
  await store.saveContractItem('a', 'v1', 'q', update, 1);
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...ask, question: '过期问题' }, 1));
  const [q] = (await store.loadView('a')).contractItems;
  assert.equal(q.promiseText, '自然损坏我修');
  assert.equal(q.promiseSpeaker, '房东');
  assert.equal(q.promiseRevision, 1);
  assert.equal(q.revision, 2);
  assert.deepEqual(q.quote, quote);
  await store.createHouse('b', 'vb', '桃园');
  await store.createContract('b', 'b1', paste);
  await assert.rejects(store.saveContractItem('b', 'b1', 'other', ask, 0));
  await store.createContract('a', 'v2', paste);
  await assert.rejects(store.saveContractItem('a', 'v2', 'new', ask, 0), { name: 'SourceChangedError' });
  await store.saveContractItem('a', 'v2', 'new', { ...ask, promiseRevision: 2 }, 0);
  const items = (await store.loadView('a')).contractItems;
  assert.deepEqual(items.map(i => [i.versionId, i.promiseText, i.verified]), [['v2', '联系我', false], ['v1', '自然损坏我修', false]]);
});

test('核实、重开及更正原句保留历史依据，过期操作不能覆盖当前记录', async () => {
  await firstVersion();
  await store.saveContractItem('a', 'v1', 'q', repair, 0);
  const verify = { id: 'proof-1', action: 'verify' as const, basis: '合同原文' as const, note: '已核对', quote };
  await assert.rejects(store.recordVerification('a', 'v1', 'q', { ...verify, quote: { ...quote, versionId: 'v0' } }, 1));
  await assert.rejects(store.recordVerification('a', 'v1', 'q', { ...verify, basis: '口头答复', quote: undefined, note: ' ' }, 1));
  await Promise.all([store.recordVerification('a', 'v1', 'q', verify, 1), store.recordVerification('a', 'v1', 'q', verify, 1)]);
  await assert.rejects(store.recordVerification('a', 'v1', 'q', { ...verify, note: '覆盖旧依据' }, 1));
  await assert.rejects(store.saveContractItem('a', 'v1', 'q', { ...repair, quote: undefined }, 2));
  const reopen = { id: 'open-1', action: 'reopen' as const, note: '' };
  await assert.rejects(store.recordVerification('a', 'v1', 'q', reopen, 1));
  await store.recordVerification('a', 'v1', 'q', reopen, 2);
  await store.saveContractItem('a', 'v1', 'q', { ...repair, quote: undefined }, 3);
  await store.recordVerification('a', 'v1', 'q', verify, 1);
  const [saved] = (await store.loadView('a')).contractItems;
  assert.equal(saved.revision, 4);
  assert.equal(saved.verified, false);
  assert.equal(saved.quote, undefined);
  assert.deepEqual(saved.history.map(e => e.action), ['verify', 'reopen']);
  assert.deepEqual(saved.history[0].quote, quote);
  assert.equal(saved.history[0].note, '已核对');
  assert.deepEqual(saved.history.map(e => [e.context?.question, e.context?.contentRevision, e.context?.quote]),
    [['谁安排维修？', 1, quote], ['谁安排维修？', 1, quote]]);
  assert.equal(saved.contentRevision, 2);
});

test('未加入清单时可直接答复，加入后两处并发追加、重试及快照一致', async () => {
  await firstVersion();
  await store.saveContractItem('a', 'v1', 'q', repair, 0);
  await store.recordContractReply('a', 'v1', 'q', 'r1', '上门维修', 1);
  const before = await store.loadView('a');
  assert.deepEqual(before.todos, []);
  assert.equal(before.contractItems[0].verified, false);
  await store.addContractTodo('a', 'v1', 'q', before.contractItems[0].revision);
  const [todo] = (await store.loadView('a')).todos;
  assert.equal(todo.replies[0].body, '上门维修');
  await Promise.all([
    store.appendReply('a', todo.id, 'r2', '费用另议', 1),
    store.recordContractReply('a', 'v1', 'q', 'r3', '每次修理前确认报价', 1),
    store.recordContractReply('a', 'v1', 'q', 'r2', '费用另议', 1),
  ]);
  const view = await store.loadView('a');
  assert.deepEqual(view.todos[0].replies, view.contractItems[0].replies);
  assert.deepEqual(view.todos[0].replies.map(r => r.id).sort(), ['r1', 'r2', 'r3']);
  assert.equal(view.contractItems[0].contentRevision, 1);
  await store.saveContractItem('a', 'v1', 'q', { ...repair, attention: '重点关注' }, view.contractItems[0].revision);
  await store.appendReply('a', todo.id, 'r4', '收到', 1);
  await store.saveContractItem('a', 'v1', 'q', { ...repair, question: '押金怎么退？', category: '租金押金', quote: undefined },
    (await store.loadView('a')).contractItems[0].revision);
  await assert.rejects(store.appendReply('a', todo.id, 'stale', '照旧', 1), { name: 'SourceChangedError' });
  await assert.rejects(store.recordContractReply('a', 'v1', 'q', 'stale', '照旧', 1), { name: 'SourceChangedError' });
  await store.recordContractReply('a', 'v1', 'q', 'r1', '上门维修', 1);
  await assert.rejects(store.recordContractReply('a', 'v1', 'q', 'r1', '不同', 1), { name: 'ConflictError' });
  const after = await store.loadView('a');
  assert.equal(after.todos[0].contentRevision, 2);
  assert.deepEqual(after.todos[0].replies, after.contractItems[0].replies);
  assert.ok(after.contractItems[0].replies.every(r => r.context?.question === '谁安排维修？' && r.context?.category === '维修责任'));
  assert.deepEqual(after.contractItems[0].replies[0].context?.quote, quote);
  await store.createContract('a', 'v2', paste);
  await assert.rejects(store.recordContractReply('a', 'v1', 'q', 'r5', '过期', 2), { name: 'ReadOnlyError' });
  await assert.rejects(store.recordContractReply('b', 'v2', 'q', 'r6', '串房', 2));
});

test('只有旧待办保存答复时保留其原话及未知上下文，任一处保存失败则同时回滚', async t => {
  await firstVersion();
  await store.saveContractItem('a', 'v1', 'q', repair, 0);
  await store.addContractTodo('a', 'v1', 'q', 1);
  const { todos: [todo], contractItems: [item] } = await store.loadView('a');
  const db = await openDB('jujian-viewing');
  const { contentRevision: _itemRevision, replies: _answers, ...oldItem } = item;
  const { contentRevision: _todoRevision, ...oldTodo } = todo;
  const previous = { id: 'old', body: '电话说费用另议', createdAt: 1 };
  await db.put('contractItems', oldItem);
  await db.put('todos', { ...oldTodo, replies: [previous] });
  db.close();
  const oldView = await store.loadView('a');
  assert.deepEqual(oldView.contractItems[0].replies, [previous]);
  assert.equal(oldView.todos[0].contentRevision, 1);
  const put = IDBObjectStore.prototype.put;
  const failure = t.mock.method(IDBObjectStore.prototype, 'put', function (value, ...args) {
    if (this.name === 'todos') throw new DOMException('空间不足', 'QuotaExceededError');
    return put.call(this, value, ...args);
  });
  await assert.rejects(store.recordContractReply('a', 'v1', 'q', 'next', '新答复', 1), { name: 'QuotaExceededError' });
  failure.mock.restore();
  const afterFailure = await store.loadView('a');
  assert.deepEqual(afterFailure.contractItems[0].replies, [previous]);
  assert.deepEqual(afterFailure.todos[0].replies, [previous]);
  await store.recordContractReply('a', 'v1', 'q', 'next', '新答复', 1);
  const afterRetry = await store.loadView('a');
  assert.deepEqual(afterRetry.contractItems[0].replies, afterRetry.todos[0].replies);
  assert.deepEqual(afterRetry.todos[0].replies[0], previous);
  assert.equal(afterRetry.todos[0].replies[1].context?.question, '谁安排维修？');
});

test('合同事项只建一个有出处的待办，远程答复与完成独立于核实，换版后旧记录只读', async () => {
  await firstVersion();
  await store.saveContractItem('a', 'v1', 'q', repair, 0);
  await assert.rejects(store.addContractTodo('a', 'v1', 'q', 0));
  await Promise.all([store.addContractTodo('a', 'v1', 'q', 1), store.addContractTodo('a', 'v1', 'q', 1)]);
  const todos = (await store.loadView('a')).todos;
  assert.equal(todos.length, 1);
  const [todo] = todos;
  assert.deepEqual(todo.source, { kind: 'contract', id: 'q' });
  assert.equal(todo.versionId, 'v1');
  assert.equal(todo.visitId, undefined);
  await store.appendReply('a', todo.id, 'r', '房东说他负责。');
  await store.setTodoDone('a', todo.id, true, 2);
  assert.equal((await store.loadView('a')).contractItems[0].verified, false);
  await store.saveContractItem('a', 'v1', 'q', { ...repair, question: '维修费用由谁付？' }, 1);
  const changed = (await store.loadView('a')).todos[0];
  assert.equal(changed.label, '维修费用由谁付？');
  assert.equal(changed.done, true);
  assert.equal(changed.replies[0].body, '房东说他负责。');
  const oral = { id: 'o', action: 'verify' as const, basis: '口头答复' as const, note: '房东说他负责。' };
  await store.recordVerification('a', 'v1', 'q', oral, 2);
  await store.createContract('a', 'v2', paste);
  await assert.rejects(store.appendReply('a', todo.id, 'new', '过期回复'));
  await assert.rejects(store.setTodoDone('a', todo.id, false, changed.revision));
  await assert.rejects(store.saveContractItem('a', 'v1', 'q2', repair, 0), { name: 'ReadOnlyError' });
  await assert.rejects(store.recordVerification('a', 'v1', 'q', { id: 'new', action: 'reopen', note: '' }, 3));
  await assert.rejects(store.addContractTodo('a', 'v2', 'q', 3));
  await store.saveContractItem('a', 'v2', 'q2', { ...repair, quote: { ...quote, versionId: 'v2' } }, 0);
  const view = await store.loadView('a');
  assert.deepEqual(view.contractItems.map(i => [i.versionId, i.verified]), [['v2', false], ['v1', true]]);
  assert.deepEqual(view.todos, [changed]);
});
