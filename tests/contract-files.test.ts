import assert from 'node:assert/strict';
import test from 'node:test';
import { syntheticWord } from './word-fixture.ts';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createContract, createHouse, loadView } from '../src/store.ts';
import { exportHouseBackup, importHouseBackup } from '../src/archive-transfer.ts';
import { exportEvidenceReport } from '../src/evidence-report.ts';
import type { ContractInput } from '../src/contract-model.ts';
import { segmentLabel, selectedRange } from '../src/contract-scope.ts';
import { compareVersions } from '../src/contract-comparison.ts';
import * as input from '../src/contract-input.ts';

test('Word 解包还原段落与表格来源，保留修订后文字、未读提示、原件与版本差异', async () => {
  const file = syntheticWord('application/msword');
  const { readWord } = await import('../src/docx-reader.ts');
  const doc = await readWord(file, new AbortController().signal);
  assert.deepEqual(doc.segments.map(s => s.text), ['押金一个月', '交接日期', '六月二日']);
  assert.equal(doc.scope, 'partial');
  assert.ok(doc.wordWarnings?.includes('revisions'));
  assert.ok(doc.wordWarnings?.includes('embedded'));
  assert.match(selectedRange(doc, [doc.segments[2].id], doc.scope), /表 1.*行 1.*列 2/);
  assert.match(segmentLabel(doc, 2), /表 1.*行 1.*列 2/);
  globalThis.indexedDB = new IDBFactory();
  await createHouse('w', 'visit', '测试房');
  await createContract('w', 'v1', doc);
  await createContract('w', 'v1', doc);
  const next = input.pasteContract('押金一个月\n交接日期\n六月三日');
  await createContract('w', 'v2', next);
  const [later, earlier] = (await loadView('w')).contracts;
  assert.equal(compareVersions(earlier, later)[0].before?.segmentId, doc.segments[2].id);
  const backup = await exportHouseBackup('w');
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(backup);
  const restored = (await loadView('w')).contracts[1];
  assert.deepEqual(restored.segments, doc.segments);
  assert.deepEqual(await restored.originalFile!.arrayBuffer(), await file.arrayBuffer());
  assert.match(await (await exportEvidenceReport('w')).text(), /Word.*签约稿.docx/s);
});

test('图片 OCR 须校对后才可入档，备份保留图片字节、来源和校对标识', async () => {
  globalThis.indexedDB = new IDBFactory();
  await createHouse('i', 'visit', '测试房');
  const file = new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK00AAAAASUVORK5CYII=', 'base64')], '纸合同.png', { type: 'image/png' });
  const image: ContractInput = { source: 'image', filename: file.name, originalFile: file, scope: 'excerpt', pageCount: 1,
    segments: [{ id: 'page-1', page: 1, text: '押金一个月', transcription: 'ocr', reviewed: false }] };
  await assert.rejects(createContract('i', 'ocr', image), /校对/);
  await createContract('i', 'ocr', { ...image, segments: [{ ...image.segments[0], reviewed: true }] });
  const backup = await exportHouseBackup('i');
  globalThis.indexedDB = new IDBFactory();
  await importHouseBackup(backup);
  const [saved] = (await loadView('i')).contracts;
  assert.deepEqual(await saved.originalFile!.arrayBuffer(), await file.arrayBuffer());
  assert.match(segmentLabel(saved, 0), /第 1 页.*OCR.*校对/);
  const tampered = JSON.parse(await backup.text());
  delete tampered.data.contracts[0].segments[0].reviewed;
  await assert.rejects(importHouseBackup(new Blob([JSON.stringify(tampered)])));
});
