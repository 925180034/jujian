import { useRef, useState, type FormEvent } from 'react';
import { QuotePicker } from './ContractForms';
import { newId } from './drafts';
import { segmentLabel } from './contract-scope';
import type { ContractVersion, Quote } from './contract-model';
import type { House } from './model';
import type { LedgerProof } from './core/rental-ledger';
import { phaseOf, type RentalPhase } from './rental-journey';
import {
  appendRiskEvent, bookForHouse, catalogVersion, followUpRules, paymentChecks, paymentPrompt,
  paymentQuestions, stageTasks, riskBookReferencesValid, riskCatalog, riskStages, riskStatuses,
  riskTags, ruleStatus, stageTitles, visibleSources,
  type RiskBook, type RiskEvent, type RiskProof, type RiskRule, type RiskStage, type RiskStatus,
} from './core/risk-book';
import './risk-book.css';

const phaseStages: Record<RentalPhase,RiskStage> = {prepare:'FIND',viewing:'VIEW',signing:'SIGN',movein:'MOVE',living:'LIVE',leaving:'EXIT'};
const tabLabels = {payment:'付款前核对', tasks:'阶段检查', follow:'跨阶段跟进'} as const;
type Tab = keyof typeof tabLabels;
type Save = (book: RiskBook) => Promise<void>;
type Props = {house:House; contracts:ContractVersion[]; onSave:Save; initialTab?:Tab; initialStage?:RiskStage; proofs?:readonly LedgerProof[]};
const utcToday = () => new Date().toISOString().slice(0,10);

function RuleHistory({events,contracts}:{events:RiskEvent[];contracts:ContractVersion[]}) {
  if (!events.length) return null;
  return <details className="risk-history"><summary>核验记录（{events.length}）</summary>
    <ol>{events.map(event=>{
      const q = event.quote;
      const version = q && contracts.find(v=>v.id===q.versionId);
      const index = version && q ? version.segments.findIndex(s=>s.id===q.segmentId) : -1;
      return <li key={event.id}>
        <small>{new Date(event.at).toLocaleString('zh-CN',{hour12:false})} · {stageTitles[event.stage]}</small>
        <strong>{event.status}</strong><p>{event.fact}</p>
        {event.proof && <p>{event.proof.kind==='finding'?'现场记录':'交接记录'} · {event.proof.label}</p>}
        {event.material && <p>材料 · {event.material}</p>}
        {q && version && index>=0 && <details><summary>合同 V{version.number} · {segmentLabel(version,index)}</summary>
          <blockquote>{version.segments[index].text.slice(0,q.start)}<mark>{q.text}</mark>{version.segments[index].text.slice(q.end)}</blockquote>
        </details>}
        {event.nextStage && <p>跟进阶段 · {stageTitles[event.nextStage]}</p>}
      </li>;
    })}</ol></details>;
}

function RuleEditor({rule,stage,book,contracts,proofs,onSave,onClose}:{
  rule:RiskRule;stage:RiskStage;book:RiskBook;contracts:ContractVersion[];proofs:RiskProof[];onSave:Save;onClose:()=>void;
}) {
  const [status,setStatus]=useState<RiskStatus>('待核实');
  const [fact,setFact]=useState('');
  const [material,setMaterial]=useState('');
  const [proofKey,setProofKey]=useState('');
  const [nextStage,setNextStage]=useState<RiskStage|''>('');
  const [versionId,setVersionId]=useState('');
  const [quote,setQuote]=useState<Quote>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [identity]=useState(()=>({id:newId(),at:Date.now()}));
  const saving=useRef(false);
  const version=contracts.find(v=>v.id===versionId);
  async function submit(e:FormEvent) {
    e.preventDefault();
    if (saving.current) return;
    if (versionId && !quote) {setError('请在所选合同中选中原句，或取消关联合同。');return;}
    saving.current=true;setBusy(true);setError('');
    try {
      const updated=appendRiskEvent(book,{...identity,ruleId:rule.id,stage,catalogVersion,status,
        fact:fact.trim(),material:material.trim(),nextStage:nextStage||undefined,quote,
        proof:proofs.find(p=>p.kind+'/'+p.id===proofKey)});
      if (!riskBookReferencesValid(updated,contracts)) throw new Error('未能定位所选原句，请重新选择合同版本和位置。');
      await onSave(updated);
      onClose();
    } catch(cause) {setError(cause instanceof Error?cause.message:'本机保存失败，输入已保留。');}
    finally {saving.current=false;setBusy(false);}
  }
  return <form className="form-stack risk-editor" onSubmit={submit}><fieldset disabled={busy}>
    <legend>记录本次核验 · {stageTitles[stage]}</legend>
    <label className="field">核验结果<select value={status} onChange={e=>{
      const value=e.target.value as RiskStatus;setStatus(value);if(value==='不适用')setNextStage('');
    }}>{riskStatuses.map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="field">事实或待问的问题<textarea required maxLength={1500} rows={2} value={fact} onChange={e=>setFact(e.target.value)}
      placeholder="例如，对方发了授权页，还没看到转租截止日期"/></label>
    <label className="field">材料及位置（选填）<input maxLength={1000} value={material} onChange={e=>setMaterial(e.target.value)}
      placeholder="如 12 月 2 日的聊天回复、交割单第 2 页"/></label>
    {proofs.length>0 && <label className="field">关联已有现场或交接记录（选填）<select value={proofKey} onChange={e=>setProofKey(e.target.value)}>
      <option value="">暂不关联</option>{proofs.map(p=><option key={p.kind+'/'+p.id} value={p.kind+'/'+p.id}>{p.label}</option>)}</select></label>}
    {contracts.length>0 && <label className="field">关联合同原句（选填）<select value={versionId} onChange={e=>{
      setVersionId(e.target.value);setQuote(undefined);
    }}><option value="">暂不引用</option>{contracts.map(v=><option key={v.id} value={v.id}>合同 V{v.number} · {v.filename || '粘贴原文'}</option>)}</select></label>}
    {version && <QuotePicker key={version.id} version={version} initial={quote} onChange={setQuote}/>}
    {status!=='不适用' && <label className="field">带到哪一步继续确认<select value={nextStage} onChange={e=>setNextStage(e.target.value as RiskStage|'')}>
      <option value="">不指定阶段</option>{riskStages.filter(s=>riskStages.indexOf(s)>=riskStages.indexOf(stage)).map(s=><option key={s} value={s}>{stageTitles[s]}</option>)}</select></label>}
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="risk-actions"><button className="primary-button" disabled={!fact.trim()}>保存核验记录</button>
      <button type="button" className="text-button" onClick={onClose}>取消记录</button></div>
  </fieldset></form>;
}

function RuleDetails({rule,stage,book,contracts,proofs,area,onSave,onSaved}:{
  rule:RiskRule;stage:RiskStage;book:RiskBook;contracts:ContractVersion[];proofs:RiskProof[];area:string;onSave:Save;onSaved:()=>void;
}) {
  const [editing,setEditing]=useState(false);
  const events=book.events.filter(e=>e.ruleId===rule.id);
  const current=events.at(-1);
  const references=visibleSources(rule,area,utcToday());
  return <div className="risk-detail">
    <dl><dt>实际检查</dt><dd>{rule.action}</dd>
      <dt>需进一步核实的情况</dt><dd>{rule.trigger}</dd>
      <dt>建议留存</dt><dd>{rule.material}</dd>
      {paymentPrompt(rule.id) && <><dt>可以这样问</dt><dd>{paymentPrompt(rule.id)}</dd></>}
    </dl>
    {current && <p className="risk-latest"><strong>上次记录</strong> {current.fact}{current.nextStage && ' · '+stageTitles[current.nextStage]+'跟进'}</p>}
    <RuleHistory events={events} contracts={contracts}/>
    <details className="risk-references"><summary>适用条件与资料来源</summary>
      <p>适用 · {rule.applicable}　整理日期 · {catalogVersion}</p>
      <ul>{references.map(s=><li key={s.id}>
        <strong>{s.kind}</strong> · {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
        {s.locator && ' · '+s.locator}<small>{s.scope}{s.checkedOn && ' · 出处核对 '+s.checkedOn}{s.validUntil && ' · 续期至 '+s.validUntil}</small>
      </li>)}</ul></details>
    {editing ? <RuleEditor rule={rule} stage={stage} book={book} contracts={contracts} proofs={proofs} onSave={onSave}
      onClose={()=>setEditing(false)}/> : <button type="button" className="secondary-button" onClick={()=>{onSaved();setEditing(true);}}>
        {current ? '补记核验进展' : '记录核验结果'}</button>}
  </div>;
}

function Tags({book,onSave}:{book:RiskBook;onSave:Save}) {
  const [editing,setEditing]=useState(false);
  const [tags,setTags]=useState(book.tags);
  const [base,setBase]=useState(book.tags);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const changedElsewhere = JSON.stringify(base) !== JSON.stringify(book.tags);
  function loadTags() {setBase(book.tags);setTags(book.tags);setError('');}
  if (!editing) return <button type="button" className="text-button risk-tags-link" onClick={()=>{loadTags();setEditing(true);}}>
    {book.tags.length?'调整房型与关注事项 · '+book.tags.join('、'):'按房型与个人需求挑选检查项'}</button>;
  return <div className="risk-tags"><fieldset disabled={busy}>
    <legend>这套房有哪些情况？可以多选</legend>
    <div>{riskTags.map(tag=><label key={tag}><input type="checkbox" checked={tags.includes(tag)} onChange={e=>{
      setTags(e.target.checked?[...tags,tag]:tags.filter(t=>t!==tag));
    }}/>{tag}</label>)}</div>
    {error && <p role="alert">{error}</p>}
    {changedElsewhere && <p role="alert">另一页面已调整本房的关注事项。<button type="button" className="text-button" onClick={loadTags}>载入已保存的选择</button></p>}
    <button type="button" disabled={changedElsewhere} className="secondary-button" onClick={async()=>{
      setBusy(true);setError('');
      try {await onSave({...book,tags});setEditing(false);}
      catch(cause) {setError(cause instanceof Error?cause.message:'保存失败，请重试。');}
      finally {setBusy(false);}
    }}>保存关注事项</button> <button className="text-button" type="button" onClick={()=>setEditing(false)}>取消</button>
  </fieldset></div>;
}

function PaymentText({house,book}:{house:House;book:RiskBook}) {
  const questions=paymentQuestions(book);
  const blockers=paymentChecks(book).filter(rule=>rule.level==='红线' && ruleStatus(book,rule.id)==='存在问题');
  const [draft,setDraft]=useState<string>();
  const [status,setStatus]=useState('');
  const input=useRef<HTMLTextAreaElement>(null);
  if (!questions.length) return <p>本轮付款检查项均已记录。转账前可再核对收款户名与本次金额。</p>;
  return <div className="risk-copy">
    {blockers.length>0 && <div className="risk-payment-warning"><strong>建议暂缓付款</strong>
      <p>你在{blockers.map(rule=>'「'+rule.title+'」').join('、')}记下了问题。可以先补齐对应材料，再决定是否付款。</p></div>}
    <p>付款前还有 <strong>{questions.length} 项</strong>需要问清，可以先把问题发给对方。</p>
    {draft===undefined ? <button type="button" className="secondary-button" onClick={()=>{
      setDraft(['您好，关于「'+house.name+'」，付款前我想确认几件事。',...questions.map((q,i)=>(i+1)+'. '+q)].join('\n'));setStatus('');
    }}>整理付款前要问的话</button> : <>
      <label className="field">付款前的沟通文字<textarea rows={6} ref={input} value={draft} onChange={e=>{setDraft(e.target.value);setStatus('');}}/></label>
      <div className="risk-actions"><button type="button" disabled={!draft.trim()} className="secondary-button" onClick={async()=>{
        try {await navigator.clipboard.writeText(draft);setStatus('已复制，可粘贴到微信。');}
        catch {input.current?.focus();input.current?.select();setStatus('已选中文字，可用系统复制。');}
      }}>复制付款问题</button><button type="button" className="text-button" onClick={()=>{setDraft(undefined);setStatus('');}}>收起文字</button></div>
      {status && <p role="status">{status}</p>}
    </>}
  </div>;
}

export function RiskBookPanel({house,contracts,onSave,initialTab='tasks',initialStage,proofs=[]}:Props) {
  const book=bookForHouse(house);
  const scopedProofs=proofs.filter((p):p is RiskProof=>p.kind==='finding' || p.kind==='handover');
  const scoped=contracts.filter(v=>v.houseId===house.id);
  const [stage,setStage]=useState<RiskStage>(initialStage ?? phaseStages[phaseOf(house)]);
  const [tab,setTab]=useState<Tab>(initialTab);
  const [followStage,setFollowStage]=useState<RiskStage|''>('');
  const [expanded,setExpanded]=useState(false);
  const [catalog,setCatalog]=useState(false);
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState('');
  const [message,setMessage]=useState('');
  function resetList() {setSelected('');setExpanded(false);setCatalog(false);setQuery('');setMessage('');}
  let rules:RiskRule[];
  if (tab==='payment') rules=paymentChecks(book);
  else if (tab==='follow') rules=followUpRules(book,followStage || undefined);
  else if (catalog) {
    const term=query.trim().toLowerCase();
    rules=riskCatalog.filter(r=>term ? [r.title,r.id,r.action,r.applicable,r.material].join(' ').toLowerCase().includes(term) : r.stage===stage);
  } else rules=stageTasks(book,stage);
  const limit=tab==='tasks' && !expanded && !catalog ? 4 : rules.length;
  return <section className="risk-book" aria-label="房屋避坑核验">
    <nav aria-label="核验用途" className="risk-tabs">{(Object.keys(tabLabels) as Tab[]).map(t=><button key={t} type="button" aria-pressed={tab===t}
      onClick={()=>{setTab(t);setFollowStage('');resetList();}}>{tabLabels[t]}</button>)}</nav>
    {tab==='payment' ? <PaymentText house={house} book={book} key={paymentQuestions(book).join('|')}/> : tab==='follow' ?
      <label className="field risk-stage">跟进时间<select value={followStage} onChange={e=>{setFollowStage(e.target.value as RiskStage|'');setSelected('');}}>
        <option value="">全部阶段</option>{riskStages.map(s=><option key={s} value={s}>截至{stageTitles[s]}</option>)}</select></label> : <label className="field risk-stage">检查阶段
      <select value={stage} onChange={e=>{setStage(e.target.value as RiskStage);setSelected('');setExpanded(false);}}>{riskStages.map(s=>
        <option key={s} value={s}>{stageTitles[s]}</option>)}</select></label>}
    {tab==='tasks' && <Tags book={book} onSave={onSave}/>}
    {tab==='follow' && !rules.length && <p>{followStage ? '到'+stageTitles[followStage]+'阶段还没有待跟进的记录。' : '目前没有待跟进的记录。'}核验时可以指定下次要在哪一步确认。</p>}
    {tab==='tasks' && catalog && <label className="field">检索全部 91 项<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setSelected('');}}
      placeholder="输入问题、材料或编号，如转租授权"/></label>}
    {catalog && !rules.length && <p role="status">没有找到匹配的检查项，可换个关键词。</p>}
    <ul className="risk-rows">{rules.slice(0,limit).map(rule=>{
      const status=ruleStatus(book,rule.id);
      return <li key={rule.id}><button className="risk-row" type="button" aria-expanded={selected===rule.id}
        onClick={()=>{setSelected(selected===rule.id?'':rule.id);setMessage('');}}>
        <span><small>{stageTitles[rule.stage]}{tab==='tasks' && rule.stage!==stage && !catalog ? '带入' : ''} · {rule.level}</small><strong>{rule.title}</strong></span>
        <span className="risk-state" data-state={status}>{status}</span>
      </button>{selected===rule.id && <RuleDetails rule={rule} stage={(tab==='follow' ? followStage : undefined) || stage} book={book} contracts={scoped} proofs={scopedProofs} area={house.guideProfile?.area??''}
        onSaved={()=>setMessage('')} onSave={async value=>{await onSave(value);setMessage('本次核验已保存到这套房。');}}/>}</li>;
    })}</ul>
    {tab==='tasks' && <div className="risk-actions">
      {!catalog && rules.length>4 && <button type="button" className="text-button" onClick={()=>{setExpanded(!expanded);setSelected('');}}>
        {expanded?'收起推荐项':'查看本阶段 '+rules.length+' 项推荐'}</button>}
      <button type="button" className="text-button" onClick={()=>{setCatalog(!catalog);setSelected('');setQuery('');}}>
        {catalog?'返回推荐项':'查找全部 91 项'}</button>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>;
}
