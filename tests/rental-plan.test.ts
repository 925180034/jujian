import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../src/store.ts';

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
