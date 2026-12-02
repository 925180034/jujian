import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import {createHouse, saveFinding, setRentalPhase, deleteHouse, getHouseDeletionSummary, loadView} from '../src/store.ts';
import {saveEvidence, listEvidence} from '../src/platform/tenancy-evidence.ts';
import {readHouseArchive, exportHouseBackup, importHouseBackup} from '../src/archive-transfer.ts';
import {defaultReportSections, exportEvidenceReport} from '../src/evidence-report.ts';
import {sealBackup, unlockBackup} from '../src/core/sealed-backup.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
const preview = new Blob([new Uint8Array([255,216,255,30,31])],{type:'image/jpeg'});
const original = new Blob([new Uint8Array([137,80,78,71,13,10,26,10,44,55])],{type:'image/png'});
const photoOriginal = {file:original, name:'北墙&原件.png', lastModified:1010, importedAt:2020};
const finding = {houseId:'a', visitId:'v', checkId:'v/0', id:'f', body:'墙面水渍', kind:'现场观察' as const, speaker:'', photo:preview, photoOriginal};
const entry = {houseId:'a', id:'e1', phase:'movein' as const, at:3030, place:'入户北墙', note:'入住交接',photo:preview,photoOriginal};

test('现场与交接照片原文件字节、文件名和时间来源随明文或加密单房备份恢复，删除档案后无法读取', async () => {
  await createHouse('a','v','居间测试'); await saveFinding(finding,0); await setRentalPhase('a','movein','看房中'); await saveEvidence(entry);
  const backup = await exportHouseBackup('a');
  const encrypted = await sealBackup(backup,'test-photo-123');
  for (const file of [backup, await unlockBackup(encrypted,'test-photo-123')]) {
    globalThis.indexedDB = new IDBFactory();
    assert.equal((await importHouseBackup(file)).status,'restored'); assert.equal((await importHouseBackup(file)).status,'existing');
    const saved=await readHouseArchive('a');
    for (const row of [saved.findings[0],saved.tenancyEvidence[0]]) {
      assert.deepEqual(await row.photo!.arrayBuffer(),await preview.arrayBuffer());
      assert.deepEqual(await row.photoOriginal!.file.arrayBuffer(),await original.arrayBuffer());
      assert.equal(row.photoOriginal?.name, photoOriginal.name);
      assert.equal(row.photoOriginal?.importedAt,2020);assert.equal(row.photoOriginal?.lastModified,1010);
    }
  }
  await deleteHouse('a',await getHouseDeletionSummary('a'));
  assert.equal((await listEvidence('a')).length,0); await assert.rejects(readHouseArchive('a'));
});

test('原件名、文件时间或同长字节变化不能伪装为重复保存且拒绝无预览的孤立原件', async()=>{
  await createHouse('a','v','居间测试');
  await assert.rejects(saveFinding({...finding,photo:undefined},0));
  await saveFinding(finding,0); await saveFinding(finding,0);
  const altered = new Blob([new Uint8Array([137,80,78,71,13,10,26,10,44,56])],{type:'image/png'});
  for(const changed of [{...photoOriginal,name:'别张.png'},{...photoOriginal,file:altered},{...photoOriginal,lastModified:1011}]) {
    await assert.rejects(saveFinding({...finding,photoOriginal:changed},0));
  }
  await setRentalPhase('a','movein','看房中'); await saveEvidence(entry); await saveEvidence(entry);
  await assert.rejects(saveEvidence({...entry,photoOriginal:{...photoOriginal,file:altered}}));
  await assert.rejects(saveEvidence({...entry,photoOriginal:{...photoOriginal,importedAt:1011}}));
});

test('证据报告照片默认使用压缩预览，主动附原件才能下载原字节；旧照有明确标识', async()=>{
  await createHouse('a','v','居间测试'); await saveFinding(finding,0);
  await saveFinding({...finding,id:'legacy',photoOriginal:undefined},0); await setRentalPhase('a','movein','看房中'); await saveEvidence(entry);
  const previewOnly=await (await exportEvidenceReport('a')).text();
  assert.match(previewOnly,/压缩预览/); assert.match(previewOnly,/未保留原文件/); assert.doesNotMatch(previewOnly,/image\/png;base64,|北墙&amp;原件/);
  const withOriginals=await (await exportEvidenceReport('a',{...defaultReportSections,photoOriginals:true})).text();
  assert.equal(withOriginals.match(/download="北墙&amp;原件.png"/g)?.length,2);
  assert.ok(withOriginals.includes(Buffer.from(await original.arrayBuffer()).toString('base64')));
  assert.match(withOriginals,/文件修改时间/);assert.match(withOriginals,/原件导入时间/);
  const noPictures=await (await exportEvidenceReport('a',{...defaultReportSections,photos:false,photoOriginals:true})).text();
  assert.doesNotMatch(noPictures,/image\/png;base64,|北墙&amp;原件/);
});

test('备份原文件元数据、归属约束和损坏字节在写入前校验', async()=>{
  await createHouse('a','v','居间测试');await saveFinding(finding,0);
  const template=JSON.parse(await (await exportHouseBackup('a')).text());
  globalThis.indexedDB = new IDBFactory();
  for (const mutate of [
    row=>{row.photoOriginal.file.crc32='00000000';},row=>{row.photoOriginal.name='../不应导出的路径';},
    row=>{row.photoOriginal.importedAt=-1;},row=>{delete row.photo;},
  ]) {
    const changed=structuredClone(template);mutate(changed.data.findings[0]);
    await assert.rejects(importHouseBackup(new Blob([JSON.stringify(changed)])));
    assert.equal((await loadView()).houses.length,0);
  }
});
