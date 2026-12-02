import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendLedgerEvent, depositSummary, isLedgerExtension, isRentalLedger, ledgerComparison,
  legacyDepositOptions, legacyDepositEvent, listingCandidates, rentalLedgerReport, validLedgerReferences, type LedgerEvent, type RentalLedger,
} from '../src/core/rental-ledger.ts';

const base = { on:'2026-12-02', source:'房东微信，12 月 2 日', enteredAt:1 };
const offer = { ...base, kind:'quote', id:'a', stage:'advert', field:'rent', amount:1200, unit:'元/月', period:'首月' } as const;
const initial: RentalLedger = {events:[offer]};
function build(...events: LedgerEvent[]) { return events.reduce((ledger,event) => appendLedgerEvent(ledger,event), {events:[]} as RentalLedger); }

test('报价保留各阶段与原件，首月不与全年作差，未知、明确免费和实际支付有别', () => {
  const rent = build(offer, {...offer,id:'b',stage:'onsite',amount:1800,period:'第2个月起'},
    {...offer,id:'c',stage:'contract',amount:null}, {...offer,id:'d',stage:'paid',amount:0},
    {...offer,id:'e',field:'power',amount:0.587,unit:'元/度',period:'整租期'});
  const rows = ledgerComparison(rent);
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0].offers.map(x => [x.stage,x.amount]), [['advert',1200],['contract',null],['paid',0]]);
  assert.match(rentalLedgerReport(rent),/第2个月起/);
  assert.match(rentalLedgerReport(rent),/金额待确认/);
  assert.match(rentalLedgerReport(rent),/0.587 元\/度/);
});

test('确认的扣项抵扣，争议金额单列，按分精算；状态追记和撤回保留历史', () => {
  const paid = { ...base, id:'p', kind:'depositPaid', cents:250000, proof:{kind:'handover',id:'h', label:'钥匙交接·押金回单'} } as const;
  const claim = { ...base, id:'d', kind:'deduction', cents:30001, source:'地板维修报价' } as const;
  let ledger = build(paid, claim, {...paid,id:'r',kind:'refund',cents:100000},
    {...base, id:'x',kind:'decision',target:'d',outcome:'disputed'}, {...base,id:'t',kind:'deadline',dueOn:'2027-01-04'});
  assert.equal(depositSummary(ledger).balanceCents,150000);
  assert.equal(depositSummary(ledger).disputedCents,30001);
  assert.equal(depositSummary(ledger).dueOn,'2027-01-04');
  assert.equal(depositSummary(ledger).missing.some(row => row.id === 'p'), false);
  ledger = appendLedgerEvent(ledger,{...base,id:'y',kind:'decision',target:'d',outcome:'agreed'});
  assert.equal(depositSummary(ledger).balanceCents,119999);
  ledger = appendLedgerEvent(ledger,{...base,id:'v',kind:'void',target:'r',source:'退款未到账，撤回误录'});
  assert.equal(depositSummary(ledger).balanceCents,219999);
  assert.match(rentalLedgerReport(ledger),/退款未到账/);
  assert.equal(depositSummary(build(claim)).balanceCents,null);
});

test('重试同 ID 幂等，拒绝改写、孤立处理结果、跨房凭据和备份异常', () => {
  const entry = {...offer,proof:{kind:'contract' as const, id:'v1',label:'V1 第三条'}};
  const ledger = build(entry);
  assert.equal(appendLedgerEvent(ledger, structuredClone(entry)), ledger);
  assert.throws(() => appendLedgerEvent(ledger, {...entry,amount:80}));
  assert.equal(isLedgerExtension(ledger,initial),false);
  assert.equal(isLedgerExtension(undefined,ledger),true);
  assert.equal(isLedgerExtension(ledger, {events:[]}),false);
  assert.equal(isRentalLedger({events:[{...entry,extra:'x'}]}),false);
  assert.equal(isRentalLedger({events:[{...entry,on:'2026-02-30'}]}),false);
  assert.equal(isRentalLedger({events:[{...entry,amount:Infinity}]}),false);
  assert.equal(isRentalLedger({events:[{...base,id:'d',kind:'decision',target:'missing',outcome:'agreed'}]}),false);
  const refs = {findings:[{id:'v1'}],tenancyEvidence:[],contracts:[]};
  assert.equal(validLedgerReferences(ledger,refs),false);
  assert.equal(validLedgerReferences(ledger,{...refs,contracts:[{id:'v1'}]}),true);
});

test('截图候选必须有明确费用与单位，保留优惠区间，不将房号或押付倍数当金额', () => {
  const candidates = listingCandidates('桂花里 402，28㎡\n首月租金 1,200 元/月，次月起月租 1800 元/月\n物业费 80 元/月\n电费 0.587 元/度\n押一付三，服务费面议');
  assert.deepEqual(candidates.map(c => [c.field,c.amount,c.unit,c.period]),[
    ['rent',1200,'元/月','首月'],['rent',1800,'元/月','第2个月起'],['property',80,'元/月','未说明'],['power',0.587,'元/度','未说明'],
  ]);
  assert.equal(listingCandidates('押一付三，精装房 88 平，电梯 3 部').length,0);
});

test('后补档案凭证沿用原账目，材料缺口随关联或撤回改变，退款额保持不变', () => {
  const paid:LedgerEvent = {...base,id:'p',kind:'depositPaid',cents:120000};
  const missing = build(paid);
  const proof = {kind:'finding' as const,id:'h',label:'付款回单原件'};
  const attached = appendLedgerEvent(missing,{...base,id:'a',kind:'attach',target:'p',proof});
  assert.equal(depositSummary(attached).missing.length,0);
  assert.equal(depositSummary(attached).paidCents,120000);
  assert.match(rentalLedgerReport(attached),/付款回单原件/);
  assert.equal(isRentalLedger({events:[paid,{...base,id:'a',kind:'attach',target:'p'}]}),false);
  const revoked = appendLedgerEvent(attached,{...base,id:'v',kind:'void',target:'a'});
  assert.deepEqual(depositSummary(revoked).missing.map(e=> e.id),['p']);
});

test('广告截图常用金额写法与小数单价也能生成候选，不能把免租押付倍数当实付', () => {
  const candidates = listingCandidates('桂花里 · 402\n￥１，２００ / 月\n水价 ¥4.5/吨\n押一付三\n月租 2000 元\n约看费 200');
  assert.deepEqual(candidates.map(c => [c.field,c.amount,c.unit]),[[undefined,1200,'元/月'],['water',4.5,'元/吨'],['rent',2000,'元/月']]);
});

test('本机 OCR 的拆字间隔和中文前置单位能用于人工核对', () => {
  assert.deepEqual(listingCandidates('租 金 每 月 2500 元。押 金 一 个 月。').map(c=>[c.field,c.unit,c.amount]),
    [['rent','元/月',2500]]);
  assert.deepEqual(listingCandidates('物业费每年 2,000 元，电价每度 0.587 元').map(c=>[c.field,c.unit,c.amount]),
    [['property','元/年',2000],['power','元/度',0.587]]);
});

test('仅在期间和单位一致且两阶段各只有一笔明确金额时给出差额', async () => {
  const {offerDifferences} = await import('../src/core/rental-ledger.ts');
  const contract = {...offer,id:'c',stage:'contract',amount:1800} as const;
  const paid = {...offer,id:'p',stage:'paid',amount:2000} as const;
  const row = ledgerComparison(build(offer,contract,paid))[0];
  assert.deepEqual(offerDifferences(row),[{from:'advert',to:'contract',delta:600},{from:'contract',to:'paid',delta:200}]);
  assert.deepEqual(offerDifferences({...row,period:'未说明'}),[]);
  const mixed = ledgerComparison(build(offer,{...offer,id:'other',amount:1300},contract,paid))[0];
  assert.deepEqual(offerDifferences(mixed),[{from:'contract',to:'paid',delta:200}]);
});

test('旧交接押金需逐笔人工核对，防同来源重复、错方向与金额篡改，撤回后可重新引用', () => {
  const old = {id:'h1',phase:'movein' as const,deposit:2500,at:Date.UTC(2026,11,2),place:'钥匙交接'};
  const other = {...old,id:'h2'}, returned = {...old,phase:'leaving' as const,id:'h3',deposit:500};
  assert.equal(legacyDepositOptions(undefined,[old,other,returned])[0].sameAmount,true);
  const paid = legacyDepositEvent(old,'p',1);
  const first = build(paid);
  assert.equal(depositSummary(first).balanceCents,250000);
  assert.equal(legacyDepositOptions(first,[old,other,returned])[0].posted,true);
  assert.throws(() => appendLedgerEvent(first,legacyDepositEvent(old,'duplicate',2)));
  let next = appendLedgerEvent(first,{...base,kind:'void',id:'v',target:'p'});
  assert.equal(legacyDepositOptions(next,[old])[0].posted,false);
  next = appendLedgerEvent(next,legacyDepositEvent(old,'p2',3));
  next = appendLedgerEvent(next,legacyDepositEvent(returned,'r',4));
  assert.equal(depositSummary(next).balanceCents,200000);
  const refs = {findings:[],contracts:[],tenancyEvidence:[old,other,returned]};
  assert.equal(validLedgerReferences(next,refs),true);
  assert.equal(validLedgerReferences(next,{...refs,tenancyEvidence:[{...old,deposit:1000},returned]}),false);
  assert.equal(validLedgerReferences(next,{...refs,tenancyEvidence:[{...old,phase:'leaving'},returned]}),false);
  assert.equal(depositSummary(build(legacyDepositEvent({...old,deposit:0},'zero',1))).balanceCents,0);
  const manual = build({...base,id:'m',kind:'depositPaid',cents:250000});
  assert.equal(legacyDepositOptions(manual,[old])[0].sameAmount,true);
});

test('无币种的明确月租可核对，只有金额或只有账期时保留待选择费用，不误识别月份', () => {
  assert.deepEqual(listingCandidates('¥1200/月\n月租2500\n次月起 1800 元/月\n月租3个月').map(c=> [c.field,c.amount,c.period]),
    [[undefined,1200,'未说明'],['rent',2500,'未说明'],[undefined,1800,'第2个月起']]);
});

test('万元和千元报价先按完整币值折算，未知币种、区间与不支持的口径交由人工', () => {
  assert.deepEqual(listingCandidates('月租￥1.2万\n物业费每年 1.25 千元\n¥0.85 万/月').map(c=>[c.amount,c.unit]),
    [[12000,'元/月'],[1250,'元/年'],[8500,'元/月']]);
  for (const text of [
    '月租￥1.2万起','月租￥1.2万-1.4万','月租¥1200 至 1800元/月','月租¥1.2k','月租￥1.2万港币',
    '月租￥2500/平方米/月','月租 1200元/月到1800元/月','月租¥1,20','月租¥1.2e4',
    '月租每年2000元/月','押金¥1.5个月','月租¥1.2亿美元','月租1200美元/月','月租¥2500左右',
    '月租1200元/月起','物业费120元/月/人','月租¥99999万',
  ]) assert.deepEqual(listingCandidates(text),[],text);
});

test('同一行的账期按每一笔就近归属，裸金额保留待选，不传播相邻收费项目的首月优惠', () => {
  assert.deepEqual(listingCandidates('首月租金1200元/月 次月起租金2500元/月 电价0.6元/度').map(e=>[e.period,e.amount,e.field]),
    [['首月',1200,'rent'],['第2个月起',2500,'rent'],['未说明',0.6,'power']]);
  assert.deepEqual(listingCandidates('首月租金1200元/月次月起1800元/月').map(e=>[e.period,e.amount,e.field]),
    [['首月',1200,'rent'],['第2个月起',1800,undefined]]);
  assert.deepEqual(listingCandidates('全租期月租1,200.50元/月 物业费80元/月').map(e=>[e.field,e.amount,e.period]),
    [['rent',1200.5,'整租期'],['property',80,'未说明']]);
});

test('同一交接凭据同金额同方向需要独立流水号，后补关联也防重复，撤回后可以更正', () => {
  const old = {id:'h',phase:'movein' as const,deposit:2500,at:1000000,place:'签收'};
  const imported = legacyDepositEvent(old,'p',1);
  const first = build(imported);
  const manual = {...base,id:'m',kind:'depositPaid' as const,cents:250000,proof:imported.proof!};
  assert.throws(()=>appendLedgerEvent(first,manual));
  const multi = appendLedgerEvent(first,{...manual,independentTransfer:'交易号 098877'});
  assert.equal(depositSummary(multi).balanceCents,500000);
  assert.throws(()=>appendLedgerEvent(multi,{...manual,id:'again',independentTransfer:'交易号 098877'}));
  assert.equal(depositSummary(appendLedgerEvent(first,{...manual,kind:'refund'})).balanceCents,0);
  assert.equal(depositSummary(appendLedgerEvent(first,{...manual,cents:125000})).balanceCents,375000);
  const unlinked = appendLedgerEvent(first,{...manual,proof:undefined});
  const attach = {...base,id:'a',kind:'attach' as const,target:'m',proof:imported.proof!};
  assert.throws(()=>appendLedgerEvent(unlinked,attach));
  assert.equal(depositSummary(appendLedgerEvent(unlinked,{...attach,independentTransfer:'另一笔回单 9988'})).paidCents,500000);
  const revoked = appendLedgerEvent(first,{...base,id:'v',kind:'void',target:'p'});
  assert.equal(depositSummary(appendLedgerEvent(revoked,manual)).balanceCents,250000);
});
