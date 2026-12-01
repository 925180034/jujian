import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { roomFit, validMeasuredRooms, type RoomInput } from '../src/core/measured-room.ts';
import { exportHouseBackup, importHouseBackup } from '../src/archive-transfer.ts';
import * as store from '../src/store.ts';

const room: RoomInput = { id:'bedroom', name:'窗边', widthMm:2100, depthMm:1400, pieces:[
  {id:'desk',name:'书桌',kind:'家具',widthMm:1200,depthMm:600,leftMm:0,topMm:0,rotated:false},
  {id:'door',name:'开门',kind:'预留区',widthMm:500,depthMm:500,leftMm:1200,topMm:0,rotated:false},
]};
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

test('毫米精度核对矩形墙界、共享边缘、预留区和 90 度旋转', () => {
  const copy = structuredClone(room);
  assert.equal(roomFit(copy)[0].fits,true);
  copy.pieces[1].leftMm -= 1;
  assert.deepEqual(roomFit(copy)[0].overlaps.map(p => p.name),['开门']);
  copy.pieces[0].rotated = true;
  assert.equal(roomFit(copy)[0].fits,true);
  copy.pieces[0].topMm = 205;
  const placed = roomFit(copy)[0];
  assert.equal(placed.bottomGap,-5); assert.equal(placed.fits,false);
});

test('多房间独立编辑，重复保存、冲突、备份和删除确认保留实测来源', async () => {
  await store.createHouse('a','v','一号'); await store.createHouse('b','w','二号');
  const before = await store.getHouseDeletionSummary('a');
  const living = { ...room, id:'living', name:'客厅' };
  await Promise.all([store.saveMeasuredRoom('a',room,0),store.saveMeasuredRoom('a',living,0)]);
  const retry = await store.saveMeasuredRoom('a',room,0);
  assert.equal(retry.revision,1);
  await assert.rejects(store.saveMeasuredRoom('a',{...room,widthMm:2000},0), {name:'ConflictError'});
  assert.equal((await store.saveMeasuredRoom('a',{...room,widthMm:2050},1)).revision,2);
  await assert.rejects(store.deleteHouse('a',before), {name:'SourceChangedError'});
  assert.equal((await store.getHouseDeletionSummary('a')).layouts,2);
  assert.equal((await store.loadRoomLayoutHouse('b')).measuredRooms,undefined);
  assert.equal((await store.loadRoomLayoutHouse('a')).roomLayouts,undefined);
  const backup = await exportHouseBackup('a');
  const bad = JSON.parse(await backup.text());
  bad.data.house.measuredRooms[0].pieces[0].leftMm = -1;
  assert.equal(validMeasuredRooms([retry,retry]),false);
  globalThis.indexedDB = new IDBFactory();
  await assert.rejects(importHouseBackup(new Blob([JSON.stringify(bad)])));
  await importHouseBackup(backup);
  const restored = (await store.loadRoomLayoutHouse('a')).measuredRooms!;
  assert.equal(restored.length,2); assert.equal(restored.find(r => r.id === 'bedroom')?.widthMm,2050);
});
