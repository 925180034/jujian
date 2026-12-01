import test from 'node:test';
import assert from 'node:assert/strict';
import { runLiveEvaluation } from '../experiments/stage4/run_eval.mjs';

test('five synthetic cases follow production masking and grounding, including readable pages of the incomplete PDF', async () => {
  const sent: any[] = [];
  const fetchImpl = async (_url: string, options: RequestInit) => {
    const material = JSON.parse(JSON.parse(String(options.body)).messages[1].content);
    sent.push(material);
    const question = { question: '由谁承担维修费？', reason: '需要确定维修人。', attention: '需要确认' };
    const candidates = sent.length === 2 ? [
      { ...question, promiseId: 'p1', comparison: '表述有差异', segmentId: 's4', quote: '承租人应及时通知出租人，双方协商处理。' },
      { ...question, category: '维修责任', segmentId: 's4', quote: '不存在于材料中的维修承诺。' },
    ] : [];
    // The incomplete first reply was billed and is followed by a successful retry.
    return Response.json({
      choices: [{ finish_reason: sent.length === 1 ? 'length' : 'stop', message: { content: JSON.stringify({ candidates }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 10 } },
    });
  };
  const report = await runLiveEvaluation({ apiKey: 'test', model: 'test' }, { input: 1, cached: 0.5, output: 2 }, { fetchImpl });
  assert.deepEqual(sent.map(s => s.scope), ['full', 'full', 'full', 'excerpt', 'full', 'partial']);
  assert.equal(sent[5].segments.length, 2);
  assert.ok(!JSON.stringify(sent).includes('桂花里 3 号楼 402'));
  assert.ok(!JSON.stringify(sent).includes('张明远'));
  assert.ok(!JSON.stringify(sent).includes('p-01-ac'));
  assert.equal(report.summary.totalRetries, 1);
  assert.equal(report.summary.failedAttempts, 1);
  assert.equal(report.summary.totalContracts, 5);
  assert.equal(report.summary.totalAttempts, 6);
  assert.equal(report.summary.validContracts, 1);
  assert.equal(report.summary.promiseCorrect, 1);
  assert.equal(report.summary.promiseTotal, 10);
  assert.equal(report.summary.totalQuotes, 2);
  assert.equal(report.summary.locatableQuotes, 1);
  assert.equal(report.summary.fabricatedQuotes, 1);
  assert.equal(report.summary.fabricatedAccepted, 0);
  assert.equal(report.summary.latencyByScope.full.count, 3);
  assert.equal(report.summary.latencyByScope.excerptOrPartial.count, 2);
  assert.ok(Math.abs(report.summary.effectiveCostPerValid - 0.00081) < 1e-10);
});

test('missing usage or prices keep aggregate cost unknown and preserve known spend, even for failed external attempts', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return new Response('upstream private text', { status: 429 });
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '{"candidates":[]}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 0 } },
    });
  };
  const report = await runLiveEvaluation({ apiKey: 'test', model: 'test' }, { input: 1, output: 2 }, { fetchImpl });
  assert.equal(report.summary.unpricedAttempts, 1);
  assert.equal(report.summary.totalCostUsd, null);
  assert.equal(report.summary.effectiveCostPerValid, null);
  assert.ok(report.summary.knownCostUsd > 0);
  assert.ok(!JSON.stringify(report).includes('upstream private text'));
  const unpriced = await runLiveEvaluation({ apiKey: 'test', model: 'test' }, {}, { fetchImpl });
  assert.equal(unpriced.summary.unpricedAttempts, 5);
  assert.equal(unpriced.summary.totalCostUsd, null);
});
