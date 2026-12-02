import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import {beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHouse, deleteHouse, getHouseDeletionSummary, loadView} from '../src/store.ts';
import {readSearchPreferences, saveSearchPreferences, saveLivingExperience} from '../src/platform/living-decision.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

test('找房偏好跨房共用，重试幂等，过期页面无法覆盖新决定', async () => {
  const defaults = await readSearchPreferences();
  const updated = {...defaults, revision:1, workDays:22};
  await Promise.all([saveSearchPreferences(updated,0),saveSearchPreferences(updated,0)]);
  await assert.rejects(saveSearchPreferences({...updated,workDays:18},0), {name:'ConflictError'});
  assert.deepEqual(await readSearchPreferences(),updated);
});

test('生活观察按单房保存，删除确认期间的变更和迟到写入均受保护', async () => {
  await createHouse('a','visit-a','北院');
  await createHouse('b','visit-b','西院');
  const first = {revision:1, observations:[], commuteMinutes:50};
  const original = await getHouseDeletionSummary('a');
  await saveLivingExperience('a', first, 0);
  await saveLivingExperience('a', first, 0);
  assert.equal((await loadView('b')).house?.livingExperience, undefined);
  await assert.rejects(saveLivingExperience('a', {...first,commuteMinutes:15},0),{name:'ConflictError'});
  await assert.rejects(deleteHouse('a',original),{name:'SourceChangedError'});
  await deleteHouse('a', await getHouseDeletionSummary('a'));
  await assert.rejects(saveLivingExperience('a',first,0));
});

test('单房备份恢复居住体验，阅读报告只有勾选该组时才显示观察',async()=>{
  const {exportHouseBackup,importHouseBackup}=await import('../src/archive-transfer.ts');
  const {exportEvidenceReport,defaultReportSections}=await import('../src/evidence-report.ts');
  await createHouse('a','visit-a','杉院');
  const next={revision:1,observations:[{id:'o1',room:'卧室',period:'night',dimension:'quiet',source:'observed',
    effect:'negative',note:'床头能听到隔壁的排水声',observedAt:'2026-12-01T21:00:00+08:00'}]} as const;
  await saveLivingExperience('a',{...next,observations:[...next.observations]},0);
  assert.doesNotMatch(await (await exportEvidenceReport('a')).text(),/床头能听到/);
  assert.match(await (await exportEvidenceReport('a',{...defaultReportSections,living:true})).text(),/床头能听到隔壁的排水声/);
  const backup=await exportHouseBackup('a');
  globalThis.indexedDB=new IDBFactory();
  await importHouseBackup(backup);
  assert.deepEqual((await loadView('a')).house?.livingExperience,next);
});
