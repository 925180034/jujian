import { validWindowStudy, type WindowStudy } from '../core/daylight-study.ts';
import { equalValue } from '../core/equal-value.ts';
import { isLivingExperience, isLivingExperienceExtension, type LivingExperience } from '../core/living-experience.ts';
import { defaultSearchPreferences, isSearchPreferences, type SearchPreferences } from '../core/selection.ts';
import { transact } from './viewing-database.ts';

function checkRevision(current: number, expected: number, next: number) {
  if (current !== expected || next !== current + 1) {
    const conflict = new Error('另一页面已更新资料，请查看最新版再保存。');
    conflict.name = 'ConflictError';
    throw conflict;
  }
}

export function readSearchPreferences(): Promise<SearchPreferences> {
  return transact('readonly', async tx => {
    const stored = await tx.objectStore('preferences').get('search');
    return stored ?? structuredClone(defaultSearchPreferences);
  });
}

export function saveSearchPreferences(next: SearchPreferences, expectedRevision: number) {
  return transact('readwrite', async tx => {
    const prefs = tx.objectStore('preferences');
    const previous = await prefs.get('search');
    if (equalValue(previous, next)) return;
    checkRevision(previous?.revision ?? 0, expectedRevision, next.revision);
    if (!isSearchPreferences(next)) throw new Error('请检查找房偏好与作息。');
    await prefs.put(next, 'search');
  });
}

export function saveLivingExperience(houseId: string, next: LivingExperience, expectedRevision: number) {
  return transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(houseId);
    if (!house) throw new Error('这套房的档案已删除。');
    if (equalValue(house.livingExperience, next)) return;
    checkRevision(house.livingExperience?.revision ?? 0, expectedRevision, next.revision);
    if (!isLivingExperience(next) || !isLivingExperienceExtension(house.livingExperience, next)) {
      throw new Error('请保留已存的观察及复看记录，并检查新资料。');
    }
    await houses.put({...house, livingExperience:next});
  });
}

export function saveWindowStudy(houseId:string,next:WindowStudy,expected?:WindowStudy) {
  if (!validWindowStudy(next)) return Promise.reject(new Error('请核对窗户条件。'));
  return transact('readwrite',async tx=>{
    const houses=tx.objectStore('houses');
    const house=await houses.get(houseId);
    if (!house) throw new Error('这套房的档案已删除。');
    if (equalValue(house.windowStudy,next)) return;
    if (!equalValue(house.windowStudy,expected)) throw new Error('另一页面已更新窗户条件。重新打开本页可载入最新记录。');
    await houses.put({...house,windowStudy:next});
  });
}
