import { equalValue } from '../core/equal-value.ts';
import { isHomeSketch, validSketchObservations, validSketchReferences, type HomeSketchData } from '../core/home-sketch.ts';
import { transact } from './viewing-database.ts';

function houseRange(houseId:string) {
  return IDBKeyRange.bound([houseId],[houseId,[]],false,true);
}
export function readSketchEvidence(houseId:string) {
  return transact('readonly',async tx=>{
    const house=await tx.objectStore('houses').get(houseId);
    if (!house) throw new Error('这套房屋已删除。');
    const findings = await tx.objectStore('findings').index('byVisit').getAll(houseRange(houseId));
    return {house,findings};
  });
}
export function saveHomeSketch(houseId:string,next:HomeSketchData,expectedRevision:number) {
  if (!isHomeSketch(next)) return Promise.reject(new Error('请检查房间名称、宽深和标记位置，所有房间应在 64 × 64 格以内。'));
  return transact('readwrite',async tx=>{
    const store=tx.objectStore('houses');
    const house=await store.get(houseId);
    if (!house) throw new Error('这套房屋已删除。');
    if (equalValue(house.spatialSketch,next)) return;
    if (expectedRevision!==(house.spatialSketch?.revision ?? 0) || next.revision!==expectedRevision+1) {
      const error=new Error('另一页面已更新简图，请查看已保存的版本再编辑。');
      error.name='ConflictError'; throw error;
    }
    const findIds = next.markers.some(m=>m.ref?.kind==='finding') ? await tx.objectStore('findings').index('byVisit').getAllKeys(houseRange(houseId)) : [];
    if (!validSketchObservations(next,house.livingExperience?.observations ?? []) || !validSketchReferences(next,findIds.map(id=>({id})))) {
      throw new Error('标记关联的记录已失效，请重新选择本房的观察或现场记录。');
    }
    await store.put({...house,spatialSketch:next});
  });
}
