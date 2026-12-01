import { createHash } from 'node:crypto';
import { AnalysisError, analyzeWithOpenAI, readAnalysisConfig } from './openai-analysis.mjs';

export { analyzeWithOpenAI, readAnalysisConfig };

const policyUrl = 'https://developers.openai.com/api/docs/guides/your-data';
const retention = '本机服务用 HTTPS 发送预览中的材料，仅在内存中暂存候选结果 5 分钟供重试。OpenAI API 默认不使用输入和输出训练模型，组织主动选择共享时例外。本次关闭为蒸馏或评测保存输出。滥用监控日志可能包含输入和输出，默认最多保留 30 天，法律要求或保护服务、第三方免受伤害时可能延长。部分模型的加密提示缓存最多保留 24 小时。';
const maxBodyBytes = 256 * 1024;
const cacheMs = 5 * 60_000;

function serviceInfo(config) {
  const version = createHash('sha256').update(JSON.stringify(['openai-chat-v1', config.model, retention, policyUrl])).digest('hex').slice(0, 16);
  return { available: Boolean(config.apiKey), provider: 'OpenAI', model: config.model, retention, policyUrl, policyVersion: version };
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

function respond(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

export function createAnalysisMiddleware({ config = readAnalysisConfig(), fetchImpl = fetch, timeoutMs = 45_000, maxConcurrent = 2 } = {}) {
  const info = serviceInfo(config);
  const recent = new Map();
  let calls = [];
  let active = 0;

  async function run(requestId, material) {
    const fingerprint = createHash('sha256').update(JSON.stringify(material)).digest('hex');
    const entry = recent.get(requestId) ?? { fingerprint };
    if (entry.fingerprint !== fingerprint) throw new AnalysisError(409, '发送内容已变化，请生成新的请求。');
    if (entry.task) return entry.task;
    const now = Date.now();
    calls = calls.filter(time => now - time < 60_000);
    if (active >= maxConcurrent || calls.length >= 12) throw new AnalysisError(429, '分析请求较多，请稍后重试。');
    clearTimeout(entry.expiry);
    calls.push(now);
    active++;
    recent.set(requestId, entry);
    entry.task = analyzeWithOpenAI(material, config, { fetchImpl, timeoutMs });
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
    if (req.url?.split('?')[0] !== '/api/contract-analysis') return next();
    try {
      const origin = localOrigin(req);
      if (req.method === 'GET') {
        if (origin && req.headers.origin && req.headers.origin !== origin) throw new AnalysisError(403, '请从本机同源页面查询服务。');
        return respond(res, 200, { ...info, available: info.available && Boolean(origin) });
      }
      if (req.method !== 'POST') throw new AnalysisError(405, '此接口支持查询状态和提交分析。');
      if (!origin || req.headers.origin !== origin) throw new AnalysisError(403, '仅接受本机同源页面的分析请求。');
      if (!info.available) throw new AnalysisError(503, '自动分析服务未启用。');
      const body = await readBody(req);
      const material = materialFrom(body, info.policyVersion);
      const result = await run(body.requestId, material);
      respond(res, 200, { requestId: body.requestId, ...result });
    } catch (error) {
      const safe = error instanceof AnalysisError ? error : new AnalysisError(500, '自动分析暂时不可用。');
      respond(res, safe.status, { error: safe.message, ...(safe.usage && { usage: safe.usage }) });
    }
  };
}
