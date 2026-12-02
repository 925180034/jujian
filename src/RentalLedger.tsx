import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { newId } from './drafts';
import { ensureOfflineResource } from './offline-client';
import { useObjectUrl } from './OriginalContract';
import {
  activeLedgerEvents, amountText, appendLedgerEvent, depositKinds, depositSummary, eventText, feeFields,
  ledgerComparison, legacyDepositEvent, legacyDepositOptions, listingCandidates, offerDifferences, offerStages, outcomes, units, yuan,
  type FeeOffer, type LedgerEvent, type LedgerProof, type LegacyDeposit, type ListingCandidate, type QuoteEvent, type RentalLedger,
} from './core/rental-ledger';
import './rental-ledger.css';

type Save = (event:LedgerEvent) => Promise<boolean>;
const noLedger:RentalLedger = {events:[]};
const noProofs:LedgerProof[] = [];
const entries = <T extends Record<string,string>>(map:T) => Object.entries(map) as [keyof T,string][];
const dateToday = () => {
  const now = new Date();
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
};

function SourceFields({proofs, initialSource = '', requireProof = false}:{proofs:readonly LedgerProof[]; initialSource?:string; requireProof?:boolean}) {
  return <>
    <label className="field">发生日期<input name="on" type="date" required defaultValue={dateToday()}/></label>
    <label className="field">来源或凭证线索<textarea key={initialSource} name="source" rows={2} required maxLength={2000}
      defaultValue={initialSource} placeholder="例如 12 月 2 日房东回复、合同 V2 第三条、转账回单尾号"/></label>
    <label className="field">关联本房档案材料{requireProof ? '' : '（选填）'}<select name="proof" defaultValue="" required={requireProof}>
      <option value="">尚未关联</option>
      {proofs.map(proof => <option key={proof.kind+'/'+proof.id} value={proof.kind+'/'+proof.id}>{proof.label}</option>)}
    </select></label>
  </>;
}
function baseFields(form:HTMLFormElement,proofs:readonly LedgerProof[]) {
  const data = new FormData(form);
  const proof = proofs.find(p => p.kind+'/'+p.id === data.get('proof'));
  return {id:newId(), enteredAt:Date.now(), on:String(data.get('on')), source:String(data.get('source')).trim(), ...(proof && {proof})};
}

function ListingReader({onPick,locked}:{onPick:(offer:ListingCandidate,source:string)=>void;locked:boolean}) {
  const [file,setFile] = useState<File>();
  const [transcript,setTranscript] = useState('');
  const [progress,setProgress] = useState('');
  const [error,setError] = useState('');
  const screen = useObjectUrl(file);
  const active = useRef<AbortController|null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const candidates = listingCandidates(transcript);
  async function read() {
    if (!file || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setProgress('正在准备中文识别…');
    setError('');
    try {
      await ensureOfflineResource('ocr');
      controller.signal.throwIfAborted();
      const {recognizePage} = await import('./ocr-browser');
      const text = await recognizePage(file,controller.signal,n => setProgress('本机识别 '+n+'%'));
      controller.signal.throwIfAborted();
      setTranscript(text.slice(0,20_000));
      if (!text.trim()) setError('未识别出文字，可对照截图手动填写报价。');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '识别失败，可粘贴广告文字。');
    } finally {
      if (!controller.signal.aborted) {active.current = null; setProgress('');}
    }
  }
  return <details className="ledger-sub"><summary>从房源截图或文字提取报价</summary>
    <div className="form-stack">
      <label className="field">房源截图<input type="file" accept="image/*" disabled={!!progress || locked}
        onChange={event => {
          const next = event.target.files?.[0];
          setTranscript(''); setError('');
          if (next && next.size > 20*1024*1024) {setFile(undefined); setError('请选择 20 MiB 以内的截图。');}
          else setFile(next);
        }}/></label>
      {screen && <img src={screen} className="ledger-screen" alt="用于核对金额和适用期的房源截图"/>}
      {file && <button className="secondary-button" type="button" disabled={!!progress || locked} onClick={() => void read()}>在本机识别房源截图</button>}
      {progress && <p role="status">{progress}</p>}{error && <p className="error-message" role="alert">{error}</p>}
      <label className="field">广告文字<textarea rows={3} maxLength={20000} value={transcript} disabled={!!progress || locked}
        placeholder="可直接粘贴，如「首月租金 1200 元/月」" onChange={e => setTranscript(e.target.value)}/></label>
      {transcript.trim() && !candidates.length && <p className="muted">未找到带明确计价口径的费用，请对照原文手动填写。</p>}
      {candidates.map((c,i) => <div className="ledger-candidate" key={i}><span>{c.field ? feeFields[c.field] : '费用项目待选'} · {amountText(c)} · {c.period}</span>
        <button className="text-button" type="button" disabled={locked || !!progress} onClick={() => onPick(c, (file ? '房源截图 '+file.name : '粘贴的广告')+' · '+c.line)}>核对并填入</button></div>)}
      {candidates.length > 0 && <p className="muted">逐条核对金额、单位和适用期，保存后才会加入档案。截图原件可另存为现场记录并关联。</p>}
    </div>
  </details>;
}

function OfferForm({save,proofs,locked}:{save:Save; proofs:readonly LedgerProof[]; locked:boolean}) {
  const [stage,setStage] = useState<QuoteEvent['stage']>('advert');
  const [field,setField] = useState<FeeOffer['field']|''>('rent');
  const [unit,setUnit] = useState<FeeOffer['unit']>('元/月');
  const [amount,setAmount] = useState('');
  const [period,setPeriod] = useState('未说明');
  const [source,setSource] = useState('');
  const [sourceKey,setSourceKey] = useState(0);
  const listId = useId();
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!field) return;
    const until = String(new FormData(form).get('validUntil') ?? '');
    const row:QuoteEvent = {...baseFields(form,proofs),kind:'quote',stage,field,unit,amount:amount === '' ? null : Number(amount),
      period:period.trim(),...(until && {validUntil:until})};
    if (await save(row)) {
      form.reset(); setAmount(''); setSource(''); setSourceKey(k => k+1); setPeriod('未说明');
    }
  }
  return <div className="form-stack">
    <ListingReader locked={locked} onPick={(offer,note) => {
      setStage('advert'); setField(offer.field ?? ''); setUnit(offer.unit); setAmount(String(offer.amount)); setPeriod(offer.period); setSource(note); setSourceKey(k => k+1);
    }}/>
    <form className="form-stack" onSubmit={event => void submit(event)}>
      <fieldset className="form-stack capture-row" disabled={locked}>
        <div className="ledger-pair"><label className="field">报价来自<select value={stage} onChange={e => {
          const choice = e.target.value as QuoteEvent['stage']; setStage(choice);
          if (choice === 'paid' && field === 'deposit') setField('rent');
        }}>{entries(offerStages).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">费用项目<select value={field} required onChange={e => {
          const choice = e.target.value as FeeOffer['field']; setField(choice);
          setUnit(choice === 'water' ? '元/吨' : choice === 'power' ? '元/度' : ['deposit','agency'].includes(choice) ? '元/次' : '元/月');
        }}><option value="" disabled>请选择费用项目</option>{entries(feeFields).filter(([k]) => !(stage === 'paid' && k === 'deposit')).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
        <div className="ledger-pair"><label className="field">{stage === 'paid' ? '实际金额' : '报价金额（未知留空）'}<input type="number" min="0" max="99999999" step="0.0001"
          inputMode="decimal" value={amount} required={stage === 'paid'} onChange={e => setAmount(e.target.value)}/></label>
        <label className="field">计价单位<select value={unit} onChange={e => setUnit(e.target.value as FeeOffer['unit'])}>{units.map(u => <option key={u}>{u}</option>)}</select></label></div>
        <label className="field">适用期间或账期<input list={listId} required maxLength={120} value={period} onChange={e => setPeriod(e.target.value)}
          placeholder="例如第 2–12 个月、2026 年 12 月"/></label>
        <datalist id={listId}>{['未说明','整租期','首月','第2个月起','单次'].map(p => <option value={p} key={p}/>)}</datalist>
        {stage !== 'paid' && <label className="field">报价有效至（选填）<input type="date" name="validUntil"/></label>}
        <SourceFields key={sourceKey} proofs={proofs} initialSource={source}/>
        <button className="primary-button" type="submit">确认并保存这笔报价或实付</button>
      </fieldset>
    </form>
  </div>;
}

type CashKind = 'depositPaid'|'refund'|'deduction'|'decision'|'deadline';
function TransferReference() {
  return <label className="field">独立流水号（同凭据有多笔同额收付时填写）<input name="transferReference" maxLength={120}
    placeholder="请核对另一笔回单，填写可区分两笔交易的编号"/></label>;
}
function transferReference(data:FormData) {
  const independentTransfer = String(data.get('transferReference') ?? '').trim();
  return independentTransfer ? {independentTransfer} : {};
}
function DepositForm({save,proofs,ledger,locked}:{save:Save; proofs:readonly LedgerProof[]; ledger:RentalLedger; locked:boolean}) {
  const [kind,setKind] = useState<CashKind>('depositPaid');
  const claims = activeLedgerEvents(ledger).flatMap(e => e.kind === 'deduction' ? [{id:e.id,on:e.on,cents:e.cents,source:e.source}] : []);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const base = baseFields(form,proofs);
    const row:LedgerEvent = kind === 'deadline' ? {...base,kind,dueOn:String(data.get('dueOn'))} :
      kind === 'decision' ? {...base,kind,target:String(data.get('target')),outcome:data.get('outcome') as keyof typeof outcomes} :
      {...base,kind,cents:Math.round(Number(data.get('cash'))*100),...transferReference(data)};
    if (await save(row)) form.reset();
  }
  return <form className="form-stack" onSubmit={e => void submit(e)}><fieldset className="form-stack capture-row" disabled={locked}>
    <label className="field">押金事项<select value={kind} onChange={e => setKind(e.target.value as CashKind)}>
      {entries(depositKinds).filter(([k]) => k !== 'void' && k !== 'attach' && (k !== 'decision' || claims.length)).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
    </select></label>
    {kind === 'deadline' ? <label className="field">约定退款日期<input name="dueOn" type="date" required/></label> :
      kind === 'decision' ? <>
        <label className="field">对应扣款<select name="target" required>{claims.map(e => <option key={e.id} value={e.id}>
          {e.on} · {yuan(e.cents)} · {e.source}</option>)}</select></label>
        <label className="field">核对结果<select name="outcome" required defaultValue=""><option value="" disabled>请选择</option>
          {entries(outcomes).map(([k,v]) => <option value={k} key={k}>{v}</option>)}</select></label>
      </> : <label className="field">{depositKinds[kind]}金额（元）<input name="cash" type="number" min="0.01" max="99999999.99" step="0.01" inputMode="decimal" required/></label>}
    <SourceFields proofs={proofs}/>
    {(kind === 'depositPaid' || kind === 'refund') && proofs.some(p => p.kind === 'handover') && <TransferReference/>}
    <button className="primary-button" type="submit">保存这笔押金记录</button>
  </fieldset></form>;
}

function DepositTotals({ledger}:{ledger:RentalLedger}) {
  const sums = depositSummary(ledger);
  const {balanceCents} = sums;
  return <>
    <div className="ledger-total"><span>{balanceCents !== null && balanceCents < 0 ? '超出已记实付，请核对流水' : '按已记账目尚应退'}</span>
      <strong>{balanceCents === null ? '待补实付记录' : yuan(Math.abs(balanceCents))}</strong></div>
    <dl className="ledger-breakdown">{([['已记实付',sums.paidCents],['已记退款',sums.refundedCents],['同意扣款',sums.agreedCents],
      ['待协商扣款',sums.pendingCents],['有争议扣款',sums.disputedCents]] as const).map(([label,n]) => <div key={label}><dt>{label}</dt><dd>{yuan(n)}</dd></div>)}</dl>
    <p>约定退款日 · {sums.dueOn ?? '待补'}</p>
    {sums.missing.length > 0 && <details className="ledger-sub"><summary>{sums.missing.length} 笔尚未关联档案材料</summary>
      <ul>{sums.missing.map(e => <li key={e.id}>{e.on} · {eventText(e,ledger)} · {e.source}</li>)}</ul></details>}
  </>;
}

function History({ledger,section,save,locked,proofs}:{ledger:RentalLedger; section:'offers'|'deposit'; save:Save; locked:boolean; proofs:readonly LedgerProof[]}) {
  const [target,setTarget] = useState('');
  const [action,setAction] = useState<'attach'|'void'>('attach');
  const active = new Set(activeLedgerEvents(ledger).map(e => e.id));
  const history = ledger.events.filter(e => {
    let original:LedgerEvent|undefined = e;
    const byId = (id:string) => ledger.events.find(row => row.id === id);
    while (original?.kind === 'void' || original?.kind === 'attach') original = byId(original.target);
    return (original?.kind === 'quote') === (section === 'offers');
  });
  if (!history.length) return null;
  return <details className="ledger-sub"><summary>查看逐笔记录和依据（{history.length}）</summary>
    <ol className="ledger-history">{[...history].reverse().map(e => <li key={e.id}><time>{e.on}</time>
      <strong>{eventText(e,ledger)}{!active.has(e.id) && e.kind !== 'void' && '（已撤回）'}</strong><p>{e.source}</p>
      {e.proof && <p>关联材料 · {e.proof.label}</p>}
      {active.has(e.id) && <>
        {e.kind !== 'attach' && proofs.length > 0 && <button type="button" className="text-button" disabled={locked} onClick={() => {setAction('attach');setTarget(e.id);}}>补关联凭证</button>}
        <button type="button" className="text-button" disabled={locked} onClick={() => {setAction('void');setTarget(e.id);}}>撤回这条误录</button>
      </>}
      {target === e.id && <form className="form-stack" key={action} onSubmit={async evt => {
        evt.preventDefault();
        const base = baseFields(evt.currentTarget,proofs);
        if (action === 'attach' && !base.proof) return;
        const row:LedgerEvent = action === 'attach' ? {...base,kind:'attach',target:e.id,proof:base.proof!,...transferReference(new FormData(evt.currentTarget))} : {...base,kind:'void',target:e.id};
        if (await save(row)) setTarget('');
      }}><SourceFields proofs={proofs} requireProof={action === 'attach'} initialSource={action === 'attach' ? '补记材料' : ''}/>
        {action === 'attach' && (e.kind === 'depositPaid' || e.kind === 'refund') && proofs.some(p => p.kind === 'handover') && <TransferReference/>}
        <div className="inline-actions">
          <button className="secondary-button" disabled={locked}>{action === 'attach' ? '保存关联凭证' : '确认撤回并保留历史'}</button>
          <button className="text-button" type="button" disabled={locked} onClick={() => setTarget('')}>取消</button>
        </div></form>}
    </li>)}</ol>
  </details>;
}

export function RentalLedgerPanel({ledger=noLedger, locked=false, proofs=noProofs, legacyDeposits=[], initialSection='offers', onSave}:{
  ledger?:RentalLedger;locked?:boolean;proofs?:readonly LedgerProof[];legacyDeposits?:readonly LegacyDeposit[];initialSection?:'offers'|'deposit';onSave:(ledger:RentalLedger)=>Promise<void>;
}) {
  const [section,setSection] = useState(initialSection);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const comparison = ledgerComparison(ledger);
  const oldEntries = legacyDepositOptions(ledger,legacyDeposits);
  const saving = locked || busy;
  async function save(event:LedgerEvent):Promise<boolean> {
    if (locked || lock.current) return false;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const next = appendLedgerEvent(ledger,event);
      await onSave(next);
      setMessage('这笔记录已保存到本房档案。');
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，可重试。');
      return false;
    } finally {lock.current = false; setBusy(false);}
  }
  return <section className="rental-ledger" aria-label="报价与押金账目">
    <div className="ledger-switch" aria-label="账目类型">
      {(['offers','deposit'] as const).map(key => <button key={key} type="button" aria-pressed={section === key}
        disabled={busy} onClick={() => {setSection(key);setError('');setMessage('');}}>{key === 'offers' ? '报价对照' : '押金结算'}</button>)}</div>
    {section === 'offers' ? <>
      {comparison.length ? comparison.map(row => <div className="ledger-item" key={JSON.stringify([row.field,row.unit,row.period])}>
        <h3>{feeFields[row.field]} · {row.period}</h3>
        <dl>{entries(offerStages).map(([stage,label]) => {
          const offers = row.offers.filter(e => e.stage === stage);
          return <div key={stage}><dt>{label}</dt><dd>{offers.length ? offers.map(e => <span key={e.id}>{amountText(e)} <small>{e.on}</small></span>) : '未记录'}</dd></div>;
        })}</dl>
        {offerDifferences(row).map(change => <p key={change.to}>{offerStages[change.to]}比{offerStages[change.from]}{change.delta > 0 ? '高' : '低'}
          {' '}{Math.abs(change.delta).toLocaleString('zh-CN',{maximumFractionDigits:4})} {row.unit}</p>)}</div>) : <p>先记一笔广告或现场报价，收到合同和实际付款后可逐项对照。</p>}
      {ledger.events.some(e => e.kind === 'depositPaid') && <button className="text-button" onClick={() => setSection('deposit')}>查看实付押金与退款</button>}
      <details key="new-offer" className="ledger-sub"><summary>添加报价或实付费用</summary><OfferForm save={save} proofs={proofs} locked={saving}/></details>
    </> : <>
      {oldEntries.length > 0 && <details className="ledger-sub" open={!ledger.events.some(e => e.kind === 'depositPaid' || e.kind === 'refund')}>
        <summary>交接记录中的押金（{oldEntries.filter(e => !e.posted).length} 待核对）</summary>
        <p className="muted">先核对旧记录是否对应一笔独立转账，再计入账目。同一笔钱只选一条。</p>
        <ul className="ledger-history">{oldEntries.map(({row,posted,sameAmount,exact}) => <li key={row.id}>
          <strong>{row.phase === 'movein' ? '入住实付' : '退租实退'} · {row.deposit.toLocaleString('zh-CN',{maximumFractionDigits:6})} 元</strong>
          <p>{new Date(row.at).toLocaleDateString('zh-CN')} · {row.place}</p>
          {posted ? <p>此交接记录已入账</p> : <>
            {sameAmount && <p>另有同金额记录，请核对是否是同一笔钱。</p>}
            {exact ? <button type="button" className="secondary-button" disabled={saving}
              onClick={() => void save(legacyDepositEvent(row,newId(),Date.now()))}>确认是独立款项并入账</button> :
              <p>原始金额超出两位小数，请先核对凭证后手动记账。</p>}
          </>}
        </li>)}</ul></details>}
      <DepositTotals ledger={ledger}/>
      <details key="new-deposit" className="ledger-sub"><summary>添加押金收支、扣款或处理结果</summary><DepositForm ledger={ledger} save={save} proofs={proofs} locked={saving}/></details>
    </>}
    <History key={section} ledger={ledger} section={section} save={save} locked={saving} proofs={proofs}/>
    {error && <p role="alert" className="error-message">{error}</p>}{message && <p role="status">{message}</p>}
  </section>;
}
