import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContractVersion } from '../src/contract-model.ts';
import type { Finding } from '../src/model.ts';
import { prepareAnalysis, validateAnalysis } from '../src/analysis-grounding.ts';

const raw = '🔑 第 04 条　出租人：林明，租赁地址：桂花里 3 号楼 402，联系电话：13800138001。由林明负责  空调维修。';
const version: ContractVersion = {
  houseId: 'local-house', id: 'local-version', number: 2, source: 'pdf', scope: 'partial', createdAt: 7,
  filename: '林明的租约.pdf', originalFile: new Blob(['本机文件']), pageCount: 3,
  segments: [
    { id: 'local-first', page: 1, text: raw },
    { id: 'local-third', page: 3, text: '押金于退房后 3 个工作日内归还。' },
  ],
  failedPages: [{ page: 2, reason: '本机读取错误' }],
};
const finding: Finding = {
  id: 'local-promise', houseId: version.houseId, visitId: 'local-visit', checkId: 'local-check',
  kind: '对方承诺', body: '林明和小周承诺蓝房子月租 2500元，另联系 test@example.com。',
  speaker: '小周（房东）', photo: new Blob(['本机照片']), createdAt: 3, updatedAt: 4, revision: 2,
};
const issue = {
  category: '维修责任', attention: '需要确认', question: '维修费由谁承担？', reason: '维修费用还需确认。',
  segmentId: 's1', quote: '负责 空调维修。',
};
const absent = {
  promiseId: 'p1', comparison: '当前材料未找到', attention: '需要确认',
  question: '月租能写进合同吗？', reason: '本次阅读范围内未找到对应约定。',
};
const requestId = 'request-id';
const reply = (...candidates: unknown[]) => ({ requestId, candidates });

test('外发字段限于已选正文和临时编号，合同、承诺之间共用姓名和自定义遮盖', () => {
  const prepared = prepareAnalysis(version, [finding], ['蓝房子']);
  const wire = JSON.stringify(prepared.material);
  for (const secret of [
    '林明', '小周', '桂花里', '13800138001', '蓝房子', 'test@example.com', 'local-', '本机', '.pdf',
  ]) assert.ok(!wire.includes(secret), secret);
  assert.deepEqual(prepared.material.segments.map(s => s.id), ['s1', 's2']);
  assert.deepEqual(prepared.material.promises.map(p => p.id), ['p1']);
  assert.match(wire, /2500元/);
  assert.match(wire, /第 04 条/);
  assert.match(wire, /空调维修/);
  assert.deepEqual(prepared.sources, {
    houseId: version.houseId, versionId: version.id, segmentIds: ['local-first', 'local-third'],
    scope: 'partial', promises: [{ id: 'local-promise', revision: 2 }],
  });
});

test('保留金额和日期，遮盖身份证、带分隔符的卡号、房名和文本中的详细地址', () => {
  const text = '2026年12月01日，押金 2500 元，青杉房，11010119900101123X，6222 0210 0111 2222 333，上海市静安区青桐路88号402室。';
  const input = { ...version, segments: [{ id: 'local-first', text }] };
  const sent = prepareAnalysis(input, [], [], undefined, '青杉房').material.segments[0].text;
  for (const secret of ['青杉房', '110101', '6222', '青桐路', '402室']) assert.ok(!sent.includes(secret), secret);
  for (const term of ['2026年12月01日', '2500 元']) assert.ok(sent.includes(term));
});

test('选择段落后收窄全文范围，拦截其他房屋的承诺、观察和不存在的段', () => {
  const full = { ...version, scope: 'full' as const };
  const prepared = prepareAnalysis(full, [], [], ['local-third']);
  assert.deepEqual(prepared.material, {
    scope: 'excerpt', segments: [{ id: 's1', text: '押金于退房后 3 个工作日内归还。' }], promises: [],
  });
  assert.deepEqual(prepared.sources.segmentIds, ['local-third']);
  assert.throws(() => prepareAnalysis(version, [{ ...finding, houseId: 'other' }], []));
  assert.throws(() => prepareAnalysis(version, [{ ...finding, kind: '现场观察' }], []));
  assert.throws(() => prepareAnalysis(version, [finding, finding], []));
  assert.throws(() => prepareAnalysis(version, [], [], ['missing']));
  assert.throws(() => prepareAnalysis(version, [], [], []));
});

test('容忍排版空白和完整遮盖符，跨过表情后的引文按原文 UTF-16 区间回读', () => {
  const prepared = prepareAnalysis(version, [finding], []);
  const sent = prepared.material.segments[0].text;
  const quote = sent.slice(sent.lastIndexOf('由')).replace(/ +/g, '\n');
  const result = validateAnalysis(prepared, requestId, reply(
    { ...issue, quote },
    { ...issue, category: undefined, promiseId: 'p1', comparison: '表述有差异', quote },
  ));
  assert.equal(result.rejected, 0);
  assert.equal(result.candidates.length, 2);
  for (const candidate of result.candidates) {
    assert.deepEqual(candidate.draft.quote, {
      versionId: version.id, segmentId: 'local-first', start: raw.lastIndexOf('由'), end: raw.length,
      text: '由林明负责  空调维修。',
    });
    assert.equal(candidate.reason, issue.reason);
  }
  assert.equal(result.candidates[1].draft.promiseId, 'local-promise');
  assert.equal(result.candidates[1].draft.promiseRevision, 2);
});

test('拦截虚构、跨段、非唯一、过短、只含遮盖符、从遮盖符内部开始的引文', () => {
  const material: ContractVersion = {
    ...version, segments: [
      { id: 'a', text: '约定维修。重复原句。示例名称承担维修费用。重复 原句。押金额度。' },
      { id: 'b', text: '双方协商。押金额度。' },
    ],
  };
  const prepared = prepareAnalysis(material, [], ['示例名称']);
  const sent = prepared.material.segments[0].text;
  const mask = sent.slice(sent.indexOf('重复原句。') + 5, sent.indexOf('承担维修费用'));
  const bad = [
    '免费更换所有家电', '押金额度。双方协商。', '重复原句', '押金额度', '维修。', mask, mask.slice(1) + '承担维修费用',
  ];
  const result = validateAnalysis(prepared, requestId, reply(...bad.map(quote => ({ ...issue, quote }))));
  assert.deepEqual(result, { candidates: [], rejected: bad.length });
});

test('当前材料未找到必须关联已选承诺且没有引文，缺失字段和错请求不能充当空结果', () => {
  const prepared = prepareAnalysis(version, [finding], [], ['local-third']);
  const ok = validateAnalysis(prepared, requestId, reply(absent));
  assert.equal(ok.rejected, 0);
  assert.equal(ok.candidates[0].draft.comparison, '当前材料未找到');
  assert.equal(ok.candidates[0].draft.quote, undefined);
  assert.equal(prepared.sources.scope, 'partial');
  for (const bad of [null, {}, [], { requestId }, { requestId, candidates: null }, { requestId: 'other', candidates: [] }]) {
    assert.throws(() => validateAnalysis(prepared, requestId, bad));
  }
  assert.deepEqual(validateAnalysis(prepared, requestId, reply()), { candidates: [], rejected: 0 });
  for (const bad of [
    null, '候选文本', { ...absent, promiseId: 'p2' }, { ...absent, category: '维修责任' },
    { ...absent, comparison: '未找到条款' }, { ...absent, quote: '合同原句' }, { ...absent, segmentId: 's1' },
    { ...issue, quote: undefined }, { ...issue, attention: '普通' }, { ...issue, question: '' },
    { ...issue, reason: null }, { ...issue, category: '其他事项' }, { ...issue, segmentId: 'unknown' },
    { ...absent, reason: '根据《民法典》第七百条，该合同违法无效。' },
  ]) assert.deepEqual(validateAnalysis(prepared, requestId, reply(bad)), { candidates: [], rejected: 1 });
});

test('相同原句在选段顺序改变后保持同一个事项身份，同一承诺的冲突结果全部拦截', () => {
  const candidate = { ...issue, segmentId: 's2', quote: '押金于退房后' };
  const all = prepareAnalysis(version, [finding], []);
  const selected = prepareAnalysis(version, [finding], [], ['local-third']);
  const getKey = (result: ReturnType<typeof validateAnalysis>) => result.candidates[0].key;
  assert.equal(getKey(validateAnalysis(all, requestId, reply(candidate))),
    getKey(validateAnalysis(selected, requestId, reply({ ...candidate, segmentId: 's1' }))));
  const conflict = { ...candidate, category: undefined, promiseId: 'p1', comparison: '文字相符' };
  assert.deepEqual(validateAnalysis(all, requestId, reply(absent, conflict)), { candidates: [], rejected: 2 });
});

test('只发送节选时也能遮盖在其他页识别的姓名，称谓粘连和正文中的档案编号留在本机', () => {
  const input = {
    ...version, segments: [
      { id: 'local-first', text: '联系人：沈安。' },
      { id: 'local-third', text: '沈安曾答应唐青维修房屋，回访编号 local-promise。' },
    ],
  };
  const prepared = prepareAnalysis(input, [{ ...finding, speaker: '中介唐青', body: '唐青说沈安可负责。' }], [], ['local-third']);
  const sent = JSON.stringify(prepared.material);
  for (const value of ['沈安', '唐青', 'local-promise', '联系人']) assert.ok(!sent.includes(value), value);
});

test('节选候选不能把当前材料的未找到升级成全文断言，法律判断、法规链接和超长字段回退手动', () => {
  const prepared = prepareAnalysis(version, [finding], []);
  for (const bad of [
    { ...absent, question: '为何整份合同都没有提到维修义务？' },
    { ...issue, reason: '这种约定当然无效。' },
    { ...issue, reason: '官方认定见 https://example.invalid/。' },
    { ...issue, question: '谁'.repeat(601) },
    { ...issue, reason: '问'.repeat(1201) },
  ]) assert.deepEqual(validateAnalysis(prepared, requestId, reply(bad)), { candidates: [], rejected: 1 });
});

test('问法和原因中的直接引文也须来自本条依据，原文位置由本机段号提供', () => {
  const prepared = prepareAnalysis(version, [finding], []);
  for (const extra of [
    { reason: '合同写的是「损坏后一律免费更换」，所以要再问。' },
    { question: '为什么第 19 页要求租客补交押金？' },
    { reason: '原文：双方永远不得退租。' },
  ]) assert.deepEqual(validateAnalysis(prepared, requestId, reply({ ...issue, ...extra })), { candidates: [], rejected: 1 });
  const verified = validateAnalysis(prepared, requestId, reply({ ...issue, question: '“空调维修”包括哪些费用？' }));
  assert.equal(verified.candidates.length, 1);
  const promised = validateAnalysis(prepared, requestId, reply({ ...absent, question: '「月租 2500元」可以写进补充约定吗？' }));
  assert.equal(promised.candidates.length, 1);
});
