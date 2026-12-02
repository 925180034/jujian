import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {Dialog, Icon} from './Editor';
import {newId} from './drafts';
import {LivingDestinations, RouteLine} from './LivingDestinations';
import type {House} from './model';
import {
  addObservation, buildLivingDay, buildRevisitPlan, completeRevisit, dimensionLabels, effectLabels, livingChecks,
  periodAtHour, periodLabels, remedyLabels, saveRevisitPlan, sourceLabels, visitPeriods,
  type LivingDimension, type LivingExperience, type LivingObservation, type LivingPeriod, type LivingRevisitTask, type VisitPeriod,
} from './core/living-experience';
import {readSearchPreferences, saveLivingExperience} from './platform/living-decision';
import './living-experience.css';

const emptyExperience: LivingExperience = {revision: 0, observations: []};
const entries = <T extends Record<string,string>>(map:T) => Object.entries(map) as [keyof T,string][];
const dateFormat = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'});
type Tab = 'observations'|'day'|'revisit'|'destinations';
type DayPrefs = {priorities?: readonly string[]; wakeTime?: string; sleepTime?: string; workDays?: number};
type Change = (current: LivingExperience) => LivingExperience;
type Commit = (change: Change, message: string) => Promise<void>;
const asLocalTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0,16);
function errorMessage(cause: unknown) {return cause instanceof Error ? cause.message : '未能保存，请重试。';}

function ObservationLine({observation:o, full = false}:{observation:LivingObservation; full?:boolean}) {
  const details = [o.window && (o.window === 'open' ? '开窗' : '关窗'), o.conditions, effectLabels[o.effect],
    o.remedy && remedyLabels[o.remedy], o.improvementBudget !== undefined && '预计改善费用 '+o.improvementBudget+' 元'].filter(Boolean);
  return <div className="living-note">
    <small>{o.room} · {periodLabels[o.period]} · {sourceLabels[o.source]}{o.reportedBy && '（'+o.reportedBy+'）'}</small>
    <p>{o.note}</p>
    {!full && o.effect === 'negative' && <small>有困扰</small>}
    {full && <small>{dimensionLabels[o.dimension]} · {details.join(' · ')}<br/>
      {o.source==='reported' || o.timeBasis==='entry' ? '记于 ' : '观察于 '}<time dateTime={o.observedAt}>{dateFormat.format(new Date(o.observedAt))}</time></small>}
  </div>;
}

function ObservationEditor({houseName, rooms, startRoom, startDimension, task, onClose, commit}:{
  houseName:string; rooms:string[]; startRoom:string; startDimension?:LivingDimension; task?:LivingRevisitTask; onClose:()=>void; commit:Commit;
}) {
  const [id] = useState(newId);
  const [when, setWhen] = useState(() => asLocalTime(new Date()));
  const [period,setPeriod] = useState<LivingPeriod>(() => periodAtHour(new Date().getHours()));
  const [dimension,setDimension] = useState<LivingDimension|''>(task?.dimension ?? startDimension ?? '');
  const [source,setSource] = useState<LivingObservation['source']>('observed');
  const [checkId,setCheckId] = useState(task?.checkId ?? '');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const roomList = useId();
  const matched = !task || (period === task.period && source === 'observed');
  const check = livingChecks.find(c => c.id === checkId);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name:string) => String(form.get(name) ?? '').trim();
    const date = new Date(when);
    if (!Number.isFinite(date.getTime())) {setError('请填写观察或获知时间。');return;}
    if (!dimension || !note.trim()) {setError('请选择观察项目，并记下一句具体情况。');return;}
    const windowState = field('window');
    const remedy = field('remedy') as LivingObservation['remedy'];
    const record:LivingObservation = {id, dimension, note:note.trim(), room:task?.room ?? (field('room') || '位置未记'),
      period, source, effect:field('effect') as LivingObservation['effect'], observedAt:date.toISOString(),
      ...(source==='observed' && period!==periodAtHour(date.getHours()) && {timeBasis:'entry' as const}),
      ...(checkId && {checkId}), ...((windowState === 'open' || windowState === 'closed') && {window:windowState}),
      ...(field('conditions') && {conditions:field('conditions')}), ...(source === 'reported' && field('reportedBy') && {reportedBy:field('reportedBy')}),
      ...(remedy && {remedy}), ...(field('budget') && {improvementBudget:Number(field('budget'))})};
    setBusy(true);setError('');
    try {
      await commit(current => task && matched ? completeRevisit(current, task.id, record) : addObservation(current, record),
        task && matched ? '复看结果已保存。' : '观察已保存到本房档案。');
      onClose();
    } catch (cause) {setError(errorMessage(cause));} finally {setBusy(false);}
  }
  return <Dialog title={task ? '记录复看结果' : '记下现场观察'} context={houseName} onClose={onClose} busy={busy}>
    <form onSubmit={event => void submit(event)}>
      <fieldset disabled={busy} className="living-fields">
        {task && <div className="living-instruction"><strong>{task.title}</strong><p>{periodLabels[task.period]} · {task.room}</p></div>}
        <label className="field">观察原话<textarea data-initial-focus rows={2} maxLength={2000} required
          placeholder="例如：次卧关窗后，床头还能听见隔壁用水声。" value={note} onChange={e=>setNote(e.target.value)}/></label>
        <div className="living-pair">
          <label className="field">观察项目<select required value={dimension} disabled={!!task} onChange={e=>{
            setDimension(e.target.value as LivingDimension);setCheckId('');
          }}><option value="" disabled>选择项目</option>{entries(dimensionLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field">房间或位置<input name="room" list={roomList} maxLength={80}
            readOnly={!!task} defaultValue={task?.room ?? startRoom} placeholder="如次卧床头"/></label>
          <datalist id={roomList}>{rooms.map(r=><option key={r} value={r}/>)}</datalist>
          <label className="field">来源<select value={source} onChange={e=>{
            const next = e.target.value as LivingObservation['source'];
            setSource(next);setPeriod(next === 'reported' ? 'unknown' : periodAtHour(new Date(when).getHours()));
          }}>{entries(sourceLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field">所述时段<select value={period} onChange={e=>setPeriod(e.target.value as LivingPeriod)}>
            {entries(periodLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        {source === 'observed' && when && period !== periodAtHour(new Date(when).getHours()) &&
          <p className="muted">按你选择的时段归档，另记本次录入时间。可展开下方条件补填实际观察时间。</p>}
        {source === 'reported' && <label className="field">谁说的（选填）<input name="reportedBy" maxLength={80} placeholder="如房东、前租客"/></label>}
        <label className="field">你的感受<select name="effect" defaultValue="neutral">
          {entries(effectLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <details className="living-details"><summary>补充检查条件、时间或改善费用</summary>
          <div className="form-stack">
            {!task && <label className="field">具体检查<select value={checkId} onChange={e=>setCheckId(e.target.value)}>
              <option value="">自行描述</option>{livingChecks.filter(c=>c.dimension===dimension).map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
            </select></label>}
            {check && <p className="muted">{check.instruction}</p>}
            <label className="field">窗户状态<select name="window" defaultValue=""><option value="">未记录</option><option value="open">开窗</option><option value="closed">关窗</option></select></label>
            <label className="field">其他条件<input name="conditions" maxLength={300} placeholder="如阴天、开启排风扇、周末"/></label>
            <label className="field">{source === 'reported' ? '获知时间' : '观察时间'}<input type="datetime-local" required value={when}
              onChange={e=>{setWhen(e.target.value); const time=new Date(e.target.value);
                if (source==='observed' && Number.isFinite(time.getTime())) setPeriod(periodAtHour(time.getHours()));}}/></label>
            <div className="living-pair">
              <label className="field">可改善程度<select name="remedy" defaultValue=""><option value="">未记录</option>
                {entries(remedyLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field">预计改善费（元）<input type="number" min="0" step="0.01" max="1000000" inputMode="decimal" name="budget" placeholder="选填"/></label>
            </div>
          </div></details>
        {task && !matched && <p className="living-gap">这条记录可以单独保存。完成本项需要{periodLabels[task.period]}在{task.room}的亲自观察。</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary-button">{busy ? '正在保存…' : task && matched ? '保存结果并完成复看' : '保存观察'}</button>
      </fieldset>
    </form>
  </Dialog>;
}

function FactsEditor({current,houseName,onClose,commit}:{current:LivingExperience;houseName:string;onClose:()=>void;commit:Commit}) {
  const [base] = useState(current);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const changed = base.commuteMinutes !== current.commuteMinutes || base.petsAllowed !== current.petsAllowed || base.privateBathroom !== current.privateBathroom;
  const choose = (v:boolean|undefined) => v === undefined ? '' : String(v);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const boolean = (key:string) => form.get(key) === '' ? undefined : form.get(key) === 'true';
    const minutes = String(form.get('minutes') ?? '').trim();
    const facts = {commuteMinutes: minutes === '' ? undefined : Number(minutes), petsAllowed:boolean('pets'), privateBathroom:boolean('bath')};
    setBusy(true);setError('');
    try {
      await commit(latest=>{
        const next = {...latest};
        if (facts.commuteMinutes !== base.commuteMinutes) next.commuteMinutes = facts.commuteMinutes;
        if (facts.petsAllowed !== base.petsAllowed) next.petsAllowed = facts.petsAllowed;
        if (facts.privateBathroom !== base.privateBathroom) next.privateBathroom = facts.privateBathroom;
        if (next.commuteMinutes === latest.commuteMinutes && next.petsAllowed === latest.petsAllowed && next.privateBathroom === latest.privateBathroom) return latest;
        return {...next, revision: latest.revision + 1};
      }, '房源条件已保存。');
      onClose();
    } catch (cause) {setError(errorMessage(cause));} finally {setBusy(false);}
  }
  return <Dialog title="实际通勤与房源条件" context={houseName} onClose={onClose} busy={busy}>
    <form onSubmit={e=>void submit(e)}><fieldset className="living-fields" disabled={busy}>
      <label className="field">实测单程通勤（分钟）<input data-initial-focus type="number" name="minutes" min="0" max="1440" step="1" inputMode="numeric"
        defaultValue={base.commuteMinutes ?? ''} placeholder="从房门到日常目的地，未知留空"/></label>
      <label className="field">允许养宠<select name="pets" defaultValue={choose(base.petsAllowed)}><option value="">待确认</option><option value="true">允许</option><option value="false">不允许</option></select></label>
      <label className="field">独立卫生间<select name="bath" defaultValue={choose(base.privateBathroom)}><option value="">待确认</option><option value="true">有独卫</option><option value="false">共用卫生间</option></select></label>
      {changed && <p className="living-gap">已存条件有更新。{factSummary(current)}。只会保存你在此处改动的项目。</p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary-button">{busy?'正在保存…':changed?'核对后保存我的改动':'保存房源条件'}</button>
    </fieldset></form>
  </Dialog>;
}
function factSummary(experience:LivingExperience) {
  return [experience.commuteMinutes === undefined ? '单程通勤待测' : '单程 '+experience.commuteMinutes+' 分钟',
    experience.petsAllowed === undefined ? '养宠待确认' : experience.petsAllowed ? '允许养宠' : '不允许养宠',
    experience.privateBathroom === undefined ? '独卫待确认' : experience.privateBathroom ? '有独卫' : '共用卫生间'].join(' · ');
}

function EvidencePanel({experience, room, onRoom, dimension, onDimension, onAdd}:{
  experience:LivingExperience;room:string;onRoom:(room:string)=>void;dimension:LivingDimension;onDimension:(v:LivingDimension)=>void;onAdd:()=>void;
}) {
  const observations = experience.observations;
  const records = observations.filter(o=>!room || o.room===room).slice().sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
  const byDimension = records.filter(o=>o.dimension===dimension);
  const [expanded,setExpanded] = useState(false);
  return <div className="living-section">
    <div className="living-section-head"><h2>哪些时段看过了</h2></div>
    <div className="living-pair living-filters">
      <label className="field">观察位置<select value={room} onChange={e=>onRoom(e.target.value)}><option value="">全部位置</option>
        {[...new Set(observations.map(o=>o.room))].map(r=><option key={r}>{r}</option>)}</select></label>
      <label className="field">查看时段覆盖<select value={dimension} onChange={e=>onDimension(e.target.value as LivingDimension)}>
        {entries(dimensionLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    </div>
    <ul className="living-period-grid">{visitPeriods.map(p=>{
      const rows = byDimension.filter(o=>o.period===p);
      const seen = rows.filter(o=>o.source==='observed').length;
      const concern = rows.some(o=>o.source==='observed' && o.effect==='negative');
      const positive = rows.some(o=>o.source==='observed' && o.effect==='positive');
      return <li key={p} data-seen={!!seen}><strong>{periodLabels[p]}</strong>
        <span>{seen?'实地 '+seen+' 条':rows.length?'仅有转述':'尚未观察'}</span>
        {concern && <small className="living-gap">{positive?'感受不一':'有困扰'}</small>}</li>;
    })}</ul>
    {byDimension.some(o=>o.period==='unknown') && <p className="muted">另有 {byDimension.filter(o=>o.period==='unknown').length} 条记录未注明时段。</p>}
    <div className="living-section-head"><h2>{room || '全部位置'}的记录</h2><span>{records.length} 条</span></div>
    {records.length ? <><ul className="living-evidence">{(expanded ? records : records.slice(0,6)).map(o=><li key={o.id}><ObservationLine observation={o} full/></li>)}</ul>
      {records.length>6 && <button className="text-button" onClick={()=>setExpanded(!expanded)}>{expanded?'收起记录':'查看全部 '+records.length+' 条'}</button>}</> :
      <div className="living-empty"><p>还没有本房的观察。可以先记下刚才听见的声音，或眼前的采光。</p>
        <button className="text-button" onClick={onAdd}>记第一条观察</button></div>}
  </div>;
}

function DayPanel({experience,prefs}:{experience:LivingExperience; prefs:DayPrefs}) {
  const day = buildLivingDay(experience,prefs);
  return <section className="living-section" aria-label="模拟一天">
    <div className="living-section-head"><h2>如果住在这里</h2></div>
    <p className="muted">按作息查看本房各时段的原话与待查项。{prefs.workDays !== undefined && '每月到岗 '+prefs.workDays+' 天。'}</p>
    <ol className="living-day">{day.map(scene=><li key={scene.id}>
      <span className="living-time">{scene.time ?? periodLabels[scene.period]}</span>
      <div><h3>{scene.title}</h3>{scene.fact && <p>{scene.fact}</p>}
        {scene.evidence.length>0 && <ul className="living-scene-evidence">{scene.evidence.map(o=><li key={o.id}><ObservationLine observation={o}/></li>)}</ul>}
        {scene.destinations.map(d=><RouteLine key={d.id} route={d}/>)}
        {scene.mixed.length > 0 && <p className="living-gap">同一时段既有符合期待的记录，也有困扰 · {scene.mixed.map(d=>dimensionLabels[d]).join('、')}</p>}
        {!!scene.missing.length && <p className="living-gap">{periodLabels[scene.period]}待实地观察 · {scene.missing.map(d=>dimensionLabels[d]).join('、')}</p>}
      </div></li>)}</ol>
  </section>;
}

function RevisitPanel({experience,prefs,commit,onRecord,busy}:{
  experience:LivingExperience;prefs:DayPrefs;commit:Commit;onRecord:(task:LivingRevisitTask)=>void;busy:boolean;
}) {
  const [period,setPeriod] = useState<VisitPeriod|''>('');
  const [error,setError] = useState('');
  const saved = experience.revisitTasks ?? [];
  const plan = buildRevisitPlan(experience,prefs.priorities,period || undefined);
  const additions = plan.items.filter(t=>!saved.some(old=>old.id===t.id));
  const opened = saved.filter(t=>!t.resultObservationId);
  const completed = saved.filter(t=>t.resultObservationId);
  const observations = new Map(experience.observations.map(o=>[o.id,o]));
  function details(task:LivingRevisitTask) {
    const origin = task.sourceObservationId && observations.get(task.sourceObservationId);
    return <><p className="living-task-meta">{periodLabels[task.period]} · {task.room} · 约 {task.minutes} 分钟</p>
      <h3>{task.title}</h3><p>{livingChecks.find(c=>c.id===task.checkId)?.instruction}</p>
      <p className="living-gap">{task.reason}</p>{origin && <details className="living-details"><summary>查看这条建议的依据</summary>
        <ObservationLine observation={origin} full/></details>}</>;
  }
  return <section className="living-section" aria-label="30 分钟复看">
    {opened.length > 0 && <><div className="living-section-head"><h2>已加入的复看任务</h2><span>{opened.length} 项</span></div>
      <ul className="living-tasks">{opened.map(t=><li key={t.id}>{details(t)}
        <button className="secondary-button" onClick={()=>onRecord(t)}>记录复看结果</button></li>)}</ul></>}
    <div className="living-section-head"><h2>30 分钟怎么用</h2></div>
    <label className="field living-filters">这次什么时候去<select value={period} onChange={e=>{setPeriod(e.target.value as VisitPeriod|''); setError('');}}>
      <option value="">按待查事项推荐</option>{visitPeriods.map(p=><option key={p} value={p}>{periodLabels[p]}</option>)}</select></label>
    {plan.items.length ? <><p className="muted">{periodLabels[plan.period]} · 建议 {plan.items.length} 项 · 约 {plan.minutes} 分钟，往返路程另计。</p>
      {additions.length>0 && <ol className="living-tasks">{additions.map(task=><li key={task.id}>{details(task)}</li>)}</ol>}
      <button className="primary-button" disabled={busy || !additions.length} onClick={async()=>{
        setError('');
        try {await commit(current=>saveRevisitPlan(current,plan),'已加入本房复看任务。');}
        catch(cause) {setError(errorMessage(cause));}
      }}>{additions.length ? '加入 '+additions.length+' 项复看任务' : '已加入复看任务'}</button></> :
      <p className="living-empty">这个时段的建议均已有实地结果。可以换个时段查看其他缺口。</p>}
    {error && <p role="alert">{error}</p>}
    {completed.length > 0 && <details className="living-details"><summary>已完成的复看 · {completed.length} 项</summary>
      <ul className="living-tasks">{completed.map(t=><li key={t.id}><h3>{t.title}</h3>
        <ObservationLine observation={observations.get(t.resultObservationId!)!} full/></li>)}</ul></details>}
  </section>;
}

type Props = {house:House;onChanged:()=>Promise<void>;onBack:()=>void;initialTab?:Tab};
export function LivingExperiencePage(props:Props) {
  return <LivingExperienceContent key={props.house.id} {...props}/>;
}
function LivingExperienceContent({house,onChanged,onBack,initialTab='observations'}:Props) {
  const [local,setLocal] = useState<LivingExperience>(house.livingExperience ?? emptyExperience);
  const experience = house.livingExperience && house.livingExperience.revision > local.revision ? house.livingExperience : local;
  const [prefs,setPrefs] = useState<DayPrefs>({});
  const [preferenceError,setPreferenceError] = useState('');
  useEffect(()=>{
    let live=true;
    readSearchPreferences().then(p=>{if (live && p.revision>0) setPrefs(p);}, ()=>{if(live) setPreferenceError('作息偏好暂时无法读取，先按时段查看。');});
    return ()=>{live=false;};
  },[]);
  const [tab,setTab] = useState<Tab>(initialTab);
  const [room,setRoom] = useState('');
  const [dimension,setDimension] = useState<LivingDimension>('quiet');
  const [editor,setEditor] = useState<{task?:LivingRevisitTask;dimension?:LivingDimension}>();
  const [facts,setFacts] = useState(false);
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const [message,setMessage] = useState('');
  const rooms = [...new Set([...experience.observations.map(o=>o.room),...(house.measuredRooms ?? []).map(r=>r.name),
    '卧室','客厅','厨房','卫生间','玄关','通勤路线','小区周边'])];
  async function commit(change:Change, feedback:string) {
    if (lock.current) throw new Error('正在保存上一项，请稍后再试。');
    lock.current = true;setBusy(true);setMessage('');
    try {
      const next = change(experience);
      if (next !== experience) await saveLivingExperience(house.id,next,experience.revision);
      setLocal(next);
      try {await onChanged();setMessage(feedback);} catch {setMessage(feedback+' 档案列表暂未刷新。');}
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'ConflictError') {
        try {await onChanged();} catch {throw new Error('另一页面已更新，最新记录暂时无法读取。请稍后再试。');}
        throw new Error('另一页面已更新。已刷新本房记录并保留输入，可核对后再保存。');
      }
      throw cause;
    } finally {lock.current = false;setBusy(false);}
  }
  return <div className="living-page">
    <button className="text-button" onClick={onBack}><Icon name="back"/>返回</button>
    <div className="page-heading"><div><p className="eyebrow">{house.name}</p><h1>居住体验</h1></div>
      <button className="primary-button" onClick={()=>setEditor({})}><Icon name="add"/>记下观察</button></div>
    <div className="living-facts"><span>{factSummary(experience)}</span><button className="text-button" onClick={()=>setFacts(true)}>编辑房源条件</button></div>
    <nav className="living-tabs" aria-label="居住体验视图">
      {([['observations','观察记录'],['day','模拟一天'],['destinations','生活范围'],['revisit','30 分钟复看']] as const).map(([id,label])=>
        <button key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);setMessage('');}}>{label}</button>)}
    </nav>
    {preferenceError && tab!=='observations' && <p className="muted">{preferenceError}</p>}
    {message && <p role="status" className="living-feedback">{message}</p>}
    {tab==='observations' && <EvidencePanel experience={experience} room={room} onRoom={setRoom} dimension={dimension} onDimension={setDimension}
      onAdd={()=>setEditor({dimension})}/>}
    {tab==='day' && <DayPanel experience={experience} prefs={prefs}/>}
    {tab==='destinations' && <LivingDestinations experience={experience} houseName={house.name} commit={commit}/>}
    {tab==='revisit' && <RevisitPanel experience={experience} prefs={prefs} commit={commit} busy={busy} onRecord={task=>setEditor({task})}/>}
    {editor && <ObservationEditor houseName={house.name} rooms={rooms} startRoom={room} startDimension={editor.dimension} task={editor.task} commit={commit} onClose={()=>setEditor(undefined)}/>}
    {facts && <FactsEditor houseName={house.name} current={experience} onClose={()=>setFacts(false)} commit={commit}/>}
  </div>;
}
