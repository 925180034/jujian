import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  addCheck, addFollowUp, appendReply, createHouse, finishVisit, loadView, restoreHouse, saveFinding,
  selectHouse, setStatus, setTodoDone, startRevisit,
} from '../src/store.ts';
import type { Check, FindingInput, SelectedSource } from '../src/model.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

async function createA() {
  await createHouse('a', 'visit-a', '桂花里');
  const { checks } = await loadView('a');
  return checks[2];
}

function observation(checkId: string): FindingInput {
  return {
    id: 'observation', houseId: 'a', visitId: 'visit-a', checkId,
    kind: '现场观察', body: '制冷正常', speaker: '',
  };
}

function selectedCheck(check: Check): SelectedSource {
  return { kind: 'check', id: check.id, revision: check.revision };
}

test('建档失败整体回滚，同一组 ID 重试和双击只创建一次', async t => {
  await assert.rejects(createHouse('a', 'visit-a', '　 '));
  const add = IDBObjectStore.prototype.add;
  const failure = t.mock.method(IDBObjectStore.prototype, 'add', function (value, ...args) {
    if (value.title === '租金与额外费用') throw new DOMException('空间不足', 'QuotaExceededError');
    return add.call(this, value, ...args);
  });
  await assert.rejects(createHouse('a', 'visit-a', ' 桂花里 '), { name: 'QuotaExceededError' });
  failure.mock.restore();
  assert.deepEqual((await loadView()).houses, []);
  await Promise.all([createHouse('a', 'visit-a', ' 桂花里 '), createHouse('a', 'visit-a', '桂花里')]);
  const { houses, house, checks, checkId } = await loadView();
  assert.equal(houses.length, 1);
  assert.equal(house?.name, '桂花里');
  assert.equal(house?.visitId, 'visit-a');
  assert.deepEqual(checks.map(c => c.title), ['用水与渗漏', '噪声与采光', '家电与维修', '租金与额外费用']);
  assert.ok(checks.every(c => c.status === '未查'));
  assert.equal(checkId, checks[0].id);
  await assert.rejects(createHouse('b', 'visit-a', '桃园'));
  await assert.rejects(createHouse('a', 'another-visit', '桃园'));
  assert.equal((await loadView()).houses.length, 1);
});

test('切房后恢复各房的检查位置，单独查询另一套房不会改变位置', async () => {
  const check = await createA();
  await selectHouse('a', check.id);
  await saveFinding(observation(check.id), 0);
  await saveFinding({ ...observation(check.id), id: 'promise', kind: '对方承诺', body: '自然损坏由我修', speaker: '房东' }, 0);
  await createHouse('b', 'visit-b', '桃园');
  const b = await loadView();
  assert.equal(b.house?.id, 'b');
  assert.deepEqual(b.findings, []);
  const a = await loadView('a');
  assert.equal(a.checkId, check.id);
  assert.deepEqual(a.findings.map(f => [f.kind, f.body, f.speaker]).sort(), [
    ['对方承诺', '自然损坏由我修', '房东'], ['现场观察', '制冷正常', ''],
  ]);
  assert.equal((await loadView()).house?.id, 'b');
  await selectHouse('a');
  assert.equal((await loadView()).checkId, check.id);
});

test('跨房、跨到访及跨检查项的更改不能改写已存记录', async () => {
  const check = await createA();
  const input = observation(check.id);
  await saveFinding(input, 0);
  await createHouse('b', 'visit-b', '桃园');
  const bCheck = (await loadView('b')).checks[0];
  await assert.rejects(selectHouse('b', check.id));
  await assert.rejects(addCheck('b', 'visit-a', 'custom', '采暖'));
  await assert.rejects(setStatus({ ...check, houseId: 'b' }, '已检查'));
  await assert.rejects(saveFinding({ ...input, houseId: 'b', id: 'other' }, 0));
  await assert.rejects(saveFinding({ ...input, visitId: 'visit-b', id: 'other' }, 0));
  await assert.rejects(saveFinding({ ...input, checkId: bCheck.id, id: 'other' }, 0));
  await assert.rejects(saveFinding({ ...input, houseId: 'b', visitId: 'visit-b', checkId: bCheck.id }, 1));
  await assert.rejects(saveFinding({ ...input, checkId: (await loadView('a')).checks[0].id }, 1));
  await assert.rejects(saveFinding({ ...input, id: 'missing' }, 1));
  await assert.rejects(saveFinding({ ...input, id: 'blank', body: '　' }, 0));
  assert.equal((await loadView('a')).findings.length, 1);
  assert.equal((await loadView('a')).findings[0].revision, 1);
  assert.deepEqual((await loadView('b')).findings, []);
});

test('自定义项重试不会增项，状态修改拒绝旧修订', async () => {
  await createA();
  await Promise.all([addCheck('a', 'visit-a', 'custom', '采暖'), addCheck('a', 'visit-a', 'custom', '采暖')]);
  const { checks, checkId } = await loadView();
  assert.equal(checks.length, 5);
  const custom = checks[4];
  assert.equal(custom.title, '采暖');
  assert.equal(checkId, custom.id);
  await setStatus(custom, '待复看');
  await setStatus(custom, '待复看');
  await assert.rejects(setStatus(custom, '已检查'), { name: 'ConflictError' });
  const updated = (await loadView()).checks[4];
  assert.equal(updated.status, '待复看');
  assert.equal(updated.revision, custom.revision + 1);
});

test('同修订并发编辑只有一次提交，原稿冲突后可以基于最新修订再保存', async () => {
  const check = await createA();
  const input = observation(check.id);
  await saveFinding(input, 0);
  const revisions = await Promise.allSettled([
    saveFinding({ ...input, body: '左侧出风' }, 1),
    saveFinding({ ...input, body: '右侧出风' }, 1),
  ]);
  assert.equal(revisions.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(revisions.find(r => r.status === 'rejected')?.reason.name, 'ConflictError');
  const winner = (await loadView()).findings[0];
  assert.equal(winner.revision, 2);
  assert.ok(['左侧出风', '右侧出风'].includes(winner.body));
  await saveFinding({ ...input, body: '再次核实' }, winner.revision);
  const latest = (await loadView()).findings[0];
  assert.equal(latest.body, '再次核实');
  assert.equal(latest.revision, 3);
  assert.equal(latest.createdAt, winner.createdAt);
});

test('照片内容随文字提交，重复提交相同照片成功，等长的不同照片会报冲突', async () => {
  const { id } = await createA();
  const input = { ...observation(id), photo: new Blob(['photo A'], { type: 'image/jpeg' }) };
  await saveFinding(input, 0);
  await saveFinding({ ...input, photo: input.photo.slice(0, undefined, 'image/jpeg') }, 0);
  await assert.rejects(saveFinding({ ...input, photo: new Blob(['photo B'], { type: 'image/jpeg' }) }, 0), { name: 'ConflictError' });
  const saved = (await loadView()).findings[0];
  assert.equal(await saved.photo?.text(), 'photo A');
  assert.equal(saved.revision, 1);
});

test('照片写入失败时正文也不会提交，去掉照片后可以重试同一条记录', async t => {
  const { id } = await createA();
  const input = observation(id);
  const put = IDBObjectStore.prototype.put;
  const failure = t.mock.method(IDBObjectStore.prototype, 'put', function (value, ...args) {
    if (value.photo) throw new DOMException('空间不足', 'QuotaExceededError');
    return put.call(this, value, ...args);
  });
  await assert.rejects(saveFinding({ ...input, photo: new Blob(['photo']) }, 0), { name: 'QuotaExceededError' });
  failure.mock.restore();
  assert.deepEqual((await loadView()).findings, []);
  await saveFinding(input, 0);
  await saveFinding(input, 0);
  const { findings } = await loadView();
  assert.equal(findings.length, 1);
  assert.equal(findings[0].body, '制冷正常');
  assert.equal(findings[0].revision, 1);
  assert.equal(findings[0].photo, undefined);
});

test('从原版数据库升级后保留上次位置、自定义项、原话、修订和照片', async () => {
  const old = await openDB('jujian-viewing', 1, {
    upgrade(db) {
      db.createObjectStore('houses', { keyPath: 'id' });
      db.createObjectStore('visits', { keyPath: 'id' });
      db.createObjectStore('checks', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('findings', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('locations');
    },
  });
  const house = { id: 'a', visitId: 'visit-a', name: '桂花里', createdAt: 1 };
  const visit = { id: 'visit-a', houseId: 'a', createdAt: 1 };
  const custom = { id: 'custom', houseId: 'a', visitId: 'visit-a', title: '阳台排水', hint: '', order: 4, status: '待复看', revision: 2 };
  const record = { ...observation('custom'), photo: new Blob(['旧照片']), revision: 3, createdAt: 2, updatedAt: 5 };
  const location = { houseId: 'a', visitId: 'visit-a', checkId: 'custom' };
  await old.add('houses', house);
  await old.add('visits', visit);
  await old.add('checks', custom);
  await old.add('findings', record);
  await old.put('locations', location, 'last');
  await old.put('locations', location, 'house/a');
  old.close();

  const view = await loadView();
  assert.deepEqual(view.house, { ...house, stage: '看房中' });
  assert.deepEqual(view.houses, [view.house]);
  assert.deepEqual(view.visits.map(item => item.visit), [visit]);
  assert.deepEqual(view.checks, [custom]);
  assert.deepEqual(view.checks, view.visits[0].checks);
  assert.equal(view.checkId, custom.id);
  assert.equal(view.findings[0].body, '制冷正常');
  assert.equal(view.findings[0].revision, 3);
  assert.equal(await view.visits[0].findings[0].photo?.text(), '旧照片');
  assert.deepEqual(view.todos, []);
  const upgraded = await openDB('jujian-viewing');
  assert.equal(upgraded.version, 6);
  assert.deepEqual(await upgraded.get('houses', house.id), view.house);
  upgraded.close();
  await finishVisit('a', 'visit-a', '安排复看', [{ kind: 'finding', id: record.id, revision: record.revision }]);
  assert.equal((await loadView()).todos[0].label, record.body);
});

test('离场按用户选中的来源建待办，重复选择、双击和事后补选均保留同一条', async () => {
  const check = await createA();
  const input = { ...observation(check.id), id: check.id, kind: '对方承诺' as const, speaker: '房东', body: '自然损坏由我修' };
  await saveFinding(input, 0);
  const fromCheck = selectedCheck(check);
  const fromFinding: SelectedSource = { kind: 'finding', id: input.id, revision: 1 };
  await Promise.all([
    finishVisit('a', 'visit-a', '继续谈', [fromCheck, fromFinding, fromCheck]),
    finishVisit('a', 'visit-a', '继续谈', [fromFinding, fromCheck]),
  ]);
  const first = await loadView();
  assert.equal(first.house?.stage, '谈判签约');
  assert.equal(first.visits[0].visit.decision, '继续谈');
  assert.ok(first.visits[0].visit.endedAt);
  assert.equal(first.todos.length, 2);
  const promise = first.todos.find(todo => todo.source.kind === 'finding');
  assert.equal(promise?.visitId, 'visit-a');
  assert.equal(promise?.label, input.body);
  assert.ok([check.title, input.speaker, input.kind].every(bit => promise?.context.includes(bit)));
  const extra = selectedCheck(first.checks[0]);
  await Promise.all([addFollowUp('a', 'visit-a', extra), addFollowUp('a', 'visit-a', extra)]);
  await finishVisit('a', 'visit-a', '继续谈', [fromCheck, fromFinding]);
  const latest = await loadView();
  assert.deepEqual(latest.visits, first.visits);
  assert.equal(latest.todos.length, 3);
  await assert.rejects(finishVisit('a', 'visit-a', '继续谈', [extra]), { name: 'ConflictError' });
  await assert.rejects(finishVisit('a', 'visit-a', '放弃此房', [fromCheck, fromFinding]), { name: 'ConflictError' });
  await assert.rejects(addCheck('a', 'visit-a', 'late', '迟到的项'));
  await assert.rejects(setStatus(check, '已检查'));
  await assert.rejects(saveFinding({ ...input, body: '迟到的修改' }, 1));
  await selectHouse('a', check.id);
  assert.deepEqual((await loadView()).visits, first.visits);
});

test('离场校验来源归属，事务中途空间不足会回滚决策与全部待办，同一操作随后可重试', async t => {
  const check = await createA();
  await createHouse('b', 'visit-b', '桃园');
  const fromA = selectedCheck(check);
  const fromB = selectedCheck((await loadView('b')).checks[0]);
  await assert.rejects(finishVisit('a', 'visit-b', '安排复看', [fromB]));
  await assert.rejects(finishVisit('a', 'visit-a', '安排复看', [fromA, fromB]));
  await assert.rejects(finishVisit('a', 'visit-a', '安排复看', [{ kind: 'finding', id: check.id, revision: 1 }]));
  const other = selectedCheck((await loadView('a')).checks[0]);
  const put = IDBObjectStore.prototype.put;
  const failure = t.mock.method(IDBObjectStore.prototype, 'put', function (value, ...args) {
    if (value.stage === '待复看') throw new DOMException('空间不足', 'QuotaExceededError');
    return put.call(this, value, ...args);
  });
  await assert.rejects(finishVisit('a', 'visit-a', '安排复看', [fromA, other]), { name: 'QuotaExceededError' });
  failure.mock.restore();
  const beforeRetry = await loadView('a');
  assert.deepEqual(beforeRetry.todos, []);
  assert.equal(beforeRetry.house?.stage, '看房中');
  assert.equal(beforeRetry.visits[0].visit.endedAt, undefined);
  await finishVisit('a', 'visit-a', '安排复看', [fromA, other]);
  const afterRetry = await loadView('a');
  assert.equal(afterRetry.house?.stage, '待复看');
  assert.equal(afterRetry.todos.length, 2);
  await assert.rejects(addFollowUp('a', 'visit-a', fromB));
  assert.deepEqual((await loadView('b')).todos, []);
});

test('放弃后找回，再次看房继承自定义清单并独立记录，迟到的请求不能改写历史', async () => {
  const check = await createA();
  await addCheck('a', 'visit-a', 'custom', '阳台排水');
  await setStatus(check, '已检查');
  const input = { ...observation(check.id), photo: new Blob(['原图']) };
  await saveFinding(input, 0);
  await assert.rejects(startRevisit('a', 'visit-a', 'second'));
  await finishVisit('a', 'visit-a', '放弃此房', []);
  const closed = await loadView();
  assert.equal(closed.house?.stage, '已放弃');
  await createHouse('b', 'visit-b', '桃园');
  await selectHouse('a');
  assert.equal((await loadView()).house?.stage, '已放弃');
  await assert.rejects(startRevisit('a', 'visit-a', 'second'));
  await assert.rejects(restoreHouse('b', 'visit-a'));
  await restoreHouse('a', 'visit-a');
  await restoreHouse('a', 'visit-a');
  assert.equal((await loadView()).house?.stage, '待复看');
  await assert.rejects(startRevisit('a', 'visit-a', 'visit-b'));
  await Promise.all([startRevisit('a', 'visit-a', 'second'), startRevisit('a', 'visit-a', 'second')]);
  await assert.rejects(startRevisit('a', 'visit-a', 'different'));
  const second = await loadView();
  assert.equal(second.house?.visitId, 'second');
  assert.equal(second.house?.stage, '看房中');
  assert.deepEqual(second.visits.map(entry => entry.visit.id), ['visit-a', 'second']);
  assert.deepEqual(second.checks.map(item => [item.title, item.hint, item.order]), closed.checks.map(item => [item.title, item.hint, item.order]));
  assert.ok(second.checks.every(item => item.visitId === 'second' && item.status === '未查' && item.revision === 1));
  assert.ok(second.checks.every(item => !closed.checks.some(old => old.id === item.id)));
  assert.equal(second.checkId, second.checks[0].id);
  assert.deepEqual(second.findings, []);
  await assert.rejects(saveFinding({ ...input, body: '改历史' }, 1));
  const oldSource: SelectedSource = { kind: 'finding', id: input.id, revision: 1 };
  await assert.rejects(finishVisit('a', 'second', '继续谈', [oldSource]));
  await addFollowUp('a', 'visit-a', oldSource);
  await saveFinding({ ...observation(second.checks[0].id), id: 'second-note', visitId: 'second', body: '复看已试水' }, 0);
  await finishVisit('a', 'second', '继续谈', []);
  await startRevisit('a', 'second', 'third');
  await finishVisit('a', 'visit-a', '放弃此房', []);
  await startRevisit('a', 'visit-a', 'second');
  await assert.rejects(restoreHouse('a', 'visit-a'));
  const final = await loadView();
  assert.equal(final.house?.visitId, 'third');
  assert.deepEqual(final.visits.map(item => item.visit.id), ['visit-a', 'second', 'third']);
  assert.equal(final.visits[0].visit.decision, '放弃此房');
  assert.equal(await final.visits[0].findings[0].photo?.text(), '原图');
  assert.equal(final.visits[0].findings[0].body, input.body);
  assert.equal(final.visits[1].findings[0].body, '复看已试水');
  assert.equal(final.todos[0].visitId, 'visit-a');
  assert.equal((await loadView('b')).visits.length, 1);
});

test('并发发起不同的复看只有一个能创建到访', async () => {
  await createA();
  await finishVisit('a', 'visit-a', '安排复看', []);
  const results = await Promise.allSettled([
    startRevisit('a', 'visit-a', 'visit-2a'),
    startRevisit('a', 'visit-a', 'visit-2b'),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected')?.reason.name, 'ConflictError');
  assert.equal((await loadView()).visits.length, 2);
});

test('两个页面提交不同离场选择时只保留先写入的决定和来源', async () => {
  const check = await createA();
  const source = selectedCheck(check);
  await assert.rejects(addFollowUp('a', 'visit-a', source));
  const results = await Promise.allSettled([
    finishVisit('a', 'visit-a', '继续谈', [source]),
    finishVisit('a', 'visit-a', '放弃此房', []),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected')?.reason.name, 'ConflictError');
  const view = await loadView('a');
  const continued = results[0].status === 'fulfilled';
  assert.equal(view.house?.stage, continued ? '谈判签约' : '已放弃');
  assert.equal(view.visits[0].visit.decision, continued ? '继续谈' : '放弃此房');
  assert.deepEqual(view.todos.map(todo => todo.source), continued ? [{ kind: 'check', id: check.id }] : []);
});

test('答复支持并发追加、失败重试和按 ID 去重，修改完成状态和重新打开都会保留原话', async t => {
  const check = await createA();
  await finishVisit('a', 'visit-a', '安排复看', [selectedCheck(check)]);
  const [todo] = (await loadView()).todos;
  await createHouse('b', 'visit-b', '桃园');
  await assert.rejects(setTodoDone('b', todo.id, true, todo.revision));
  await assert.rejects(appendReply('b', todo.id, 'r1', '串房'));
  await assert.rejects(appendReply('a', todo.id, 'blank', '　'));
  const put = IDBObjectStore.prototype.put;
  const failure = t.mock.method(IDBObjectStore.prototype, 'put', function (value, ...args) {
    if (value.replies?.length) throw new DOMException('空间不足', 'QuotaExceededError');
    return put.call(this, value, ...args);
  });
  await assert.rejects(appendReply('a', todo.id, 'r1', '周日维修'), { name: 'QuotaExceededError' });
  failure.mock.restore();
  assert.deepEqual((await loadView('a')).todos, [todo]);
  await Promise.all([
    appendReply('a', todo.id, 'r1', '周日维修'),
    appendReply('a', todo.id, 'r2', '改在下周一'),
    appendReply('a', todo.id, 'r1', ' 周日维修 '),
  ]);
  const [answered] = (await loadView('a')).todos;
  assert.deepEqual(answered.replies.map(({ id, body }) => [id, body]).sort(), [['r1', '周日维修'], ['r2', '改在下周一']]);
  assert.equal(answered.done, false);
  await assert.rejects(appendReply('a', todo.id, 'r1', '覆盖原话'), { name: 'ConflictError' });
  await setTodoDone('a', todo.id, true, answered.revision);
  await setTodoDone('a', todo.id, true, answered.revision);
  await assert.rejects(setTodoDone('a', todo.id, false, answered.revision), { name: 'ConflictError' });
  const [done] = (await loadView('a')).todos;
  assert.equal(done.done, true);
  assert.deepEqual(done.replies, answered.replies);
  await setTodoDone('a', todo.id, false, done.revision);
  const [reopened] = (await loadView('a')).todos;
  assert.equal(reopened.done, false);
  assert.deepEqual(reopened.replies, answered.replies);
  assert.deepEqual((await loadView('b')).todos, []);
});

test('离场勾选后原话或检查状态发生变化时须重新确认，全程保留最新现场依据', async () => {
  const check = await createA();
  const input = { ...observation(check.id), kind: '对方承诺' as const, speaker: '房东', body: '房东负责维修' };
  await saveFinding(input, 0);
  const original: SelectedSource = { kind: 'finding', id: input.id, revision: 1 };
  await saveFinding({ ...input, body: '租客负责维修' }, 1);
  await assert.rejects(finishVisit('a', 'visit-a', '继续谈', [selectedCheck(check), original]), { name: 'SourceChangedError' });
  const current = { ...original, revision: 2 };
  await setStatus(check, '已检查');
  await assert.rejects(finishVisit('a', 'visit-a', '继续谈', [current, selectedCheck(check)]), { name: 'SourceChangedError' });
  const view = await loadView('a');
  assert.equal(view.house?.stage, '看房中');
  assert.equal(view.visits[0].visit.endedAt, undefined);
  assert.deepEqual(view.todos, []);
  assert.equal(view.findings[0].body, '租客负责维修');
  await finishVisit('a', 'visit-a', '继续谈', [current]);
  await finishVisit('a', 'visit-a', '继续谈', [current]);
  assert.deepEqual((await loadView('a')).todos.map(todo => todo.label), ['租客负责维修']);
});
