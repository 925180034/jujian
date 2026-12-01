import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import * as db from '../src/store.ts';
import { exportHouseBackup, importHouseBackup } from '../src/archive-transfer.ts';
import { exportEvidenceReport } from '../src/evidence-report.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

async function source() {
  await db.createHouse('a', 'v', '南苑 <测试>');
  const pdf = await readFile(new URL('./fixtures/contracts/full.pdf', import.meta.url));
  const photo = new Uint8Array([255, 216, 255, 224, 0, 4, 0, 0, 255, 217]);
  await db.saveFinding({ id: 'f', houseId: 'a', visitId: 'v', checkId: 'v/0', kind: '对方承诺',
    body: '修好水管', speaker: '房东', photo: new Blob([photo], { type: 'image/jpeg' }) }, 0);
  await db.createContract('a', 'c', { source: 'pdf', filename: '合同.pdf', pageCount: 1, scope: 'full',
    originalFile: new Blob([pdf], { type: 'application/pdf' }), segments: [{ id: 'p', page: 1, text: '维修由出租人承担。' }] });
  const quote = { versionId: 'c', segmentId: 'p', text: '出租人', start: 3, end: 6 };
  await db.saveContractItem('a', 'c', 'i', { question: '何时修好？', attention: '需要确认', comparison: '文字相符',
    promiseId: 'f', promiseRevision: 1, quote }, 0);
  await db.recordContractReply('a', 'c', 'i', 'r', '周五修好', 1);
  await db.recordVerification('a', 'c', 'i', { action: 'verify', basis: '合同原文', id: 'e', note: '双方指认', quote }, 1);
  await db.addContractTodo('a', 'c', 'i', 2);
  await db.createContract('a', 'c2', { source: 'paste', scope: 'excerpt', segments: [{ id: 'p', text: '新版原文' }] });
  return { photo, pdf, file: await exportHouseBackup('a') };
}

test('在新设备恢复完整单房档案、附件字节和旧版核实依据，并发重试不会复制', async () => {
  const { file, photo, pdf } = await source();
  globalThis.indexedDB = new IDBFactory();
  const results = await Promise.all([importHouseBackup(file), importHouseBackup(file)]);
  assert.deepEqual(results.map(r => r.status).sort(), ['existing', 'restored']);
  const saved = await db.loadView('a');
  assert.deepEqual(saved.contracts.map(v => v.number), [2, 1]);
  assert.deepEqual(new Uint8Array(await saved.findings[0].photo!.arrayBuffer()), photo);
  assert.deepEqual(Buffer.from(await saved.contracts[1].originalFile!.arrayBuffer()), pdf);
  assert.equal(saved.contractItems[0].history[0].quote?.segmentId, 'p');
  assert.equal(saved.todos[0].replies[0].body, '周五修好');
});

test('损坏附件、错房、错到访、错版引文、悬空待办或伪造历史被拒绝且无部分写入', async () => {
  const { file } = await source();
  const original = JSON.parse(await file.text());
  globalThis.indexedDB = new IDBFactory();
  const changes = [
    a => { a.findings[0].photo.base64 = 'not valid'; },
    a => { a.findings[0].houseId = 'other'; },
    a => { a.findings[0].visitId = 'another'; },
    a => { a.contractItems[0].history[0].quote.versionId = 'c2'; },
    a => { a.todos[0].replies[0].context.quote.text = '假的'; },
    a => { a.todos[0].source.id = 'missing'; },
    a => { a.contractItems[0].history = []; },
  ];
  for (const change of changes) {
    const edited = structuredClone(original);
    change(edited.data);
    await assert.rejects(importHouseBackup(new Blob([JSON.stringify(edited)])));
    assert.equal((await db.loadView()).houses.length, 0);
  }
});

test('拒绝覆盖修改、跨房占用的子记录及删除标记，失败不触动其他房屋', async () => {
  const { file } = await source();
  await db.addCheck('a', 'v', 'new', '保留修改');
  await assert.rejects(importHouseBackup(file), /已有|冲突/);
  await db.deleteHouse('a', await db.getHouseDeletionSummary('a'));
  await assert.rejects(importHouseBackup(file), /删除/);
  globalThis.indexedDB = new IDBFactory();
  await db.createHouse('other', 'other-v', '另一套房');
  await db.addCheck('other', 'other-v', 'v/1', '其他房屋的检查项');
  await assert.rejects(importHouseBackup(file));
  const view = await db.loadView();
  assert.deepEqual(view.houses.map(h => h.id), ['other']);
  assert.ok(view.checks.some(c => c.title === '其他房屋的检查项'));
});

test('只读报告内嵌选中的照片、答复及带出处的核实历史，转义用户输入并遵循范围', async () => {
  await source();
  const html = await (await exportEvidenceReport('a', { visits: true, photos: true, contracts: true, fullText: false, todos: true })).text();
  for (const expected of ['南苑 &lt;测试&gt;', 'data:image/jpeg;base64,', '周五修好', '合同原文', '第 1 页', '双方指认', 'V2', 'V1']) assert.ok(html.includes(expected), expected);
  assert.ok(!html.includes('南苑 <测试>'));
  const limited = await (await exportEvidenceReport('a', { visits: true, photos: false, contracts: false, fullText: false, todos: false })).text();
  for (const excluded of ['data:image/jpeg;base64,', '周五修好', '双方指认', '新版原文']) assert.ok(!limited.includes(excluded), excluded);
});

test('旧阶段与只有待办保存的旧答复可恢复，并保留来源未知的历史', async () => {
  const old = JSON.parse(await (await source()).file.text());
  old.data.house.rentalPhase = 'living';
  delete old.data.contractItems[0].contentRevision;
  delete old.data.contractItems[0].replies;
  delete old.data.todos[0].replies[0].context;
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(new Blob([JSON.stringify(old)]));
  const view = await db.loadView('a');
  assert.equal(view.house?.stage, '正在居住');
  assert.equal(view.contractItems[0].replies[0].body, '周五修好');
  assert.equal(view.contractItems[0].replies[0].context, undefined);
});

test('交接验收和费用往返；同一修订快照的原文和入住承诺来源必须一致', async () => {
  const archive = JSON.parse(await (await source()).file.text());
  const f = archive.data.findings[0];
  const receipt = { findingId: f.id, visitId: f.visitId, checkId: f.checkId, sourceRevision: 1, body: f.body, speaker: f.speaker,
    checkTitle: archive.data.checks.find(c => c.id === f.checkId).title, sourceCreatedAt: f.createdAt,
    accepted: true, revision: 1, updatedAt: f.createdAt + 20 };
  archive.data.house.handoverReceipts = [receipt];
  archive.data.house.decisionCosts = { rent: 4000, waterTariff: '居民' };
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(new Blob([JSON.stringify(archive)]));
  assert.deepEqual((await db.loadView()).house?.handoverReceipts, [receipt]);
  assert.deepEqual(JSON.parse(await (await exportHouseBackup('a')).text()).data.house.decisionCosts, { rent: 4000, waterTariff: '居民' });
  globalThis.indexedDB = new IDBFactory();
  for (const changed of [
    a => { a.house.handoverReceipts[0].findingId = 'missing'; },
    a => { a.house.handoverReceipts[0].sourceRevision = 2; },
    a => { a.contractItems[0].promiseText = '与同修订来源不符'; },
    a => { const raw = a.findings[0].photo.base64; a.findings[0].photo.base64 = raw.slice(0, 6) + (raw[6] === 'B' ? 'C' : 'B') + raw.slice(7); },
  ]) {
    const modified = structuredClone(archive);
    changed(modified.data);
    await assert.rejects(importHouseBackup(new Blob([JSON.stringify(modified)])));
  }
});

test('模拟档案均可独立恢复，权限范围排除其他九套房', async () => {
  const demo = JSON.parse(await readFile(new URL('../experiments/tenant-trials/demo-archive.json', import.meta.url), 'utf8'));
  const connection = await db.openViewingDatabase();
  for (const [table, rows] of Object.entries(demo)) for (const row of rows) await connection.add(table, row);
  connection.close();
  const files = await Promise.all(demo.houses.map(h => exportHouseBackup(h.id)));
  for (const file of files) {
    globalThis.indexedDB = new IDBFactory();
    await importHouseBackup(file);
    const result = await db.loadView();
    assert.equal(result.houses.length, 1);
    assert.ok(result.visits.every(v => v.visit.houseId === result.house?.id));
  }
});

test('只勾选待办时保留待办和答复，不夹带核对历史中的合同引文与照片', async () => {
  await source();
  const report = await (await exportEvidenceReport('a', { visits: false, photos: false, contracts: false, fullText: false, todos: true })).text();
  assert.ok(report.includes('周五修好'));
  assert.ok(!report.includes('<blockquote>出租人'));
  assert.ok(!report.includes('data:image/jpeg;base64,'));
});

test('拒绝伪造与已保存核对项冲突的待办答复或超出当前修订的历史快照', async () => {
  const old = JSON.parse(await (await source()).file.text());
  globalThis.indexedDB = new IDBFactory();
  for (const change of [
    d => { d.todos[0].replies[0].body = '同一答复的不同原话'; },
    d => { d.contractItems[0].history[0].context.contentRevision = 999; },
  ]) {
    const edited = structuredClone(old);
    change(edited.data);
    await assert.rejects(importHouseBackup(new Blob([JSON.stringify(edited)])));
    assert.equal((await db.loadView()).houses.length, 0);
  }
});

test('恢复已采纳分析及原文选择范围，其他版本的候选或采纳关联被拒绝', async () => {
  await source();
  const sources = { houseId: 'a', versionId: 'c2', segmentIds: ['p'], scope: 'excerpt' as const, promises: [{ id: 'f', revision: 1 }] };
  const req = await db.beginAnalysis(sources, 'digest', 'attempt', ['房东']);
  const draft = { attention: '需要确认' as const, category: '维修责任' as const, question: '如何通知？',
    quote: { versionId: 'c2', segmentId: 'p', text: '新版', start: 0, end: 2 } };
  await db.finishAnalysis(sources, req, 'attempt', { candidates: [{ key: 'one', draft, reason: '通知方式待确认' }], rejected: 1 });
  const item = await db.acceptAnalysisCandidate('a', 'c2', req, 'one');
  const file = await exportHouseBackup('a');
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(file);
  const view = await db.loadView('a');
  assert.deepEqual(view.analyses[0].accepted, [{ key: 'one', itemId: item }]);
  assert.deepEqual(view.analyses[0].maskTerms, ['房东']);
  const portable = JSON.parse(await file.text());
  globalThis.indexedDB = new IDBFactory();
  for (const mutate of [a => { a.accepted[0].itemId = 'i'; }, a => { a.candidates[0].draft.quote.versionId = 'c'; }]) {
    const changed = structuredClone(portable);
    mutate(changed.data.analyses[0]);
    await assert.rejects(importHouseBackup(new Blob([JSON.stringify(changed)])));
    assert.equal((await db.loadView()).houses.length, 0);
  }
});
