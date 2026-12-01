import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions, compareCharacters } from '../src/contract-comparison.ts';
import { pasteContract } from '../src/contract-input.ts';
import type { ContractVersion } from '../src/contract-model.ts';

function version(text: string, number: number): ContractVersion {
  return { ...pasteContract(text), id: `v${number}`, number, createdAt: number, houseId: 'a' };
}

test('新增、移除与修改按原文顺序对齐，引用能回到两个版本的准确位置', () => {
  const old = version('租期一年。\n电费自理。\n钥匙两把。\n退还剩余押金。\n盖章。', 1);
  const next = version('租期一年。\n钥匙两把。\n三天内退还剩余押金。\n盖章。\n联系人另附。', 2);
  const rows = compareVersions(old, next);
  assert.deepEqual(rows.map(r => [r.before?.text, r.after?.text]), [['电费自理。', undefined], ['退还剩余押金。','三天内退还剩余押金。'],[undefined,'联系人另附。']]);
  for (const row of rows) for (const [v, q] of [[old, row.before], [next, row.after]] as const) {
    if (q) assert.equal(v.segments.find(s => s.id === q.segmentId)?.text.slice(q.start, q.end), q.text);
  }
  assert.throws(() => compareVersions(old, { ...next, houseId: 'b' }));
});

test('PDF 页内换行与重复行均保留原句在各页的偏移', () => {
  const old = { ...version('', 1), segments: [{id: 'p1', page: 1, text: '相同\n相同\n押金七日退'}] };
  const next = { ...version('', 2), segments: [{id: 'p3', page: 3, text: '相同\n相同\n押金三日退'}] };
  const [row] = compareVersions(old, next);
  assert.deepEqual(row.before, {versionId:'v1', segmentId:'p1', start:6, end:11, text:'押金七日退'});
  assert.equal(row.after?.segmentId,'p3');
  assert.deepEqual(compareCharacters('押金七日退', '押金三日退'), [ ['same','押金'],['remove','七'],['add','三'],['same','日退'] ]);
});

test('长材料、重复段落和 Unicode 文本仍可重建两版文字', () => {
  const text = '第七条维修🚪'.repeat(14000);
  for (const [a,b] of [[text+'甲',text+'乙'],['🚦由甲承担，由乙负责。','🚧由乙承担，由甲负责。'],['','附录'],['旧文','']]) {
    const parts = compareCharacters(a,b);
    assert.equal(parts.filter(([kind]) => kind !== 'add').map(([,s])=>s).join(''),a);
    assert.equal(parts.filter(([kind]) => kind !== 'remove').map(([,s])=>s).join(''),b);
    assert.ok(parts.every(([,s]) => s.isWellFormed()));
  }
  const many = Array.from({length:2400}, (_,i)=> `第${i}段`);
  const changed = compareVersions(version(['旧首行', ...many, '旧末行'].join('\n'),1), version(['新首行',...many,'新末行'].join('\n'),2));
  assert.equal(changed.length,2);
});
