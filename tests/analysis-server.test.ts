import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createAnalysisMiddleware, readAnalysisConfig } from '../server/contract-analysis.mjs';

const origin = 'http://localhost:5173';
const config = { apiKey: 'test-server-secret', model: 'gpt-4o-mini' };
const input = {
  scope: 'excerpt',
  segments: [{ id: 's1', text: '维修由双方商议。' }],
  promises: [{ id: 'p1', text: '由出租方负责。' }],
};
const candidate = {
  promiseId: 'p1', comparison: '表述有差异', attention: '需要确认',
  segmentId: 's1', quote: '维修由双方商议。', question: '能否明确由谁承担维修费用？', reason: '承诺与条款的责任分配不同。',
};
function providerReply() {
  return Response.json({
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ candidates: [candidate] }) } }],
    usage: { prompt_tokens: 180, completion_tokens: 49, prompt_tokens_details: { cached_tokens: 32 } },
  });
}

// Use the same streamed request interface as Connect without binding a port.
async function call(handler: Function, method: string, body?: unknown, options: {
  headers?: Record<string, string | undefined>, remote?: string, chunks?: string[], path?: string,
} = {}) {
  const req = Object.assign(Readable.from((options.chunks ?? (body === undefined ? [] : [JSON.stringify(body)])).map(s => Buffer.from(s))), {
    method, url: options.path ?? '/api/contract-analysis', socket: { remoteAddress: options.remote ?? '127.0.0.1' },
    headers: { host: 'localhost:5173', origin, 'content-type': 'application/json', ...options.headers },
  });
  let status = 0;
  let headers: Record<string, string> = {};
  let output: any;
  await handler(req, {
    writeHead(code: number, values: Record<string, string>) { status = code; headers = values; },
    end(value: string) { output = JSON.parse(value); },
  }, () => assert.fail('分析路由意外放行'));
  return { status, headers, output };
}
async function confirmed(handler: Function) {
  const { output } = await call(handler, 'GET');
  return { requestId: 'test-request-123', confirmed: true, policyVersion: output.policyVersion, ...input };
}

test('capability check reads only server configuration, binds consent to the model, and keeps unconfigured analysis offline', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return providerReply(); };
  const disabled = createAnalysisMiddleware({ config: readAnalysisConfig({}), fetchImpl });
  const info = await call(disabled, 'GET');
  assert.equal(info.output.available, false);
  assert.equal((await call(disabled, 'POST', await confirmed(disabled))).status, 503);
  assert.equal(calls, 0);
  for (const variable of ['LLM_BASE_URL', 'OPENAI_BASE_URL']) {
    const remote = readAnalysisConfig({ LLM_API_KEY: config.apiKey, [variable]: 'https://elsewhere.test/v1' });
    assert.equal((await call(createAnalysisMiddleware({ config: remote, fetchImpl }), 'GET')).output.available, false);
  }

  const enabled = createAnalysisMiddleware({ config: readAnalysisConfig({ OPENAI_API_KEY: config.apiKey }), fetchImpl });
  const capability = await call(enabled, 'GET');
  assert.equal(capability.output.available, true);
  assert.match(capability.output.policyUrl, /^https:\/\/developers\.openai\.com\//);
  assert.match(capability.output.retention, /30 天/);
  assert.match(JSON.stringify(capability.headers), /no-store/);
  assert.equal(JSON.stringify(capability.output).includes(config.apiKey), false);
  const changed = createAnalysisMiddleware({ config: { ...config, model: 'another-model' }, fetchImpl });
  assert.equal((await call(changed, 'POST', await confirmed(enabled))).status, 409);
  assert.equal(calls, 0);
});

test('a confirmed request transmits exactly the approved material once and does not forward local identifiers or user-controlled settings', async () => {
  const outbound: { url: string, options: RequestInit }[] = [];
  const handler = createAnalysisMiddleware({ config, fetchImpl: async (url: string, options: RequestInit) => {
    outbound.push({ url, options });
    return providerReply();
  } });
  const body = await confirmed(handler);
  const { status, output } = await call(handler, 'POST', body);
  assert.equal(status, 200);
  assert.deepEqual(output, { requestId: body.requestId, candidates: [candidate], usage: { inputTokens: 180, outputTokens: 49, cachedInputTokens: 32 } });
  const { url, options } = outbound[0];
  assert.equal(url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(options.redirect, 'error');
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + config.apiKey);
  const sent = JSON.parse(String(options.body));
  assert.equal(sent.model, config.model);
  assert.equal(sent.store, false);
  assert.ok(sent.max_completion_tokens > 0);
  assert.deepEqual(sent.messages.map((m: any) => m.role), ['system', 'user']);
  assert.equal(sent.messages[0].content.includes(input.promises[0].text), false);
  assert.deepEqual(JSON.parse(sent.messages[1].content), input);
  assert.equal(String(options.body).includes(body.requestId), false);
  assert.deepEqual((await call(handler, 'POST', body)).output, output);
  assert.equal((await call(handler, 'POST', { ...body, promises: [] })).status, 409);
  assert.equal(outbound.length, 1);
});

test('remote, cross-origin, malformed and unconfirmed requests cannot start external processing', async () => {
  let calls = 0;
  const handler = createAnalysisMiddleware({ config, fetchImpl: async () => { calls++; return providerReply(); } });
  const body = await confirmed(handler);
  assert.equal((await call(handler, 'GET', undefined, { remote: '192.0.2.1' })).output.available, false);
  assert.equal((await call(handler, 'GET', undefined, { headers: { origin: 'http://elsewhere.test' } })).status, 403);
  for (const options of [
    { remote: '192.0.2.1' }, { headers: { host: 'arbitrary.test', origin: 'http://arbitrary.test' } },
    { headers: { origin: 'http://elsewhere.test' } }, { headers: { origin: undefined } },
    { headers: { 'x-forwarded-for': '192.0.2.1' } },
  ]) assert.equal((await call(handler, 'POST', body, options)).status, 403);
  for (const invalid of [
    { ...body, confirmed: false }, { ...body, scope: 'missing' }, { ...body, filename: 'private.pdf' },
    { ...body, segments: [{ id: 's1', text: '条款', houseId: 'private' }] },
    { ...body, promises: [{ id: 'real-private-record', text: '承诺' }] },
    { ...body, segments: [input.segments[0], input.segments[0]] },
  ]) assert.equal((await call(handler, 'POST', invalid)).status, 400);
  assert.equal((await call(handler, 'POST', undefined, { chunks: ['{'] })).status, 400);
  assert.equal((await call(handler, 'POST', body, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call(handler, 'POST', undefined, { chunks: ['a'.repeat(150_000), 'b'.repeat(150_000)] })).status, 413);
  assert.equal(calls, 0);
});

test('a cached retry stays available after exhausting the rolling limit for new provider attempts', async () => {
  let attempts = 0;
  const handler = createAnalysisMiddleware({ config, fetchImpl: async () => { attempts++; return providerReply(); } });
  const body = await confirmed(handler);
  for (let number = 0; number < 12; number++) {
    assert.equal((await call(handler, 'POST', { ...body, requestId: 'run-' + number })).status, 200);
  }
  assert.equal((await call(handler, 'POST', { ...body, requestId: 'run-12' })).status, 429);
  assert.equal((await call(handler, 'POST', { ...body, requestId: 'run-0' })).status, 200);
  assert.equal(attempts, 12);
});

test('simultaneous retries share an in-flight response, and additional independent analyses respect concurrency limits', async () => {
  const pending = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  let calls = 0;
  const handler = createAnalysisMiddleware({ config, maxConcurrent: 1, fetchImpl: async () => {
    calls++; started.resolve(); return pending.promise;
  } });
  const body = await confirmed(handler);
  const first = call(handler, 'POST', body);
  await started.promise;
  const repeat = call(handler, 'POST', body);
  assert.equal((await call(handler, 'POST', { ...body, requestId: 'test-request-456' })).status, 429);
  pending.resolve(providerReply());
  assert.equal((await first).status, 200);
  assert.equal((await repeat).status, 200);
  assert.equal(calls, 1);
});

test('timeout, throttling, and malformed provider responses allow retry without revealing upstream content', async () => {
  let attempts = 0;
  const handler = createAnalysisMiddleware({ config, timeoutMs: 15, fetchImpl: async (_url: string, options: RequestInit) => {
    attempts++;
    if (attempts === 1) return new Promise<Response>((_resolve, reject) => {
      options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true });
    });
    if (attempts === 2) return new Response('private-upstream-error', { status: 429 });
    if (attempts === 3) return Response.json({ choices: [{ message: { content: 'private-upstream-error' } }], usage: { prompt_tokens: 60, completion_tokens: 8 } });
    return providerReply();
  } });
  const body = await confirmed(handler);
  for (const expected of [504, 429, 502, 200]) {
    const response = await call(handler, 'POST', body);
    assert.equal(response.status, expected);
    assert.equal(JSON.stringify(response.output).includes('private-upstream-error'), false);
    if (expected === 502) assert.deepEqual(response.output.usage, { inputTokens: 60, outputTokens: 8 });
  }
  assert.equal(attempts, 4);
});


test('选房分析仅接收确认过的匿名枚举，输出必须指向提交的事实', async () => {
  const path = {path:'/api/selection-analysis'};
  const summary = {priorities:['quiet'], homes:[
    {id:'H1',facts:[{topic:'quiet',state:'observed-negative'}]},
    {id:'H2',facts:[{topic:'quiet',state:'unknown'}]}
  ]};
  let output = {topics:['quiet']};
  let calls = 0;
  const middleware = createAnalysisMiddleware({config,fetchImpl:async (_url:string, options:RequestInit) => {
    calls++;
    const received = JSON.parse(JSON.parse(String(options.body)).messages[1].content);
    assert.deepEqual(received,summary);
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
  }});
  const info = (await call(middleware,'GET',undefined,path)).output;
  const body = {requestId:'selection-1',confirmed:true,policyVersion:info.policyVersion,summary};
  assert.equal((await call(middleware,'POST',{...body,confirmed:false},path)).status,400);
  assert.equal((await call(middleware,'POST',{...body,summary:{...summary,address:'私密地址'}},path)).status,400);
  assert.equal(calls,0);
  assert.deepEqual((await call(middleware,'POST',body,path)).output.topics,['quiet']);
  assert.deepEqual((await call(middleware,'POST',body,path)).output.topics,['quiet']);
  assert.equal(calls,1);
  output = {topics:['invented']};
  assert.equal((await call(middleware,'POST',{...body,requestId:'selection-2'},path)).status,502);
});
