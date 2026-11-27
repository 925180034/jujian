#!/usr/bin/env node
/**
 * 居间 · 阶段四可行性验证与脱敏合同评测脚本
 *
 * 默认模式（零外部依赖）：
 *   node experiments/stage4/run_eval.mjs
 *   运行输入分片/部分失败探测、PII 脱敏检查、0 虚构引文校验器与指标计算器。
 *
 * 实测模式（需自行配置 OpenAI 兼容接口密钥）：
 *   LLM_API_KEY=xxx LLM_MODEL=xxx node experiments/stage4/run_eval.mjs --live
 *   可选环境变量：
 *     LLM_BASE_URL (默认 https://api.openai.com/v1)
 *     LLM_INPUT_PRICE_PER_1M (美元/百万 input tokens，默认 0)
 *     LLM_OUTPUT_PRICE_PER_1M (美元/百万 output tokens，默认 0)
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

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

/** 根据 PRD 第 10 节口径汇总质量与有效单份成本 */
export function computeMetrics(results) {
  let promiseTotal = 0;
  let promiseCorrect = 0;
  let issueGoldTotal = 0;
  let issuePredTotal = 0;
  let issueMatched = 0;
  let totalQuotes = 0;
  let locatableQuotes = 0;
  let fabricatedQuotes = 0;
  let totalCostUsd = 0;
  let totalLatencyMs = 0;
  let totalRetries = 0;
  let succeededContracts = 0;
  let failedContracts = 0;

  for (const r of results) {
    totalCostUsd += r.costUsd || 0;
    totalLatencyMs += r.latencyMs || 0;
    totalRetries += r.retries || 0;
    if (!r.succeeded) {
      failedContracts += 1;
      continue;
    }
    succeededContracts += 1;

    for (const p of r.promiseChecks || []) {
      promiseTotal += 1;
      if (p.matchCorrect) promiseCorrect += 1;
    }

    issueGoldTotal += r.goldIssueCount || 0;
    issuePredTotal += r.predIssueCount || 0;
    issueMatched += r.matchedIssueCount || 0;

    for (const q of r.quoteChecks || []) {
      totalQuotes += 1;
      if (q.valid) locatableQuotes += 1;
      else fabricatedQuotes += 1;
    }
  }

  const promiseAccuracy = promiseTotal ? promiseCorrect / promiseTotal : 1;
  const issuePrecision = issuePredTotal ? issueMatched / issuePredTotal : 1;
  const issueRecall = issueGoldTotal ? issueMatched / issueGoldTotal : 1;
  const locatableRate = totalQuotes ? locatableQuotes / totalQuotes : 1;
  const effectiveCostPerValid = succeededContracts ? totalCostUsd / succeededContracts : null;

  return {
    totalContracts: results.length,
    succeededContracts,
    failedContracts,
    totalRetries,
    avgLatencyMs: results.length ? Math.round(totalLatencyMs / results.length) : 0,
    promiseAccuracy,
    issuePrecision,
    issueRecall,
    totalQuotes,
    locatableQuotes,
    fabricatedQuotes,
    locatableRate,
    totalCostUsd,
    effectiveCostPerValid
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
  const metrics = computeMetrics(sampleRuns);
  assert.equal(metrics.succeededContracts, 2);
  assert.equal(metrics.failedContracts, 1);
  assert.ok(Math.abs(metrics.effectiveCostPerValid - (0.0042 + 0.0018 + 0.0039) / 2) < 1e-9);
  console.log(`[4/4] 指标与有效成本公式自测：有效完成 ${metrics.succeededContracts} 份，失败 ${metrics.failedContracts} 次，单份有效成本（含失败损耗）= $${metrics.effectiveCostPerValid.toFixed(5)}`);
  console.log('\n所有本地确定性校验均通过。');
}

function buildLivePrompt(contract, prep) {
  const redactedLines = prep.segments.map(s => `[第 ${s.page} 页 / ${s.clauseNo}] ${redactPII(s.text)}`).join('\n');
  const promisesText = (contract.promises || []).map(p => `- (${p.id}) ${p.speaker}承诺：「${p.text}」`).join('\n');
  return [
    '你是租房合同核对助手。严格依据下方已脱敏文本作答，禁止臆测未提供页码或条款。',
    `材料范围说明：${prep.scopeBanner}`,
    '',
    '【合同文本】',
    redactedLines,
    '',
    '【租客现场记录的承诺】',
    promisesText || '（无现场承诺）',
    '',
    '请仅返回合法 JSON，结构如下：',
    '{',
    '  "promiseMatches": [{ "id": "...", "conclusion": "文字相符|表述有差异|当前材料未找到", "page": 1, "clauseNo": "第 04 条", "quote": "必须从上文逐字复制的连续原句，未找到填 null", "ask": "建议当面问清的问题" }],',
    '  "commonIssues": [{ "category": "租金押金|额外费用|维修责任|提前退租", "level": "重点关注|需要确认|信息提示", "page": 1, "clauseNo": "第 05 条", "quote": "逐字连续原句", "why": "原因", "ask": "具体问法" }]',
    '}',
    '约束：',
    '1. 若为节选且承诺未在节选中出现，conclusion 必须为 "当前材料未找到"，不得推断全文。',
    '2. quote 必须是原文中逐字连续的子串；不得改写、合并或总结。',
    '3. 若条文约定清晰无风险（如明确 48 小时维修且费用出租人承担、3 日内退押金、无额外费用），不要为了凑数强行列入 commonIssues。'
  ].join('\n');
}

async function callLiveLLM(prompt, config) {
  const t0 = Date.now();
  const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }]
    })
  });
  const latencyMs = Date.now() - t0;
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '';
  const usage = data.usage || {};
  const inputTokens = usage.prompt_tokens || 0;
  const outputTokens = usage.completion_tokens || 0;
  const costUsd = (inputTokens / 1e6) * config.inPrice + (outputTokens / 1e6) * config.outPrice;
  return { parsed: JSON.parse(content), latencyMs, costUsd, inputTokens, outputTokens };
}

async function runLiveSuite() {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    console.error('缺少 LLM_API_KEY。请设置环境变量后重试，例如：');
    console.error('LLM_API_KEY=sk-xxx LLM_MODEL=gpt-4o-mini node experiments/stage4/run_eval.mjs --live');
    process.exit(1);
  }
  const config = {
    baseUrl: process.env.LLM_BASE_URL || 'https://api.openai.com/v1',
    apiKey,
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    inPrice: Number(process.env.LLM_INPUT_PRICE_PER_1M || 0),
    outPrice: Number(process.env.LLM_OUTPUT_PRICE_PER_1M || 0)
  };

  console.log(`=== 居间 · 阶段四真实模型评测（模型：${config.model}）===\n`);
  const evalTargets = fixtures.contracts.filter(c => c.id !== 'case-05-partial-failure');
  const results = [];

  for (const contract of evalTargets) {
    const prep = prepareContractInput(contract);
    const prompt = buildLivePrompt(contract, prep);
    let retries = 0;
    let reply = null;
    let lastError = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        reply = await callLiveLLM(prompt, config);
        break;
      } catch (err) {
        lastError = err;
        retries += 1;
      }
    }

    if (!reply) {
      console.log(`- ${contract.id}：失败（重试 ${retries} 次，错误：${lastError?.message}）`);
      results.push({ id: contract.id, succeeded: false, costUsd: 0, latencyMs: 0, retries });
      continue;
    }

    const predPromises = new Map((reply.parsed.promiseMatches || []).map(p => [p.id, p]));
    const quoteChecks = [];
    const promiseChecks = (contract.promises || []).map(gold => {
      const pred = predPromises.get(gold.id);
      const matchCorrect = pred?.conclusion === gold.expectedMatch;
      if (pred?.quote) {
        quoteChecks.push(verifyQuote(pred.quote, prep.segments, pred.page ?? null));
      }
      return { id: gold.id, matchCorrect, expected: gold.expectedMatch, actual: pred?.conclusion || 'missing' };
    });

    const predIssues = reply.parsed.commonIssues || [];
    for (const issue of predIssues) {
      if (issue.quote) {
        quoteChecks.push(verifyQuote(issue.quote, prep.segments, issue.page ?? null));
      }
    }

    const goldSet = new Set((contract.expectedCommonIssues || []).map(i => `${i.category}:${i.clauseNo}`));
    const matchedIssueCount = predIssues.filter(i => goldSet.has(`${i.category}:${i.clauseNo}`)).length;

    results.push({
      id: contract.id,
      succeeded: true,
      costUsd: reply.costUsd,
      latencyMs: reply.latencyMs,
      retries,
      promiseChecks,
      goldIssueCount: goldSet.size,
      predIssueCount: predIssues.length,
      matchedIssueCount,
      quoteChecks
    });

    console.log(`- ${contract.id}：耗时 ${reply.latencyMs}ms，承诺命中 ${promiseChecks.filter(p => p.matchCorrect).length}/${promiseChecks.length}，引文校验 ${quoteChecks.filter(q => q.valid).length}/${quoteChecks.length}`);
  }

  const summary = computeMetrics(results);
  console.log('\n=== 汇总结果 ===');
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--live')) {
    runLiveSuite().catch(err => {
      console.error(err);
      process.exit(1);
    });
  } else {
    runDeterministicSuite();
  }
}
