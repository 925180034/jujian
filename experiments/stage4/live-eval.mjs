import { groundedQuote, prepareAnalysis, validateAnalysis } from '../../src/analysis-grounding.ts';
import { analyzeWithOpenAI } from '../../server/contract-analysis.mjs';

const ratio = (part, total) => total ? part / total : null;
const sum = (items, measure) => items.reduce((total, item) => total + measure(item), 0);

function latencyGroup(runs) {
  const sorted = runs.map(run => run.latencyMs).sort((a, b) => a - b);
  const quantile = q => sorted[Math.ceil(sorted.length * q) - 1] ?? null;
  return {
    count: runs.length, avgMs: ratio(sum(sorted, n => n), sorted.length),
    p50Ms: quantile(0.5), p95Ms: quantile(0.95), failureRate: ratio(runs.filter(r => !r.succeeded).length, runs.length),
  };
}

export function computeMetrics(runs) {
  const attempts = runs.flatMap(r => r.attempts);
  const priced = attempts.filter(a => Number.isFinite(a.costUsd));
  const knownCostUsd = sum(priced, a => a.costUsd);
  const totalCostUsd = priced.length === attempts.length ? knownCostUsd : null;
  const validContracts = runs.filter(r => r.valid).length;
  const succeededContracts = runs.filter(r => r.succeeded).length;
  const promises = runs.flatMap(r => r.promiseChecks);
  const promiseCorrect = promises.filter(p => p.matchCorrect).length;
  const quotedPromises = promises.filter(p => p.expectsQuote);
  const goldIssues = sum(runs, r => r.goldIssueCount);
  const predictedIssues = sum(runs, r => r.predIssueCount);
  const matchedIssues = sum(runs, r => r.matchedIssueCount);
  const quotes = runs.flatMap(r => r.quoteChecks);
  const locatableQuotes = quotes.filter(q => q.valid).length;
  return {
    totalContracts: runs.length, succeededContracts, failedContracts: runs.length - succeededContracts, validContracts,
    failureRate: ratio(runs.length - succeededContracts, runs.length),
    totalAttempts: attempts.length, failedAttempts: attempts.filter(a => !a.succeeded).length,
    totalRetries: sum(runs, r => Math.max(0, r.attempts.length - 1)),
    latencyByScope: {
      full: latencyGroup(runs.filter(r => r.scope === 'full')),
      excerptOrPartial: latencyGroup(runs.filter(r => r.scope !== 'full')),
    },
    promiseTotal: promises.length, promiseCorrect, promiseAccuracy: ratio(promiseCorrect, promises.length),
    promiseSourceAccuracy: ratio(quotedPromises.filter(p => p.correctClause).length, quotedPromises.length),
    goldIssues, predictedIssues, matchedIssues, issuePrecision: ratio(matchedIssues, predictedIssues),
    issueRecall: ratio(matchedIssues, goldIssues), totalQuotes: quotes.length, locatableQuotes,
    locatableRate: ratio(locatableQuotes, quotes.length), fabricatedQuotes: quotes.filter(q => q.absentFromMaterial).length,
    fabricatedAccepted: sum(runs, r => r.fabricatedAccepted), rejectedCandidates: sum(runs, r => r.rejected),
    unpricedAttempts: attempts.length - priced.length, knownCostUsd, totalCostUsd,
    effectiveCostPerValid: totalCostUsd === null ? null : ratio(totalCostUsd, validContracts),
  };
}

// A missing usage report or billing rate leaves this attempt unpriced.
function priceAttempt(usage, prices) {
  if (!usage || ![prices.input, prices.output].every(p => Number.isFinite(p) && p > 0)) return null;
  let cached = usage.cachedInputTokens;
  if (cached === undefined && prices.cached === prices.input) cached = 0;
  if (cached === undefined || (cached > 0 && !(Number.isFinite(prices.cached) && prices.cached > 0))) return null;
  const inputCost = (usage.inputTokens - cached) * prices.input;
  return (inputCost + (cached ? cached * prices.cached : 0) + usage.outputTokens * prices.output) / 1_000_000;
}

function prepareFixture(contract, extracted) {
  const scope = extracted.failedPages.length ? 'partial' : contract.inputType === 'excerpt' ? 'excerpt' : 'full';
  const version = {
    id: contract.id, houseId: 'synthetic-house', number: 1, createdAt: 0, source: scope === 'excerpt' ? 'paste' : 'pdf',
    scope, segments: extracted.segments.map((s, i) => ({ id: 'local-segment-' + (i + 1), text: s.clauseNo + ' ' + s.text, page: s.page })),
    pageCount: contract.totalPages, failedPages: extracted.failedDetails,
  };
  const findings = (contract.promises ?? []).map(p => ({
    id: p.id, kind: '对方承诺', body: p.text, revision: 1, speaker: p.speaker, houseId: version.houseId,
    visitId: 'synthetic-visit', checkId: 'synthetic-check',
  }));
  const prepared = prepareAnalysis(version, findings, []);
  const outgoing = JSON.stringify(prepared.material);
  for (const token of contract.expectedPiiTokens ?? []) {
    if (outgoing.includes(token)) throw new Error('样本包含未遮盖的合成身份信息，已终止外发。');
  }
  return prepared;
}

function score(contract, extracted, prepared, raw) {
  const { candidates, rejected } = validateAnalysis(prepared, contract.id, { requestId: contract.id, candidates: raw });
  const drafts = candidates.map(c => c.draft);
  const clauseById = new Map(prepared.grounding.map((s, i) => [s.id, extracted.segments[i].clauseNo]));
  const promiseChecks = (contract.promises ?? []).map(gold => {
    const draft = drafts.find(d => d.promiseId === gold.id);
    return {
      matchCorrect: draft?.comparison === gold.expectedMatch, expectsQuote: !!gold.expectedClauseNo,
      correctClause: !!gold.expectedClauseNo && clauseById.get(draft?.quote?.segmentId) === gold.expectedClauseNo,
    };
  });
  // Only cases with an explicit gold list participate in issue precision/recall.
  const annotated = Array.isArray(contract.expectedCommonIssues);
  const gold = new Set((contract.expectedCommonIssues ?? []).map(i => i.category + ':' + i.clauseNo));
  const predicted = annotated ? drafts.filter(d => d.category).map(d => d.category + ':' + clauseById.get(d.quote?.segmentId)) : [];
  const matched = new Set(predicted.filter(key => gold.has(key)));
  const quoteChecks = raw.filter(row => typeof row.quote === 'string').map(row => {
    const normalized = row.quote.replace(/\s/g, '');
    return {
      valid: Boolean(groundedQuote(prepared, row.segmentId, row.quote)),
      absentFromMaterial: !prepared.material.segments.some(s => s.text.replace(/\s/g, '').includes(normalized)),
    };
  });
  const fabricatedAccepted = drafts.filter(d => {
    if (!d.quote) return false;
    const original = prepared.grounding.find(s => s.id === d.quote.segmentId)?.original;
    return !original || original.slice(d.quote.start, d.quote.end) !== d.quote.text;
  }).length;
  // A nonempty accepted set or a genuinely labelled, correct empty result is usable.
  const valid = drafts.length > 0 || (raw.length === 0 && annotated && gold.size === 0 && promiseChecks.length === 0);
  return {
    valid, promiseChecks, goldIssueCount: gold.size, predIssueCount: predicted.length,
    matchedIssueCount: matched.size, quoteChecks, fabricatedAccepted, accepted: drafts.length, rejected,
  };
}

export async function evaluateSamples(samples, config, prices, options = {}) {
  const results = [];
  for (const { contract, extracted } of samples) {
    const start = Date.now();
    const prepared = prepareFixture(contract, extracted);
    const attempts = [];
    let reply;
    for (let number = 0; number < 2; number++) {
      const started = Date.now();
      try {
        reply = await analyzeWithOpenAI(prepared.material, config, options);
        attempts.push({ succeeded: true, latencyMs: Date.now() - started, usage: reply.usage, costUsd: priceAttempt(reply.usage, prices) });
        break;
      } catch (error) {
        attempts.push({
          succeeded: false, status: error.status, latencyMs: Date.now() - started, usage: error.usage, costUsd: priceAttempt(error.usage, prices),
        });
      }
    }
    const scores = score(contract, extracted, prepared, reply?.candidates ?? []);
    results.push({
      id: contract.id, scope: prepared.material.scope, readablePages: extracted.readablePages, failedPages: extracted.failedPages,
      attempts, succeeded: Boolean(reply), ...scores, valid: !!reply && scores.valid, latencyMs: Date.now() - start,
    });
  }
  return { provider: config.provider ?? 'openai', model: config.model, pricesPerMillionUsd: prices, samples: results, summary: computeMetrics(results) };
}
