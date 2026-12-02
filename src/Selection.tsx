import { useEffect, useMemo, useState } from 'react';
import { storagePrefix } from './storage-context';
import type { House } from './model';
import { phaseOf } from './rental-journey';
import { readDecisionFacts } from './decision-store';
import { readSearchPreferences } from './platform/living-decision';
import { compareCandidates, formatNumber, priorityLabels, type CandidateAssessment, type DecisionCheck,
  type PreferenceEvidence, type SearchPreferences, type SelectionFacts } from './core/selection';
import { SelectionPreferences, preferenceSummary } from './SelectionPreferences';
import { SelectionCommute } from './SelectionCommute';
import { SelectionAnalysis } from './SelectionAnalysis';
import './selection.css';

interface SelectionProps {
  houses:House[]; onExperience:(h:House,tab?:'observations'|'revisit')=>void; onStart:()=>void; onImport:()=>void; onDetailedCompare:()=>void;
  onRisk?:(h:House)=>void; onCosts?:(h:House)=>void;
}
const states={pass:'已核对',unknown:'待核',fail:'未通过'};
const statuses={ready:'硬性条件已核对',verify:'先核实',excluded:'暂不考虑'};
function CheckList({title,checks}:{title:string;checks:DecisionCheck[]}) {
  const failed=checks.filter(x=>x.state==='fail').length;
  const pending=checks.filter(x=>x.state==='unknown').length;
  return <details className="selection-checks"><summary><strong>{title}</strong><span>
    {failed?failed+' 项未通过':pending?pending+' 项待核':checks.length?'已核对':'未设置'}</span></summary>
    {checks.length>0?<ul>{[...checks].sort((a,b)=>({fail:0,unknown:1,pass:2}[a.state]-{fail:0,unknown:1,pass:2}[b.state])).map((row,i)=>
      <li key={i}><span className={'selection-state state-'+row.state}>{states[row.state]}</span><strong>{row.label}</strong>
        <p>{row.detail}</p><small>{row.source}</small></li>)}</ul>:<p>可在「我的找房需求」中填写预算、通勤或居住底线。</p>}
  </details>;
}
function Evidence({items}:{items:PreferenceEvidence[]}) {
  return <ul className="selection-evidence">{items.map(item=><li key={item.key}>
    <details><summary><strong>{priorityLabels[item.key]}</strong><span>{item.text}</span></summary>
      {item.references.length>0?<ul>{item.references.map((ref,index)=><li key={index}>{ref}</li>)}</ul>:<p>这套房尚无此项记录。</p>}
      {item.score===undefined && <p className="muted">建议{item.action}</p>}</details>
  </li>)}</ul>;
}
function focusFor(candidate:CandidateAssessment) {
  const veto=candidate.risks.concat(candidate.limits).find(check=>check.state==='fail');
  if(veto) return [{label:veto.label,action:veto.action}];
  const pendingRisks=candidate.risks.filter(r=>r.state==='unknown');
  const risk=pendingRisks.find(r=>r.label==='房东身份及出租权')??pendingRisks[0];
  const limit=candidate.limits.find(r=>r.state==='unknown');
  const pref=candidate.preferences.find(p=>p.score===undefined || (p.key!=='cost' && p.key!=='commute' && p.score<0));
  const tasks=[risk,limit].filter((row):row is DecisionCheck=>!!row).map(row=>({label:row.label,action:row.action}));
  if(pref) tasks.push({label:priorityLabels[pref.key],action:pref.action});
  if(!tasks.length) {
    const target=candidate.preferences[0];
    if(target) tasks.push({label:priorityLabels[target.key],action:target.action});
    else tasks.push({label:'补上生活观察',action:'选一个每天都会用到的房间，在平常使用的时段实地走一遍。'});
  }
  return tasks;
}
function CandidateCard({candidate,frontier,showFrontier,onExperience,onRisk,onCosts}:
  Pick<SelectionProps,'onExperience'|'onRisk'|'onCosts'> & {candidate:CandidateAssessment;frontier:boolean;showFrontier:boolean}) {
  const {house,risks,limits,month,preferences,compromises,otherObservations,status}=candidate;
  const top=risks.concat(limits).find(c=>c.state==='fail');
  const gap=limits.find(c=>c.state==='unknown')??risks.find(c=>c.state==='unknown');
  const directions=focusFor(candidate);
  const timing=directions.length===1?[30]:directions.length===2?[15,15]:[10,10,10];
  return <article className="selection-card"><header><h3>{house.name}</h3><span className={'selection-badge badge-'+status}>
    {status==='ready' && showFrontier?(frontier?'优先复看':'有更合适的候选'):statuses[status]}</span></header>
    <dl className="selection-metrics"><div><dt>{month.complete?'预计月支出':'已知月支出'}</dt><dd>{month.known?'¥'+formatNumber(month.total):'待填写'}</dd></div>
      <div><dt>单程通勤</dt><dd>{house.livingExperience?.commuteMinutes===undefined?'待实走':house.livingExperience.commuteMinutes+' 分钟'}</dd></div></dl>
    {month.missing.length>0 && <p className="muted">费用待核 · {month.missing.join('、')}</p>}
    {top?<p className="selection-red-flag"><strong>{top.label}</strong>　{top.detail}</p>:gap && <p className="selection-why">待核实 · {gap.label}</p>}
    <CheckList title="重大风险核验" checks={risks}/>
    <CheckList title="个人底线" checks={limits}/>
    <section className="selection-living"><h4>居住体验与取舍</h4>
      {preferences.length>0?<Evidence items={preferences}/>:<p className="muted">选择你尽量想满足的条件，可按每项记录比较。</p>}
      {otherObservations.length>0 && <details className="selection-compromises"><summary>其他已记体验 · {otherObservations.length} 项</summary>
        <Evidence items={otherObservations}/></details>}
      {compromises.length>0 && <details className="selection-compromises"><summary>你愿意妥协的条件 · {compromises.length} 项</summary><Evidence items={compromises}/></details>}
    </section>
    <section className="selection-next"><h4>{status==='excluded'?'重新考虑前先确认':'如果再看 30 分钟'}</h4>
      <ul>{directions.map(({label,action},i)=><li key={label}>{status!=='excluded'&&<small>{timing[i]} 分钟</small>}<span>{action}</span></li>)}</ul>
    </section>
    <div className="selection-links"><button className="secondary-button" type="button" onClick={()=>onExperience(house,'revisit')}>打开 30 分钟复看计划</button>
      <button className="text-button" type="button" onClick={()=>onExperience(house)}>打开单房生活体验</button>
      {onRisk && <button className="text-button" type="button" onClick={()=>onRisk(house)}>去核验风险</button>}
      {onCosts && <button className="text-button" type="button" onClick={()=>onCosts(house)}>填写本房费用</button>}</div>
  </article>;
}
function defaultCandidate(house:House) {
  return house.stage!=='已放弃' && ['prepare','viewing','signing'].includes(phaseOf(house));
}
const scopeKey=storagePrefix+'selection.scope.v1';
function initialSelection():string[]|null {
  try {
    const saved:unknown=JSON.parse(sessionStorage.getItem(scopeKey)??'null');
    return Array.isArray(saved) && saved.every(id=>typeof id==='string') ? saved : null;
  } catch { return null; }
}
export function SelectionPage({houses,onExperience,onRisk,onCosts,onStart,onImport,onDetailedCompare}:SelectionProps) {
  const [scope,setScope]=useState<string[]|null>(initialSelection);
  const [scopeExpanded,setScopeExpanded]=useState(false);
  const initialScope=useMemo(()=>houses.filter(defaultCandidate).sort((a,b)=>b.createdAt-a.createdAt).slice(0,3),[houses]);
  const selected=useMemo(()=>scope===null?initialScope:houses.filter(h=>scope.includes(h.id)),[houses,scope,initialScope]);
  const [prefs,setPrefs]=useState<SearchPreferences>();
  const [editing,setEditing]=useState(false);
  const [prefsError,setPrefsError]=useState(false);
  const [retryPrefs,setRetryPrefs]=useState(0);
  const [savedNotice,setSavedNotice]=useState(false);
  const [reading,setReading]=useState<{scope:House[];facts?:Record<string,SelectionFacts>;error?:boolean}>();
  const [retryFacts,setRetryFacts]=useState(0);
  useEffect(()=>{
    let current=true;
    readSearchPreferences().then(result=>{if(current){setPrefs(result);setPrefsError(false);}},
      ()=>{if(current) setPrefsError(true);});
    return ()=>{current=false;};
  },[retryPrefs]);
  useEffect(()=>{
    if(!selected.length) return;
    let current=true;
    readDecisionFacts(selected.map(h=>h.id)).then(facts=>{if(current)setReading({scope:selected,facts});},
      ()=>{if(current)setReading({scope:selected,error:true});});
    return ()=>{current=false;};
  },[selected,retryFacts]);
  const current=reading?.scope===selected?reading:undefined;
  const result=useMemo(()=>prefs?compareCandidates(selected,prefs,current?.facts):undefined,[selected,prefs,current]);
  const showFrontier=result?.outcome==='revisit' && !!prefs?.priorities.length;
  function toggle(id:string) {
    const ids=selected.map(h=>h.id);
    const next=ids.includes(id)?ids.filter(item=>id!==item):[...ids,id];
    setScope(next);
    try { sessionStorage.setItem(scopeKey,JSON.stringify(next)); } catch { /* The in-page selection remains usable. */ }
  }
  let headline='', explanation='';
  if(result && prefs) {
    const survivors=result.candidates.filter(c=>c.status!=='excluded');
    if(result.outcome==='keep-looking') {
      headline='建议继续找房';
      explanation='所选房源都存在已记录的重大问题、硬伤或不满足的底线。展开各房源可查看具体依据。';
    } else if(result.outcome==='verify') {
      headline='先补齐会改变选择的证据';
      explanation=survivors.map(c=>c.house.name).join('、')+'仍可继续考虑。先查下面的风险、底线与生活记录，再决定优先复看哪套。';
    } else if(!prefs.priorities.length) {
      headline='目前已记的硬性条件均通过';explanation='可继续查看各房源，或选择「尽量满足」的条件来比较取舍。';
    } else {
      headline=result.frontier.length>1?'这几套各有取舍':'优先复看 '+(result.frontier[0]?.house.name??'');
      explanation=(result.frontier.length>1?result.frontier.map(c=>c.house.name).join('、')+' 入围。':'')+
        '仅当一套在所有关注项上都不差、且至少一项更好，才将另一套列为次选。观察条件不同的记录单独保留。';
    }
  }
  return <div className="selection-page"><header className="page-heading"><div><p className="eyebrow">我的找房计划</p>
    <h1>选房对比</h1><p>对照你的底线和看过的房子，决定下一次去看哪里。</p></div></header>
    <section className="selection-panel selection-scope"><div className="selection-section-head">
      <h2>本次候选 <span>{selected.length} 套</span></h2>
      <button type="button" className="text-button" onClick={onImport}>导入房源截图</button></div>
      {scope===null && houses.filter(defaultCandidate).length>3 && <p className="muted">已选最近添加的三套候选房。</p>}
      {houses.length>0?<div className="selection-pills" id="selection-scope" role="group" aria-label="选择参与比较的房源">{(scopeExpanded || !selected.length?houses:selected).map(h=><label key={h.id} className="selection-toggle">
        <input type="checkbox" checked={selected.some(s=>s.id===h.id)} onChange={()=>toggle(h.id)}/>{h.name}{!defaultCandidate(h) && <small>{h.stage??'非看房阶段'}</small>}</label>)}</div>:
        <p>还没有房屋记录。先建一套档案，就能从一次实地观察开始。</p>}
      {selected.length>0 && (scopeExpanded || houses.length>selected.length) && <button className="text-button" type="button"
        aria-expanded={scopeExpanded} aria-controls="selection-scope" onClick={()=>setScopeExpanded(!scopeExpanded)}>
        {scopeExpanded?'收起候选':'调整候选（另有 '+(houses.length-selected.length)+' 套）'}</button>}
      {houses.length===0 && <button type="button" className="primary-button" onClick={onStart}>开始看房</button>}
      {!selected.length && houses.length>0 && <p className="muted">勾选想比较的房源。也可以将已放弃的房源重新加入本次比较。</p>}
    </section>
    <section className="selection-panel selection-prefs"><div className="selection-section-head"><h2>我的找房需求</h2>
      {prefs && !editing && <button className="secondary-button" type="button" onClick={()=>{setEditing(true);setSavedNotice(false);}}>
        {prefs.revision?'修改需求':'设置找房需求'}</button>}</div>
      {prefsError?<p role="alert">找房需求读取失败。<button className="text-button" type="button" onClick={()=>setRetryPrefs(v=>v+1)}>重读需求</button></p>:
        !prefs?<p role="status">正在读取本机需求…</p>:
        editing?<SelectionPreferences saved={prefs} onReload={setPrefs} onClose={()=>setEditing(false)} onSaved={next=>{setPrefs(next);setEditing(false);setSavedNotice(true);}}/>:
        <><p>{preferenceSummary(prefs)}</p>{!!prefs.compromises?.length && <p className="muted">可以妥协 · {prefs.compromises.map(k=>priorityLabels[k as keyof typeof priorityLabels]).join('、')}</p>}</>}
      {savedNotice && <p role="status" className="muted">找房需求已保存到本机。</p>}
    </section>
    {selected.length>0 && result && prefs && <>
      {current?.error && <p role="alert">现场硬伤与最新版合同暂未读到。
        <button type="button" className="text-button" onClick={()=>{setReading(undefined);setRetryFacts(v=>v+1);}}>重读房屋记录</button></p>}
      <section className="selection-result" aria-live="polite"><p className="eyebrow">依据本机记录 · 复看建议</p>
        <h2>{current?headline:'正在核对现场与合同记录…'}</h2>{current && <p>{explanation}</p>}
        {current && result.tradeoffNotes.length>0 && <ul className="selection-tradeoff-notes">{result.tradeoffNotes.map(line=><li key={line}>{line}</li>)}</ul>}
        {selected.length===1 && <p>目前只选了一套。可先查看这套房的生活体验，或添加另一套一起比较。</p>}
        {result.outcome==='keep-looking' && <button className="primary-button" type="button" onClick={onStart}>记录下一套房</button>}
      </section>
      {current?.facts && result.outcome==='verify' && (result.reviewVisits.length>0 || result.reviewGaps.length>0) &&
        <section className="selection-panel selection-provisional"><h2>按现有生活记录安排复看</h2>
          <ul>{result.reviewVisits.map(v=><li key={v.house.id}><button type="button" className="text-button" onClick={()=>onExperience(v.house,'revisit')}>
              先复看{v.house.name}</button><p>{v.reason}</p><small>{v.source}</small>
              {v.pending && <p className="muted">付款或签约前仍须核实 · {v.pending}</p>}</li>)}
            {result.reviewGaps.map(g=><li key={g.house.id}><button className="text-button" type="button" onClick={()=>onExperience(g.house,'revisit')}>
              补查{g.house.name}</button><p>{g.topic} · {g.action}</p></li>)}</ul>
        </section>}
      <div className="selection-cards">{result.candidates.map(c=><CandidateCard key={c.house.id} candidate={c} frontier={result.frontier.includes(c)}
        showFrontier={showFrontier} onExperience={onExperience} onRisk={onRisk} onCosts={onCosts}/>)}</div>
      <SelectionCommute houses={selected} workDays={prefs.workDays}/>
      {houses.length>=2 && <button type="button" className="secondary-button selection-full-cost" onClick={onDetailedCompare}>查看双房费用详比</button>}
      {current?.facts && <SelectionAnalysis houses={selected} preferences={prefs}/>}
    </>}
  </div>;
}
