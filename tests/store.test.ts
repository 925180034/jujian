import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addCheck, createHouse, loadView, saveFinding, selectHouse, setStatus } from '../src/store.ts';
import type { FindingInput } from '../src/model.ts';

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
