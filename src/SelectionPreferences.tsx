import { useState, type FormEvent } from 'react';
import { discoveryQuestions, isSearchPreferences, priorityLabels, type Priority, type SearchPreferences } from './core/selection';
import { readSearchPreferences, saveSearchPreferences } from './platform/living-decision';

export function preferenceSummary(p:SearchPreferences) {
  const limits=[p.maxMonthlyCost!==undefined && '月支出 ≤ ¥'+p.maxMonthlyCost,
    p.maxCommuteMinutes!==undefined && '单程 ≤ '+p.maxCommuteMinutes+' 分钟',p.needsPets && '可养宠',p.needsPrivateBathroom && '独卫'].filter(Boolean);
  const likes=p.priorities.map(key=>priorityLabels[key as Priority]);
  return [...limits,...likes].join(' · ') || '还没有设置底线或关注项';
}
function Discovery({draft,onChange}:{draft:SearchPreferences;onChange:(v:SearchPreferences)=>void}) {
  const [index,setIndex]=useState(0);
  const question=discoveryQuestions[index];
  const answers=draft.tradeoffs??{};
  const suggestions=[...new Set(Object.values(answers))];
  function choose(key?:string) {
    const next={...answers};
    if(key) next[question.id]=key; else delete next[question.id];
    onChange({...draft,tradeoffs:next});
    setIndex(Math.min(index+1,discoveryQuestions.length-1));
  }
  function adopt() {
    onChange({...draft,priorities:[...new Set([...draft.priorities,...suggestions])],
      compromises:draft.compromises?.filter(key=>!suggestions.includes(key))});
  }
  return <details className="selection-discovery"><summary>做几道生活取舍题</summary>
    <p className="muted">可以跳过，也可以改选。选出关注项后，由你决定是否用于比较。</p>
    <fieldset className="selection-fieldset"><legend>{index+1} / {discoveryQuestions.length}　{question.question}</legend>
      <div className="selection-quiz-answers">{question.options.map(([key,label])=><button type="button" key={key}
        aria-pressed={answers[question.id]===key} onClick={()=>choose(key)}>{label}</button>)}</div>
    </fieldset>
    <div className="selection-quiz-nav"><button type="button" className="text-button" disabled={index===0} onClick={()=>setIndex(index-1)}>上一题</button>
      <button type="button" className="text-button" onClick={()=>choose()}>跳过此题</button>
      <button type="button" className="text-button" disabled={index===discoveryQuestions.length-1} onClick={()=>setIndex(index+1)}>下一题</button></div>
    {suggestions.length>0 && <div className="selection-answers"><p>你选过的生活取舍</p><ul>{discoveryQuestions.map((q,i)=>{
      const answer=q.options.find(([key])=>key===answers[q.id]);
      return answer && <li key={q.id}><button type="button" onClick={()=>setIndex(i)}>{answer[1]} <span>改选</span></button></li>;
    })}</ul><button type="button" className="secondary-button" onClick={adopt}
      disabled={suggestions.every(key=>draft.priorities.includes(key))}>将这些选择加入「尽量满足」</button></div>}
  </details>;
}

export function SelectionPreferences({saved,onSaved,onReload,onClose}:{saved:SearchPreferences;onSaved:(v:SearchPreferences)=>void;onReload:(v:SearchPreferences)=>void;onClose:()=>void}) {
  const [draft,setDraft]=useState<SearchPreferences>(saved);
  const [error,setError]=useState('');
  const [conflict,setConflict]=useState(false);
  const [busy,setBusy]=useState(false);
  async function submit(e:FormEvent) {
    e.preventDefault();
    if(busy) return;
    const next={...draft,revision:draft.revision+1};
    if(!isSearchPreferences(next)) {setError('请检查预算、通勤、到岗天数和作息时间。');return;}
    setBusy(true);setError('');
    try {
      await saveSearchPreferences(next,draft.revision);
      onSaved(next);
    } catch(e) {
      setConflict(e instanceof Error && e.name==='ConflictError');
      setError(e instanceof Error ? e.message : '保存失败，输入已保留。');
    } finally {setBusy(false);}
  }
  async function loadLatest() {
    setBusy(true);
    try {
      const fresh=await readSearchPreferences();
      setDraft(fresh);onReload(fresh);setConflict(false);setError('已载入最新保存的需求，请重新核对后保存。');
    } catch {setError('重读失败，当前输入已保留。');} finally {setBusy(false);}
  }
  function toggle(field:'priorities'|'compromises',key:string) {
    const toggled=draft[field]??[];
    const other=field==='priorities'?'compromises':'priorities';
    setDraft({...draft,[field]:toggled.includes(key)?toggled.filter(v=>v!==key):[...toggled,key],
      [other]:draft[other]?.filter(v=>v!==key)??[]});
  }
  return <form className="selection-editor" onSubmit={submit}><fieldset className="selection-editor-body" disabled={busy}>
    <fieldset className="selection-fieldset"><legend>必须满足</legend>
      <div className="selection-form-grid">
        <label className="field">月支出上限（元）<input type="number" inputMode="decimal" min="0" max="1000000" step="0.01" placeholder="不限"
          value={draft.maxMonthlyCost??''} onChange={e=>setDraft({...draft,maxMonthlyCost:e.target.value===''?undefined:Number(e.target.value)})}/></label>
        <label className="field">单程通勤上限（分钟）<input type="number" inputMode="numeric" min="0" max="1440" step="1" placeholder="不限"
          value={draft.maxCommuteMinutes??''} onChange={e=>setDraft({...draft,maxCommuteMinutes:e.target.value===''?undefined:Number(e.target.value)})}/></label>
      </div>
      <div className="selection-flex"><label className="selection-toggle"><input type="checkbox" checked={draft.needsPets??false}
        onChange={e=>setDraft({...draft,needsPets:e.target.checked})}/>必须允许养宠</label>
        <label className="selection-toggle"><input type="checkbox" checked={draft.needsPrivateBathroom??false}
          onChange={e=>setDraft({...draft,needsPrivateBathroom:e.target.checked})}/>必须有独立卫生间</label></div>
    </fieldset>
    <Discovery draft={draft} onChange={setDraft}/>
    {(['priorities','compromises'] as const).map(field=><fieldset className="selection-fieldset" key={field}>
      <legend>{field==='priorities'?'尽量满足':'可以妥协'}</legend><div className="selection-pills">{Object.entries(priorityLabels).map(([key,label])=>
        <label className="selection-toggle" key={key}><input type="checkbox" checked={draft[field]?.includes(key)??false}
          onChange={()=>toggle(field,key)}/>{label}</label>)}</div></fieldset>)}
    <fieldset className="selection-fieldset"><legend>作息与到岗</legend><div className="selection-form-grid selection-routine">
      <label className="field">每月到岗天数<input type="number" min="0" max="31" step="1" required
        value={Number.isFinite(draft.workDays)?draft.workDays:''} onChange={e=>setDraft({...draft,workDays:e.target.valueAsNumber})}/></label>
      <label className="field">起床时间<input type="time" required value={draft.wakeTime} onChange={e=>setDraft({...draft,wakeTime:e.target.value})}/></label>
      <label className="field">入睡时间<input type="time" required value={draft.sleepTime} onChange={e=>setDraft({...draft,sleepTime:e.target.value})}/></label>
    </div></fieldset>
    {error && <p role="alert">{error}</p>}
    {conflict && <button type="button" className="secondary-button" onClick={()=>void loadLatest()}>舍弃草稿，载入最新需求</button>}
    <div className="selection-flex"><button className="primary-button" disabled={busy || conflict}>{busy?'保存中…':'保存找房需求'}</button>
      <button type="button" className="text-button" onClick={onClose}>取消</button></div>
  </fieldset></form>;
}
