import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createHouse, loadView, saveFinding } from '../src/store.ts';
import { exportHouseBackup, importHouseBackup } from '../src/archive-transfer.ts';
import { isHomeSketch, nextRoom, type HomeSketchData } from '../src/core/home-sketch.ts';
import { saveHomeSketch, readSketchEvidence } from '../src/platform/home-sketch-store.ts';
beforeEach(()=>{globalThis.indexedDB = new IDBFactory();});

const first:HomeSketchData = {revision:1,rooms:[{id:'bed',name:'卧室',x:0,y:0,width:4,depth:3}],markers:[
  {id:'m',roomId:'bed',kind:'defect',label:'床头渗水',x:25,y:75,ref:{kind:'finding',id:'record'}}]};
test('房间有唯一标识、坐标范围和宽深；标记必须属于画中的房间，可附来源',()=>{
  assert.equal(isHomeSketch(first),true);
  assert.equal(isHomeSketch({...first,rooms:[...first.rooms,...first.rooms]}),false);
  assert.equal(isHomeSketch({...first,markers:[{...first.markers[0],roomId:'other'}]}),false);
  assert.equal(isHomeSketch({...first,markers:[{...first.markers[0],x:101}]}),false);
  const second = nextRoom(first.rooms,'second');
  assert.ok(second.x >= 4 || second.y >= 3);
});
test('空间标注拒绝错房的现场和生活记录，原子保存、并发修改拦截与跨设备恢复',async()=>{
  await createHouse('a','v','春庭'); await createHouse('b','vb','秋园');
  await saveFinding({id:'record',houseId:'a',visitId:'v',checkId:'v/0',kind:'现场观察',body:'靠床那面墙有水迹',speaker:''},0);
  await assert.rejects(saveHomeSketch('b',first,0),/本房|归属/);
  await assert.rejects(saveHomeSketch('a',{...first,markers:[{...first.markers[0],ref:{kind:'living',id:'record'}}]},0),/本房|归属/);
  await Promise.all([saveHomeSketch('a',first,0),saveHomeSketch('a',first,0)]);
  const next = {...first,revision:2,rooms:[{...first.rooms[0],x:2,width:6}]};
  await saveHomeSketch('a',next,1);
  await assert.rejects(saveHomeSketch('a',{...next,rooms:[{...first.rooms[0],name:'被覆盖'}]},1),{name:'ConflictError'});
  const evidence=await readSketchEvidence('a');
  assert.equal(evidence.findings[0].body,'靠床那面墙有水迹');
  assert.deepEqual((await loadView('a')).house?.spatialSketch,next);
  assert.equal((await loadView('b')).house?.spatialSketch,undefined);
  const file=await exportHouseBackup('a'); globalThis.indexedDB=new IDBFactory();
  await importHouseBackup(file);
  assert.deepEqual((await loadView('a')).house?.spatialSketch,next);
});
