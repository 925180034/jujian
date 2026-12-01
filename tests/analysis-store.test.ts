import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { beginAnalysis, finishAnalysis, acceptAnalysisCandidate, addContractTodo, recordContractReply,
  createHouse, createContract, loadView, saveContractItem, saveFinding } from '../src/store.ts';
import type { AnalysisResult, AnalysisSources } from '../src/analysis-model.ts';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

const input = { source: 'paste', scope: 'full', segments: [{ id: 'a', text: '次月退还押金。' }, { id: 'b', text: '双方协商处理。' }] } as const;
const sources: AnalysisSources = { houseId: 'h', versionId: 'v', scope: 'excerpt', segmentIds: ['a'], promises: [{ id: 'p', revision: 1 }] };
const finding = { id: 'p', houseId: 'h', visitId: 't', checkId: 't/0', kind: '对方承诺' as const, body: '立即退还', speaker: '房东' };
const candidate = { key: 'diff', reason: '押金退还时间不同。', draft: { promiseId: 'p', promiseRevision: 1,
  attention: '需要确认' as const, comparison: '表述有差异' as const, question: '约定哪天退还？',
  quote: { versionId: 'v', segmentId: 'a', start: 0, end: 7, text: '次月退还押金。' } } };
const result: AnalysisResult = { candidates: [candidate], rejected: 0 };
async function setup() {
  await createHouse('h', 't', '房屋');
  await createContract('h', 'v', { ...input, segments: [...input.segments] });
  await saveFinding(finding, 0);
}

test('取消、超时及迟到响应不能完成后一请求；重试复用请求 ID', async () => {
  await setup();
  const id = await beginAnalysis(sources, 'hash', 'first');
  await finishAnalysis(sources, id, 'first', null);
  await assert.rejects(finishAnalysis(sources, id, 'first', result));
  assert.equal(await beginAnalysis(sources, 'hash', 'retry'), id);
  await assert.rejects(finishAnalysis(sources, id, 'first', result));
  await finishAnalysis(sources, id, 'retry', result);
  const state = await loadView('h');
  assert.equal(state.analyses[0].status, 'ready');
  assert.equal(state.contractItems.length, 0);
});

test('采纳与多次分析不会重建已修正的问题、清单或答复', async () => {
  await setup();
  const id = await beginAnalysis(sources, 'hash', '1');
  await finishAnalysis(sources, id, '1', result);
  const adopt = () => acceptAnalysisCandidate('h', 'v', id, candidate.key);
  const [itemId, sameId] = await Promise.all([adopt(), adopt()]);
  assert.equal(itemId, sameId);
  await addContractTodo('h', 'v', itemId, 1);
  await recordContractReply('h', 'v', itemId, 'reply', '约定在交还当天。', 1);
  const first = (await loadView('h')).contractItems[0];
  assert.equal(first.verified, false);
  await saveContractItem('h', 'v', itemId, { ...first, question: '交还当日如何结算？' }, first.revision);
  const another = await beginAnalysis(sources, 'different', '2');
  await finishAnalysis(sources, another, '2', result);
  assert.equal(await acceptAnalysisCandidate('h', 'v', another, candidate.key), itemId);
  const state = await loadView('h');
  assert.equal(state.contractItems.length, 1);
  assert.equal(state.todos[0].replies.length, 1);
  assert.equal(state.contractItems[0].question, '交还当日如何结算？');
  assert.equal(state.contractItems[0].analysis?.edited, true);
});

test('只引用所选范围，材料变化和换版都拦截过期结果', async () => {
  await setup();
  const id = await beginAnalysis(sources, 'hash', '1');
  const outside = { ...candidate, draft: { ...candidate.draft, quote: { versionId: 'v', segmentId: 'b', start: 0, end: 7, text: '双方协商处理。' } } };
  await assert.rejects(finishAnalysis(sources, id, '1', { candidates: [outside], rejected: 0 }));
  await saveFinding({ ...finding, body: '三日退还' }, 1);
  await assert.rejects(finishAnalysis(sources, id, '1', result));
  await assert.rejects(beginAnalysis(sources, 'hash', 'again'));
  await createContract('h', 'v2', { ...input, segments: [...input.segments] });
  await assert.rejects(beginAnalysis({ ...sources, promises: [] }, 'new', '2'));
  await createHouse('other', 'visit2', '另一套');
  await assert.rejects(beginAnalysis({ ...sources, houseId: 'other' }, 'hash', '3'));
  assert.deepEqual((await loadView('other')).analyses, []);
});

test('采纳已有人工作过的承诺只返回原项，不改写人工判断', async () => {
  await setup();
  await saveContractItem('h', 'v', 'manual', { ...candidate.draft, question: '已问过房东。' }, 0);
  const id = await beginAnalysis(sources, 'hash', '1');
  await finishAnalysis(sources, id, '1', result);
  assert.equal(await acceptAnalysisCandidate('h', 'v', id, candidate.key), 'manual');
  const { contractItems } = await loadView('h');
  assert.equal(contractItems[0].question, '已问过房东。');
  assert.equal(contractItems[0].analysis, undefined);
});

test('移除父记录后迟到的响应不能恢复房屋或生成候选', async () => {
  await setup();
  const id = await beginAnalysis(sources, 'hash', 'first');
  const db = await openDB('jujian-viewing');
  await db.delete('houses', 'h');
  db.close();
  await assert.rejects(finishAnalysis(sources, id, 'first', result));
  assert.equal((await loadView()).house, undefined);
});
