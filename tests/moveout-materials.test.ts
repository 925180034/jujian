import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import 'fake-indexeddb/auto';
import {IDBFactory} from 'fake-indexeddb';
import {createHouse, createContract, saveFinding, setRentalPhase, saveContractItem, recordContractReply} from '../src/store.ts';
import {exportEvidenceReport, defaultReportSections} from '../src/evidence-report.ts';
import {saveHouseLedger,saveHouseRiskBook} from '../src/platform/house-records.ts';
import {catalogVersion} from '../src/core/risk-book.ts';
import {saveEvidence} from '../src/platform/tenancy-evidence.ts';
beforeEach(()=>{globalThis.indexedDB=new IDBFactory();});
const options={...defaultReportSections,moveoutMaterials:true};
const pdf=new Blob(['%PDF-1.5\ndocument-content'],{type:'application/pdf'});
async function fixture() {
  await createHouse('a','v','测试房屋');
  await saveFinding({id:'f',houseId:'a',visitId:'v',checkId:'v/0',body:'拍下了墙角',kind:'现场观察',speaker:''},0);
  await createContract('a','c',{source:'pdf',filename:'签约 & 北墙.pdf',scope:'full',pageCount:1,originalFile:pdf,segments:[{id:'s',page:1,text:'按记录结算。'}]});
  await saveContractItem('a','c','i',{question:'哪些费用？',attention:'信息提示',category:'额外费用'},0);
  await recordContractReply('a','c','i','r','房东回复逐项提供明细',1);
  await setRentalPhase('a','movein','看房中');
  await saveEvidence({id:'h',houseId:'a',phase:'movein',at:100,place:'厨房',note:'已交钥匙'});
  await saveHouseLedger('a',{events:[
    {id:'p',kind:'depositPaid',on:'2026-10-01',enteredAt:20,source:'我记得交过',cents:10000},
    {id:'d',kind:'deduction',on:'2026-12-02',enteredAt:30,source:'对方提到清洁费',cents:120},
    {id:'void',kind:'void',target:'d',on:'2026-12-03',enteredAt:40,source:'录错'},
  ]});
  await saveHouseRiskBook('a',{tags:[],events:[
    {id:'e',ruleId:'LIVE-02',stage:'LIVE',status:'待核实',fact:'等房东回复',material:'以后要补工单',at:60,catalogVersion},
  ]});
}

test('退租目录按已选真实记录列出结算材料、有来源链接及缺口，撤回扣款和文字备注不能充作凭据',async()=>{
  await fixture();
  const report=await (await exportEvidenceReport('a',options)).text();
  const dir=report.split('<h2>退租材料目录</h2>')[1]?.split('</section>')[0];
  assert.ok(dir);
  for (const name of ['合同原件','押金流水','入住及退租交接','报修材料','扣款明细','沟通答复'])assert.ok(dir.includes(name),name);
  assert.match(dir,/1 笔押金流水/); assert.match(dir,/待补付款或退款凭证/);assert.match(dir,/待补退租交接记录/);
  assert.match(dir,/待补工单、收据或现场材料/);assert.match(dir,/暂无有效扣款明细/);
  assert.match(dir,/1 条已保存答复/);
  for(const [,target] of dir.matchAll(/href="#([^"]+)"/g))assert.ok(report.includes('id="'+target+'"'),target);
  assert.doesNotMatch(report,/data:application\/pdf;base64,/);
  const embedded=await(await exportEvidenceReport('a',{...options,contractOriginals:true})).text();
  assert.ok(embedded.includes('download="签约 &amp; 北墙.pdf"'));
  assert.ok(embedded.includes('data:application/pdf;base64,'+Buffer.from(await pdf.arrayBuffer()).toString('base64')));
});

test('未选来源不泄露该组记录、文件名、条数或二进制；粘贴合同可列版本但永不算作原文件',async()=>{
  await fixture();
  const report=await(await exportEvidenceReport('a',{...options,ledger:false,contracts:false,visits:false,risks:false,contractOriginals:true})).text();
  assert.doesNotMatch(report,/签约 &amp; 北墙|data:application\/pdf;base64,|1 笔押金流水|已交钥匙|我记得交过/);
  await createHouse('b','vb','二号房');
  await createContract('b','cb',{source:'paste',scope:'excerpt',segments:[{id:'s',text:'手写条款'}]});
  const pasted=await(await exportEvidenceReport('b',{...options,contractOriginals:true})).text();
  assert.match(pasted,/待补合同原文件/);assert.doesNotMatch(pasted,/download=/);
});

test('照片合同与 Word 版本分别保留原文件字节，导出文件名按真实格式收尾',async()=>{
  const {syntheticWord} = await import('./word-fixture.ts');
  const word=syntheticWord();
  const image=new Blob([new Uint8Array([255,216,255,2,3])],{type:'image/jpeg'});
  await createHouse('h','v','其他版本');
  await createContract('h','word',{source:'docx',scope:'full',filename:'合同 & 调整.docx',segments:[{id:'word-p1',text:'正文'}],originalFile:word});
  await createContract('h','scan',{source:'image',scope:'full',filename:'租约.html',pageCount:1,
    segments:[{id:'s',page:1,text:'校过的租期',transcription:'manual',reviewed:true}],originalFile:image});
  const report=await(await exportEvidenceReport('h',{...options,contractOriginals:true})).text();
  assert.ok(report.includes('download="合同 &amp; 调整.docx"'));
  assert.ok(report.includes('download="租约.html.jpg"'));assert.ok(!report.includes('download="租约.html"'));
  for(const file of [image,word])assert.ok(report.includes('data:'+file.type+';base64,'+Buffer.from(await file.arrayBuffer()).toString('base64')));
});

test('多个获选版本与照片共用 64 MiB 报告总上限，取消原件后仍能导出目录',async()=>{
  await createHouse('h','v','容量');
  const block = new Blob([new Uint8Array(1024*1024)]);
  const medium = new Blob(['%PDF-',...Array(12).fill(block)],{type:'application/pdf'});
  for(const id of ['one','two']) await createContract('h',id,{source:'pdf',scope:'full',pageCount:1,
    segments:[{id:'p',page:1,text:'示例'}],filename:'房屋.pdf',originalFile:medium});
  const photo=new Blob([new Uint8Array([255,216,255,0])],{type:'image/jpeg'});
  const photoFile=new Blob([photo,...Array(24).fill(block)],{type:'image/jpeg'});
  await saveFinding({houseId:'h',visitId:'v',checkId:'v/0',id:'f',kind:'现场观察',body:'交接照片',speaker:'',photo,
    photoOriginal:{name:'北墙.jpg',file:photoFile,importedAt:20}},0);
  await assert.rejects(exportEvidenceReport('h',{...options,contractOriginals:true,photoOriginals:true}), /64 MiB/);
  assert.match(await(await exportEvidenceReport('h',options)).text(),/已登记 2 份合同原文件/);
});

test('只选账本或核验时保留自填事实和引用位置，隐藏未选来源原话、位置、合同文件名及自动生成的交接描述', async () => {
  const {legacyDepositEvent} = await import('../src/core/rental-ledger.ts');
  await createHouse('p','v','范围试用');
  const note='房东私下的联系电话 1234567';
  await saveFinding({houseId:'p',visitId:'v',checkId:'v/0',kind:'对方承诺',id:'finding',speaker:'房东',body:note},0);
  const clause='合同内识别码-保密';
  await createContract('p','c',{source:'pdf',filename:'名字和住址-不外发.pdf',scope:'full',pageCount:1,originalFile:pdf,segments:[{id:'s',page:1,text:clause}]});
  const proof={kind:'finding' as const,id:'finding',revision:1,label:note};
  await saveHouseRiskBook('p',{tags:[],events:[{id:'rk',ruleId:'LIVE-02',stage:'LIVE',status:'待核实',
    fact:'我已登记报修',material:'我填的工单号',at:10,catalogVersion,proof,
    quote:{versionId:'c',segmentId:'s',start:0,end:clause.length,text:clause}}]});
  await setRentalPhase('p','movein','看房中');
  const handover={id:'h',houseId:'p',phase:'movein' as const,at:100,place:'404私人位置',note:'交接便条保密',deposit:222};
  await saveEvidence(handover);
  await saveHouseLedger('p',{events:[
    {id:'paid',kind:'depositPaid',cents:18000,on:'2026-01-01',enteredAt:1,source:'用户填写的支付事实',proof},
    {id:'refund',kind:'refund',cents:100,on:'2026-01-02',enteredAt:2,source:'到账',
      proof:{kind:'contract',id:'c',label:'名字和住址-不外发.pdf'}},
    legacyDepositEvent(handover,'legacy',101),
  ]});
  const restricted={...options,visits:false,contracts:false,todos:false};
  for(const [risks,ledger] of [[true,false],[false,true],[true,true]]) {
    const report=await(await exportEvidenceReport('p',{...restricted,risks,ledger})).text();
    for(const raw of [note,clause,'名字和住址-不外发.pdf','404私人位置','交接便条保密'])assert.ok(!report.includes(raw),raw);
    if (risks){assert.ok(report.includes('我已登记报修'));assert.ok(report.includes('我填的工单号'));assert.match(report,/合同 V1 · 第 1 页/);}
    if (ledger){assert.ok(report.includes('用户填写的支付事实'));assert.match(report,/180 元/);}
    assert.match(report,/来源未附/);
  }
  const visitOnly = await(await exportEvidenceReport('p',{...restricted,visits:true})).text();
  assert.ok(visitOnly.includes(note)); assert.ok(visitOnly.includes('404私人位置'));
  assert.ok(!visitOnly.includes(clause)); assert.ok(!visitOnly.includes('名字和住址-不外发.pdf'));
  const contractOnly = await(await exportEvidenceReport('p',{...restricted,contracts:true})).text();
  assert.ok(contractOnly.includes(clause)); assert.ok(contractOnly.includes('名字和住址-不外发.pdf'));
  assert.ok(!contractOnly.includes(note)); assert.ok(!contractOnly.includes('404私人位置'));
  const included=await(await exportEvidenceReport('p',options)).text();
  for(const raw of [note,clause,'名字和住址-不外发.pdf','404私人位置'])assert.ok(included.includes(raw),raw);
});

test('现场引用只能计入所引用修订的照片，旧版无修订与后来替换的照片需重新核对',async()=>{
  const {openViewingDatabase} = await import('../src/store.ts');
  await createHouse('z','v','版本核对');
  const photo=(n:number)=>new Blob([new Uint8Array([255,216,255,n])],{type:'image/jpeg'});
  const note={houseId:'z',visitId:'v',checkId:'v/0',id:'f',kind:'现场观察' as const,body:'旧收据',speaker:'',photo:photo(1)};
  await saveFinding(note,0);
  const proof={kind:'finding' as const,id:'f',label:'旧收据',revision:1};
  const cash={id:'fp',kind:'depositPaid' as const,on:'2026-01-01',enteredAt:1,source:'记账',cents:1000,proof};
  const repair={id:'r',ruleId:'LIVE-02',stage:'LIVE' as const,status:'已处理' as const,fact:'已结算',material:'',at:3,catalogVersion,proof};
  // Existing archives can have references without a historical revision.
  const db=await openViewingDatabase();
  const house=(await db.get('houses','z'))!;
  await db.put('houses',{...house,rentalLedger:{events:[cash,{...cash,id:'oldcash',proof:{kind:'finding',id:'f',label:'旧版引用'}}]},
    riskBook:{tags:[],events:[repair]}});
  db.close();
  const before=await(await exportEvidenceReport('z',options)).text();
  assert.match(before,/2 笔押金流水，其中 1 笔已关联/);assert.match(before,/1 条关联了本报告内的现场附件/);assert.match(before,/修订待核/);
  await saveFinding({...note,body:'其他收据',photo:photo(2)},1);
  const after=await(await exportEvidenceReport('z',options)).text();
  assert.match(after,/2 笔押金流水，其中 0 笔已关联/);assert.match(after,/0 条关联了本报告内的现场附件/);assert.match(after,/修订待核/);
});
