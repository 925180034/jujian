#!/usr/bin/env node
/**
 * 居间 · 阶段四可行性验证与脱敏合同评测脚本
 *
 * 默认模式（零外部依赖）：
 *   node experiments/stage4/run_eval.mjs
 *   运行输入分片/部分失败探测、PII 脱敏检查、0 虚构引文校验器与指标计算器。
 *
 * 真实评测使用产品的本机脱敏、OpenAI 直连接口和引文核验器，仅发送 fixtures.json 的合成样本。
 *   LLM_API_KEY=xxx node experiments/stage4/run_eval.mjs --live
 *   LLM_MODEL 默认 gpt-4o-mini。按账户价格设置 LLM_INPUT_PRICE_PER_1M、
 *   LLM_CACHED_INPUT_PRICE_PER_1M 和 LLM_OUTPUT_PRICE_PER_1M（美元／百万 token）。
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readAnalysisConfig } from '../../server/contract-analysis.mjs';
import { computeMetrics, evaluateSamples } from './live-eval.mjs';
export { computeMetrics };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures.json'), 'utf8'));

/** 提取分段并探测部分页提取失败与节选范围 */
export function prepareContractInput(contract) {
  const readablePages = [];
  const failedPages = [];
  const segments = [];

  for (const page of contract.pages) {
    if (!page.hasText || !Array.isArray(page.clauses) || page.clauses.length === 0) {
      failedPages.push({ page: page.page, reason: page.reason || '未提取到文本层' });
      continue;
    }
    readablePages.push(page.page);
    for (const clause of page.clauses) {
      segments.push({
        page: page.page,
        paragraph: clause.paragraph,
        clauseNo: clause.clauseNo,
        text: clause.text
      });
    }
  }

  const isPartialFailure = failedPages.length > 0;
  const isExcerpt = contract.inputType === 'excerpt' || isPartialFailure;
  const scopeBanner = isPartialFailure
    ? `仅读取第 ${readablePages.join('、')} 页；第 ${failedPages.map(f => f.page).join('、')} 页提取失败，请改传可读 PDF 或粘贴对应条款`
    : contract.inputType === 'excerpt'
      ? contract.scopeLabel || `仅核对已粘贴的 ${segments.length} 段节选`
      : `完整可读文本（共 ${contract.totalPages} 页）`;

  return {
    id: contract.id,
    status: isPartialFailure ? 'partial_extraction_failure' : 'ready_for_analysis',
    readablePages,
    failedPages: failedPages.map(f => f.page),
    failedDetails: failedPages,
    allowFullContractClaims: !isExcerpt,
    scopeBanner,
    segments
  };
}

/** 外发模型前的 PII 脱敏器（保留金额、日期、房名与条款号） */
export function redactPII(text) {
  let out = String(text);
  // 1. 18 位中国居民身份证号
  out = out.replace(/(?<!\d)\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g, '[已脱敏身份证号]');
  // 2. 16-19 位银行卡/长数字账号（允许每 4 位空格或连字符）
  out = out.replace(/(?<!\d)(?:\d{4}[\s-]?){3,4}\d{3,4}(?!\d)/g, '[已脱敏账号]');
  // 3. 11 位中国大陆手机号
  out = out.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[已脱敏手机号]');
  // 4. 带称谓标签的个人姓名（如 出租人：示例甲（测试姓名张明远） / 联系电话前姓名）
  out = out.replace(/((?:测试姓名|真实姓名)\s*[：:]?\s*)([^\s，,。；;）)\n]{2,8})/g, '$1[已脱敏姓名]');
  out = out.replace(/((?:出租人|承租人|甲方|乙方|代理人|联系人)\s*[：:]\s*)([^\s，,。；;（(\n]{2,10})/g, '$1[已脱敏姓名]');
  return out;
}

/** 将原文做空白归一化并保留每个字符映射回原字符串的索引 */
function buildNormalizedIndex(source) {
  let norm = '';
  const map = [];
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (/\s/.test(ch)) continue;
    norm += ch;
    map.push(i);
  }
  return { norm, map };
}

/** 0 虚构引文校验器：校验引用是否逐字存在于提取片段中，并自动纠正错报页码 */
export function verifyQuote(quote, segments, claimedPage = null) {
  const raw = String(quote || '').trim();
  if (raw.length < 4) {
    return { valid: false, status: 'rejected_too_short', reason: '引用过短，无法构成有效定位' };
  }

  for (const seg of segments) {
    if (seg.text.includes(raw)) {
      return {
        valid: true,
        matchType: 'exact',
        verifiedQuote: raw,
        actualPage: seg.page,
        actualParagraph: seg.paragraph,
        actualClauseNo: seg.clauseNo,
        pageMismatch: claimedPage !== null && claimedPage !== seg.page
      };
    }
  }

  const normQuery = raw.replace(/\s+/g, '');
  if (normQuery.length < 4) {
    return { valid: false, status: 'rejected_too_short', reason: '归一化后有效字符不足' };
  }

  for (const seg of segments) {
    const { norm, map } = buildNormalizedIndex(seg.text);
    const idx = norm.indexOf(normQuery);
    if (idx !== -1) {
      const start = map[idx];
      const end = map[idx + normQuery.length - 1] + 1;
      return {
        valid: true,
        matchType: 'normalized',
        verifiedQuote: seg.text.slice(start, end),
        actualPage: seg.page,
        actualParagraph: seg.paragraph,
        actualClauseNo: seg.clauseNo,
        pageMismatch: claimedPage !== null && claimedPage !== seg.page
      };
    }
  }

  return {
    valid: false,
    status: 'rejected_ungrounded',
    reason: '未在当前版本已提取原文中逐字找到该引用，已拦截防幻觉'
  };
}



function runDeterministicSuite() {
  console.log('=== 居间 · 阶段四本地确定性验证 ===\n');

  // 1. 输入分片、部分页失败探测与节选范围测试
  let inputChecks = 0;
  for (const c of fixtures.contracts) {
    const prep = prepareContractInput(c);
    inputChecks += 1;
    if (c.expectedExtraction) {
      assert.equal(prep.status, c.expectedExtraction.status);
      assert.deepEqual(prep.readablePages, c.expectedExtraction.readablePages);
      assert.deepEqual(prep.failedPages, c.expectedExtraction.failedPages);
      assert.equal(prep.allowFullContractClaims, c.expectedExtraction.allowBlindFullAnalysis);
    } else if (c.inputType === 'excerpt') {
      assert.equal(prep.allowFullContractClaims, false);
    } else {
      assert.equal(prep.status, 'ready_for_analysis');
      assert.equal(prep.allowFullContractClaims, true);
    }
  }
  console.log(`[1/4] 输入提取与异常页探测：${inputChecks}/${inputChecks} 组通过（已阻断 case-05 扫描第 2 页盲目分析，强制标注 case-03 节选范围）`);

  // 2. PII 脱敏准确率与误伤检查
  let piiTargetTotal = 0;
  let piiRedactedCount = 0;
  let preservedTotal = 0;
  let preservedIntactCount = 0;
  for (const c of fixtures.contracts) {
    const prep = prepareContractInput(c);
    const fullText = prep.segments.map(s => `${s.clauseNo}：${s.text}`).join('\n');
    const redacted = redactPII(fullText);

    for (const token of c.expectedPiiTokens || []) {
      piiTargetTotal += 1;
      if (!redacted.includes(token)) piiRedactedCount += 1;
      assert.equal(redacted.includes(token), false, `PII 未脱敏: ${token}`);
    }
    for (const keep of c.expectedPreservedTokens || []) {
      preservedTotal += 1;
      if (redacted.includes(keep)) preservedIntactCount += 1;
      assert.equal(redacted.includes(keep), true, `业务字段被误伤: ${keep}`);
    }
  }
  console.log(`[2/4] 外发前隐私脱敏：敏感字段掩码 ${piiRedactedCount}/${piiTargetTotal}（100%），金额/日期/条款号保留 ${preservedIntactCount}/${preservedTotal}（0 误伤）`);

  // 3. 0 虚构引文校验器测试
  const contractMap = Object.fromEntries(fixtures.contracts.map(c => [c.id, prepareContractInput(c)]));
  let ggPassed = 0;
  let fabricatedAccepted = 0;
  for (const tc of fixtures.groundingGuardCases) {
    const prep = contractMap[tc.contractId];
    const res = verifyQuote(tc.quote, prep.segments, tc.claimedPage);
    assert.equal(res.valid, tc.expectValid, `校验结果不符: ${tc.id}`);
    if (tc.expectValid) {
      assert.equal(res.pageMismatch, tc.expectPageMismatch, `页码纠正标志不符: ${tc.id}`);
      if (tc.expectedActualPage) assert.equal(res.actualPage, tc.expectedActualPage);
    } else if (res.valid) {
      fabricatedAccepted += 1;
    }
    ggPassed += 1;
  }
  console.log(`[3/4] 0 虚构引文校验器：${ggPassed}/${fixtures.groundingGuardCases.length} 组用例通过，虚构/篡改引文放行数 = ${fabricatedAccepted}`);

  // 4. 指标汇总与含失败重试的单份有效成本公式自测
  const sampleRuns = [
    {
      id: 'case-01-full-mixed',
      succeeded: true,
      costUsd: 0.0042,
      latencyMs: 2800,
      retries: 0,
      promiseChecks: [{ matchCorrect: true }, { matchCorrect: true }, { matchCorrect: true }, { matchCorrect: true }],
      goldIssueCount: 4,
      predIssueCount: 4,
      matchedIssueCount: 4,
      quoteChecks: [{ valid: true }, { valid: true }, { valid: true }]
    },
    {
      id: 'case-02-trap-sublease-failed-once',
      succeeded: false,
      costUsd: 0.0018,
      latencyMs: 6000,
      retries: 1
    },
    {
      id: 'case-02-trap-sublease-retried',
      succeeded: true,
      costUsd: 0.0039,
      latencyMs: 2400,
      retries: 0,
      promiseChecks: [{ matchCorrect: true }, { matchCorrect: true }],
      goldIssueCount: 4,
      predIssueCount: 4,
      matchedIssueCount: 4,
      quoteChecks: [{ valid: true }, { valid: true }]
    }
  ];
  const metrics = computeMetrics(sampleRuns.map(r => ({
    ...r, scope: 'full', valid: r.succeeded,
    attempts: [{ succeeded: r.succeeded, costUsd: r.costUsd }], promiseChecks: r.promiseChecks ?? [],
    goldIssueCount: r.goldIssueCount ?? 0, predIssueCount: r.predIssueCount ?? 0,
    matchedIssueCount: r.matchedIssueCount ?? 0, quoteChecks: r.quoteChecks ?? [], fabricatedAccepted: 0, rejected: 0,
  })));
  assert.equal(metrics.succeededContracts, 2);
  assert.equal(metrics.failedContracts, 1);
  assert.ok(Math.abs(metrics.effectiveCostPerValid - (0.0042 + 0.0018 + 0.0039) / 2) < 1e-9);
  console.log(`[4/4] 指标与有效成本公式自测：有效完成 ${metrics.succeededContracts} 份，失败 ${metrics.failedContracts} 次，单份有效成本（含失败损耗）= $${metrics.effectiveCostPerValid.toFixed(5)}`);
  console.log('\n所有本地确定性校验均通过。');
}

export async function runLiveEvaluation(config, prices, options) {
  if (!config.apiKey) throw new Error('请在服务端配置直连 OpenAI 的 LLM_API_KEY 或 OPENAI_API_KEY。未调用模型。');
  const samples = fixtures.contracts.map(contract => ({ contract, extracted: prepareContractInput(contract) }));
  return evaluateSamples(samples, config, prices, options);
}

async function runLiveSuite() {
  const prices = {};
  for (const [key, name] of Object.entries({
    input: 'LLM_INPUT_PRICE_PER_1M', cached: 'LLM_CACHED_INPUT_PRICE_PER_1M', output: 'LLM_OUTPUT_PRICE_PER_1M',
  })) {
    const value = process.env[name];
    if (value === undefined || !value.trim()) continue;
    if (!Number.isFinite(Number(value)) || Number(value) <= 0) throw new Error(name + ' 需要填写正数单价（美元／百万 token）。');
    prices[key] = Number(value);
  }
  const report = await runLiveEvaluation(readAnalysisConfig(), prices);
  console.log(JSON.stringify(report, null, 2));
  if (report.summary.failedContracts) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--live')) {
    runLiveSuite().catch(err => {
      console.error(err.message);
      process.exit(1);
    });
  } else {
    runDeterministicSuite();
  }
}
