import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {splitFieldNotes} from '../src/core/field-capture.ts';
import {sealBackup,unlockBackup,isSealedBackup} from '../src/core/sealed-backup.ts';
import {reminderFile} from '../src/core/calendar.ts';
import {createHouse,loadView,saveFieldNotes} from '../src/store.ts';

test('现场速记的分类、整批提交、失败撤销和重复保存',async()=>{
  globalThis.indexedDB = new IDBFactory();
  await createHouse('h','visit','试用');
  const {checks}=await loadView('h');
  const rows=splitFieldNotes('房东说空调自然损坏他修，物业费每月180元租客出。',checks,checks[0].id)
    .map((r,i)=>({...r,id:'record-'+i}));
  assert.deepEqual(rows.map(r=>r.kind),['对方承诺','现场观察']);
  assert.equal(rows[1].checkId,checks.find(c=>c.title==='租金与额外费用')?.id);
  await assert.rejects(saveFieldNotes('h','visit',[rows[0],{...rows[1],checkId:'wrong'}]));
  assert.equal((await loadView('h')).findings.length,0);
  await saveFieldNotes('h','visit',rows); await saveFieldNotes('h','visit',rows);
  assert.equal((await loadView('h')).findings.length,2);
  await assert.rejects(saveFieldNotes('h','visit',[{...rows[0],body:'不同原话'}]));
});

test('密码备份随机加密、解密保真，错误口令和被损坏的密文均无法打开',async()=>{
  const plain=new Blob(['包含合同原文的私密档案。']);
  const pass='my-test-pass-123';
  const [a,b]=await Promise.all([sealBackup(plain,pass),sealBackup(plain,pass)]);
  assert.ok(await isSealedBackup(a));assert.equal(await isSealedBackup(plain),false);
  const bytes=new Uint8Array(await a.arrayBuffer());
  assert.notDeepEqual(bytes,new Uint8Array(await b.arrayBuffer()));
  assert.equal((await a.text()).includes('私密档案'),false);
  assert.equal(await (await unlockBackup(a,pass)).text(),await plain.text());
  await assert.rejects(unlockBackup(a,'wrong-password'));
  bytes[bytes.length-1]^=4;
  await assert.rejects(unlockBackup(new Blob([bytes]),pass));
});

test('日历按约定的本地时间、每月备份、提前提醒，可妥善换行和转义',()=>{
  const h={id:'abc',name:'房,东;房\n'+ '屋'.repeat(80)};
  const text=reminderFile(h,'backup','2028-02-29T14:30',7,new Date('2026-12-01T00:00:00Z'));
  assert.match(text,/DTSTART:20280229T143000\r\n/);assert.match(text,/RRULE:FREQ=MONTHLY/);
  assert.match(text,/TRIGGER:-P7D/);assert.match(text,/DTSTAMP:20261201T000000Z/);
  assert.ok(text.split('\r\n').every(s=>Buffer.byteLength(s)<=75));
  assert.ok(text.includes('房\\,东\\;房\\n'));assert.throws(()=>reminderFile(h,'leave','2027-02-29T10:00',7));
});

test('交接留档按位置和阶段保留照片原字节；备份、择项报告和删除覆盖同房所有记录', async () => {
  const {setRentalPhase, getHouseDeletionSummary, deleteHouse} = await import('../src/store.ts');
  const {saveEvidence, listEvidence} = await import('../src/platform/tenancy-evidence.ts');
  const {exportHouseBackup, importHouseBackup} = await import('../src/archive-transfer.ts');
  const {exportEvidenceReport, defaultReportSections} = await import('../src/evidence-report.ts');
  globalThis.indexedDB = new IDBFactory();
  await createHouse('a','v','房屋');
  await setRentalPhase('a','movein','看房中');
  const photo = new Blob([new Uint8Array([255,216,255,1])], {type:'image/jpeg'});
  const row = {houseId:'a', id:'e1', at:100, phase:'movein' as const, place:'北墙', note:'原有水印', water:22, deposit:2000, photo};
  await saveEvidence(row);
  await saveEvidence(row);
  await assert.rejects(saveEvidence({...row,photo:new Blob([new Uint8Array([255,216,255,2])], {type:'image/jpeg'})}));
  await setRentalPhase('a','leaving','刚刚入住');
  await assert.rejects(saveEvidence({...row,id:'wrong-phase'}));
  await saveEvidence({...row,id:'e2',at:200,phase:'leaving',water:35,deposit:1800,note:'清洁扣款',photo:undefined});
  const file = await exportHouseBackup('a');
  globalThis.indexedDB = new IDBFactory();
  assert.equal((await importHouseBackup(file)).status,'restored');
  assert.equal((await importHouseBackup(file)).status,'existing');
  const entries = await listEvidence('a');
  assert.equal(entries.length,2); assert.deepEqual(await entries[0].photo?.arrayBuffer(),await photo.arrayBuffer());
  const report = await (await exportEvidenceReport('a')).text();
  assert.match(report,/实退押金 1800/); assert.match(report,/base64,/);
  assert.doesNotMatch(await (await exportEvidenceReport('a',{...defaultReportSections,visits:false})).text(),/原有水印|实退押金/);
  const scope = await getHouseDeletionSummary('a');
  assert.equal(scope.photos,1);
  await saveEvidence({...row,id:'e3',phase:'leaving'});
  await assert.rejects(deleteHouse('a',scope));
  await deleteHouse('a',await getHouseDeletionSummary('a'));
  assert.deepEqual(await listEvidence('a'),[]);
});
