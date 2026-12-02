import { validSelectionBrief } from '../src/core/selection-brief.ts';
import { createHash } from 'node:crypto';
import { AnalysisError, analyzeWithOpenAI, analyzeSelection, readAnalysisConfig } from './openai-analysis.mjs';

export { analyzeWithOpenAI, readAnalysisConfig };

import { processingNotice, providerDetails } from './providers.mjs';
const maxBodyBytes = 256 * 1024;
const cacheMs = 5 * 60_000;

function serviceInfo(config) {
  const provider = providerDetails(config);
  const policyUrl = provider?.policy || '';
  const retention = processingNotice(config);
  const version = createHash('sha256').update(JSON.stringify([provider?.name, config.model, retention, policyUrl])).digest('hex').slice(0, 16);
  return { available: Boolean(config.apiKey), provider: provider?.name || '未配置', model: config.model, retention, policyUrl, policyVersion: version };
}

function localOrigin(req) {
  const host = req.headers.host;
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return;
  if (Object.keys(req.headers).some(name => name === 'forwarded' || name.startsWith('x-forwarded-'))) return;
  return (req.socket.encrypted ? 'https://' : 'http://') + host.toLowerCase();
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new AnalysisError(415, '请使用 JSON 提交发送预览。');
  }
  const tooLarge = () => new AnalysisError(413, '发送内容过长，请选取较短的节选。');
  if (Number(req.headers['content-length']) > maxBodyBytes) throw tooLarge();
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBodyBytes) {
      req.resume();
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AnalysisError(400, '发送内容格式错误。');
  }
}

function onlyFields(object, fields) {
  return object !== null && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every(key => fields.includes(key));
}

function validateRows(rows, prefix, maximum) {
  if (Array.isArray(rows) && rows.length > maximum) throw new AnalysisError(413, '材料条数过多，请缩小核对范围。');
  if (!Array.isArray(rows)) return false;
  const seen = new Set();
  const pattern = prefix === 's' ? /^s[1-9]\d{0,6}$/ : /^p[1-9]\d{0,6}$/;
  for (const row of rows) {
    if (!onlyFields(row, ['id', 'text']) || typeof row.id !== 'string' || !pattern.test(row.id)
      || typeof row.text !== 'string' || !row.text.trim() || seen.has(row.id)) return false;
    seen.add(row.id);
  }
  return true;
}

function materialFrom(body, policyVersion) {
  if (!onlyFields(body, ['requestId', 'confirmed', 'policyVersion', 'scope', 'segments', 'promises'])
    || body.confirmed !== true || typeof body.policyVersion !== 'string'
    || typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(body.requestId)
    || !['full', 'excerpt', 'partial'].includes(body.scope)
    || !validateRows(body.segments, 's', 512) || !body.segments.length || !validateRows(body.promises, 'p', 64)) {
    throw new AnalysisError(400, '请检查发送预览并确认本次内容。');
  }
  if (body.policyVersion !== policyVersion) throw new AnalysisError(409, '服务配置已变化，请重新查看处理说明并确认。');
  const copyRows = rows => rows.map(({ id, text }) => ({ id, text }));
  return { scope: body.scope, segments: copyRows(body.segments), promises: copyRows(body.promises) };
}

function selectionFrom(body, policyVersion) {
  if (!onlyFields(body,['requestId','confirmed','policyVersion','summary']) || body.confirmed !== true ||
    typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(body.requestId) || !validSelectionBrief(body.summary)) {
    throw new AnalysisError(400, '请核对匿名选房摘要并确认发送。');
  }
  if (body.policyVersion !== policyVersion) throw new AnalysisError(409, '服务配置已变化，请重新查看处理说明。');
  return body.summary;
}

function respond(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

export function createAnalysisMiddleware({ config = readAnalysisConfig(), fetchImpl = fetch, timeoutMs = 45_000, maxConcurrent = 2, gate } = {}) {
  const info = serviceInfo(config);
  const recent = new Map();
  let calls = [];
  let active = 0;

  async function run(requestId, material, device, analyze) {
    const fingerprint = createHash('sha256').update(JSON.stringify(material)).digest('hex');
    const entry = recent.get(requestId) ?? { fingerprint };
    if (entry.fingerprint !== fingerprint) throw new AnalysisError(409, '发送内容已变化，请生成新的请求。');
    if (entry.task) return entry.task;
    const now = Date.now();
    calls = calls.filter(time => now - time < 60_000);
    if (active >= maxConcurrent || calls.length >= 12) throw new AnalysisError(429, '分析请求较多，请稍后重试。');
    gate?.reserve(device);
    clearTimeout(entry.expiry);
    calls.push(now);
    active++;
    recent.set(requestId, entry);
    entry.task = analyze(material, config, { fetchImpl, timeoutMs });
    try {
      return await entry.task;
    } catch (error) {
      // A retry with the same fingerprint may start a fresh provider attempt.
      delete entry.task;
      throw error;
    } finally {
      active--;
      entry.expiry = setTimeout(() => recent.delete(requestId), cacheMs);
      entry.expiry.unref();
    }
  }

  return async function analysisMiddleware(req, res, next) {
    const endpoint = req.url?.split('?')[0];
    const selection = endpoint === '/api/selection-analysis';
    if (!selection && endpoint !== '/api/contract-analysis') return next();
    try {
      const origin = gate ? gate.origin(req) : localOrigin(req);
      if (req.method === 'GET') {
        if (origin && req.headers.origin && req.headers.origin !== origin) throw new AnalysisError(403, '请从同源页面查询服务。');
        if (gate && origin && info.available) gate.identify(req,res);
        return respond(res, 200, { ...info, available: info.available && Boolean(origin) });
      }
      if (req.method !== 'POST') throw new AnalysisError(405, '此接口支持查询状态和提交分析。');
      if (!origin || req.headers.origin !== origin) throw new AnalysisError(403, '仅接受指定同源页面的分析请求。');
      if (!info.available) throw new AnalysisError(503, '自动分析服务未启用。');
      const body = await readBody(req);
      const material = selection ? selectionFrom(body, info.policyVersion) : materialFrom(body, info.policyVersion);
      const device = gate?.identify(req,res);
      const result = await run([endpoint, device, body.requestId].join('/'), material, device, selection ? analyzeSelection : analyzeWithOpenAI);
      respond(res, 200, { requestId: body.requestId, ...result });
    } catch (error) {
      const safe = error instanceof AnalysisError ? error : new AnalysisError(500, '自动分析暂时不可用。');
      respond(res, safe.status, { error: safe.message, ...(safe.usage && { usage: safe.usage }) });
    }
  };
}
