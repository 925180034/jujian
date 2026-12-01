import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { landlordQuestions } from '../src/landlord-checklist.ts';
import type { ContractItem, ContractVersion } from '../src/contract-model.ts';
import type { ViewState } from '../src/model.ts';

const seed = JSON.parse(readFileSync(new URL('../experiments/tenant-trials/demo-archive.json', import.meta.url),'utf8'));
function fixture(): ViewState {
  const finding = seed.findings.find((f: {kind: string}) => f.kind === '对方承诺');
  const house = seed.houses.find((h: {id: string}) => h.id === finding.houseId);
  const visit = seed.visits.find((v: {id: string}) => v.id === finding.visitId);
  return { house, houses: seed.houses, visits: [{visit, checks: seed.checks.filter((c: {visitId: string})=>c.visitId===visit.id), findings: [finding]}], findings: [finding], checks: [], todos: [], contracts: [], contractItems: [], analyses: [] };
}

test('未导入合同时从现场承诺生成可发的问句，按待办来源去重', () => {
  const data = fixture();
  const f = data.findings[0];
  data.todos = [{ id:'t',houseId: f.houseId,visitId:f.visitId,source:{kind:'finding',id:f.id}, label:f.body,context:'对方承诺',done:false,createdAt:1,revision:1,replies:[]}];
  const rows = landlordQuestions(data);
  assert.equal(rows.length,1);
  assert.ok(rows[0].includes(f.body));
  assert.match(rows[0], /首次到访/);
  data.todos[0].done=true;
  assert.equal(landlordQuestions(data).length,1);
});

test('只带本房当前版本的未核实问题，保留原句来源、现场承诺及不同版本状态', () => {
  const data=fixture(), f=data.findings[0];
  const v: ContractVersion = { id:'v2', houseId:f.houseId,source:'paste',scope:'excerpt',number:2,createdAt:2,segments:[{id:'s',text:'协商维修。'}] };
  data.contracts=[v,{...v,id:'v1',number:1}];
  const item: ContractItem = { id:'item',houseId:f.houseId,versionId:v.id,attention:'重点关注',question:'谁负责安排维修？',promiseId:f.id,promiseRevision:f.revision,promiseText:f.body,quote:{versionId:'v2',segmentId:'s',text:'协商维修',start:0,end:4},verified:false,revision:1,contentRevision:1,history:[],replies:[] };
  data.contractItems=[item,{...item,versionId:'v1',question:'旧版问题'}, {...item,houseId:'other',question:'另一房的问题'}];
  const rows=landlordQuestions(data);
  assert.equal(rows.length,1);
  assert.ok(rows[0].includes(f.body));
  assert.match(rows[0], /V2 第 1 段.*协商维修/);
  item.verified=true;
  item.history.push({id:'h',action:'verify',basis:'口头答复',note:'电话确认',createdAt:1});
  assert.match(landlordQuestions(data)[0], /写进合同/);
  item.history.push({id:'h2',action:'verify',basis:'补充约定',note:'补充约定第2项',createdAt:2});
  assert.deepEqual(landlordQuestions(data),[]);
  data.visits[0].findings[0]={...f,revision:f.revision+1,body:'后来确认了新的维修日期'};
  assert.match(landlordQuestions(data)[0],/新的维修日期/);
});
