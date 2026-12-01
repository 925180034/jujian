import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { finishHouseCleanup, isHouseDeleted, reconcileHouseCleanup, subscribeHouseCleanup } from '../src/house-cleanup.ts';
import { writeDraft, type Draft } from '../src/drafts.ts';

class MemoryStorage {
  values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
let local: MemoryStorage;
let tab: MemoryStorage;
beforeEach(() => {
  local = new MemoryStorage();
  tab = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: local });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: tab });
});

test('只移除指定房屋的草稿与会话，重开原位置回档案，旧编辑器无法写回', () => {
  const house = 'A/12';
  const scope = 'jujian.draft.v1/A%2F12/visit/check/new/';
  const neighbor = 'jujian.draft.v1/A%2F123/visit/check/new/';
  const reply = 'jujian.reply.draft.v1/A%2F12/todo';
  for (const storage of [local, tab]) {
    for (const key of [scope, scope + 'old', neighbor, reply, 'third-party']) storage.setItem(key, '原稿');
  }
  tab.setItem('jujian.visit.tab.position.v1', JSON.stringify({ houseId: house, page: 'visit' }));
  tab.setItem('jujian.visit.tab.editor.v1', JSON.stringify({ houseId: 'other', checkId: 'check' }));
  tab.setItem('jujian.visit.tab.pending-name.v1', JSON.stringify({ type: 'check', house: { id: house }, name: '旧草稿' }));
  finishHouseCleanup(house);
  const draft: Draft = { id: 'note', revision: 0, body: '迟到的写入', speaker: '', kind: '现场观察', photoChange: 'keep' };
  const attempted = writeDraft(scope, draft);
  assert.equal(attempted.durable || attempted.inTab, false);
  assert.equal(isHouseDeleted(house), true);
  for (const storage of [local, tab]) {
    for (const key of [scope, scope + 'old', reply]) assert.equal(storage.getItem(key), null);
    for (const key of [neighbor, 'third-party']) assert.equal(storage.getItem(key), '原稿');
    assert.ok(![...storage.values.values()].some(text => text.includes('迟到的写入')));
  }
  assert.deepEqual(JSON.parse(tab.getItem('jujian.visit.tab.position.v1')!), { page: 'archive' });
  assert.equal(tab.getItem('jujian.visit.tab.pending-name.v1'), null);
  assert.ok(tab.getItem('jujian.visit.tab.editor.v1'));
});

test('两种存储分别清理，恢复后只重试已删除房屋的清理', () => {
  const id = 'failed-cleanup';
  const key = 'jujian.draft.v1/' + id + '/visit/check/new/draft';
  tab.setItem(key, '旧稿');
  local.setItem(key, '旧稿');
  const remove = local.removeItem;
  local.removeItem = () => { throw new Error('无法清理'); };
  assert.throws(() => finishHouseCleanup(id));
  assert.equal(tab.getItem(key), null);
  assert.equal(local.getItem(key), '旧稿');
  local.removeItem = remove;
  reconcileHouseCleanup([id]);
  assert.equal(local.getItem(key), null);
});

test('升级前的标签又写回旧格式的草稿时，当前页面立即清除该房草稿', () => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
  const houseId = 'upgraded-tab';
  const owned = 'jujian.draft.v1/' + houseId + '/visit/check/new/draft';
  const other = 'jujian.draft.v1/other/visit/check/new/draft';
  const unsubscribe = subscribeHouseCleanup(() => {});
  try {
    finishHouseCleanup(houseId);
    local.setItem(other, '保留其他房屋');
    local.setItem(owned, '旧版延迟写回');
    events.dispatchEvent(Object.assign(new Event('storage'), {key: owned, newValue: local.getItem(owned)}));
    assert.equal(local.getItem(owned), null);
    assert.equal(local.getItem(other), '保留其他房屋');
  } finally { unsubscribe(); }
});
