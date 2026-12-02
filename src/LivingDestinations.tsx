import {useState, type FormEvent} from 'react';
import {Dialog} from './Editor';
import {newId} from './drafts';
import {activeDestinations, addDestination, destinationKinds, travelBurden, travelSources, type LivingDestination} from './core/living-destinations';
import {periodLabels, visitPeriods, type LivingExperience, type VisitPeriod} from './core/living-experience';

type Commit = (change:(current:LivingExperience)=>LivingExperience, message:string)=>Promise<void>;
const numberFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const num = (n:number)=>numberFormat.format(n);
export function RouteLine({route}:{route:LivingDestination}) {
  return <div className="living-route-line"><strong>{route.name}</strong><p>{destinationKinds[route.kind]} · {route.period ? periodLabels[route.period] : '时段未记'} · {
    route.weeklyTrips === undefined ? '每周次数待填' : '每周往返 '+route.weeklyTrips+' 次'}</p>
    <p>{route.oneWayMinutes === undefined ? '单程时间待测' : '单程 '+route.oneWayMinutes+' 分钟（'+travelSources[route.timeSource!]+ '）'} · {
      route.oneWayFare === undefined ? '交通费待填' : '单程 ¥'+num(route.oneWayFare)}</p>
    {route.notes && <p>{route.notes}</p>}</div>;
}
function latestRoute(experience:LivingExperience, base?:LivingDestination) {
  let latest = base;
  for (const row of experience.destinations ?? []) {
    if (latest && row.replacesId === latest.id) latest = row;
  }
  return latest;
}
function EditDestination({houseName,experience,base,commit,onClose}:{houseName:string;experience:LivingExperience;base?:LivingDestination;commit:Commit;onClose:()=>void}) {
  const [id] = useState(newId);
  const [when] = useState(()=>new Date().toISOString());
  const [kind,setKind] = useState<LivingDestination['kind']>(base?.kind ?? 'work');
  const [source,setSource] = useState<keyof typeof travelSources|''>(base?.timeSource ?? '');
  const [minutes,setMinutes] = useState(base?.oneWayMinutes?.toString() ?? '');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const latest = latestRoute(experience,base);
  const replaced = latest?.id !== base?.id;
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const word = (key:string)=>String(form.get(key)??'').trim();
    const value = (key:string)=>word(key)==='' ? undefined : Number(word(key));
    const typed = {name:word('name'),kind,weeklyTrips:value('trips'),oneWayFare:value('fare'),
      period:(word('period') || undefined) as VisitPeriod|undefined, notes:word('notes') || undefined,
      oneWayMinutes:minutes==='' ? undefined : Number(minutes), timeSource:minutes==='' || !source ? undefined : source};
    const copyTime = form.get('applyCommute')==='on' && source==='measured' && typed.oneWayMinutes!==undefined;
    setBusy(true);setError('');
    try {
      await commit(current=>{
        const original = replaced ? latest : base;
        // Apply only the user's edits to the current revision after they review a conflict.
        const changed = Object.fromEntries(Object.entries(typed).filter(([key,val])=>!base || base[key as keyof typeof typed]!==val));
        const entry = {...original,...changed,id, recordedAt:when,...(original && {replacesId:original.id})} as LivingDestination;
        const needsRoute = !original || Object.keys(changed).length>0;
        const next = needsRoute ? addDestination(current,entry) : current;
        if (copyTime && next.commuteMinutes!==typed.oneWayMinutes) return {...next,revision:current.revision+1,commuteMinutes:typed.oneWayMinutes};
        return next;
      },'生活路线已保存。');
      onClose();
    } catch(cause) {setError(cause instanceof Error?cause.message:'保存失败，请重试。');} finally {setBusy(false);}
  }
  return <Dialog title={base?'修改目的地':'添加常去目的地'} context={houseName} onClose={onClose} busy={busy}>
    <form onSubmit={event=>void submit(event)}><fieldset className="living-fields" disabled={busy}>
      <label className="field">目的地简称<input data-initial-focus required maxLength={80} name="name" defaultValue={base?.name} placeholder="例如公司、父母家或快递驿站"/></label>
      <div className="living-pair"><label className="field">用途<select value={kind} onChange={e=>setKind(e.target.value as LivingDestination['kind'])}>
        {Object.entries(destinationKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label className="field">常去时段<select name="period" defaultValue={base?.period ?? ''}><option value="">未确定</option>
          {visitPeriods.map(p=><option key={p} value={p}>{periodLabels[p]}</option>)}</select></label>
        <label className="field">每周往返次数<input type="number" min="0" max="140" step="1" inputMode="numeric" name="trips" defaultValue={base?.weeklyTrips} placeholder="未知留空"/></label>
        <label className="field">单程分钟数<input type="number" min="0" max="1440" step="1" inputMode="numeric" value={minutes} onChange={e=>setMinutes(e.target.value)} placeholder="未知留空"/></label>
        <label className="field">时间来源<select required={minutes!==''} value={source} onChange={e=>setSource(e.target.value as keyof typeof travelSources|'')}>
          <option value="">选择来源</option>{Object.entries(travelSources).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label className="field">单程交通费（元）<input type="number" min="0" max="100000" step="0.01" inputMode="decimal" name="fare" defaultValue={base?.oneWayFare} placeholder="步行可填 0"/></label></div>
      <label className="field">路线或时间说明（选填）<textarea name="notes" maxLength={500} rows={2} defaultValue={base?.notes} placeholder="如东门要绕行、晚上九点停止取件、时长依据公交时刻表"/></label>
      {source==='measured' && minutes!=='' && ['work','school'].includes(kind) && <label><input type="checkbox" name="applyCommute"/> 用本次实测更新选房对比中的单程通勤</label>}
      {replaced && <div className="living-gap">此路线已在另一页面更新，请核对最新版后保存本次修改。
        {latest && <RouteLine route={latest}/>}</div>}
      {error && <p role="alert">{error}</p>}
      <button className="primary-button">{busy?'正在保存…':replaced?'核对后保存我的改动':'保存目的地'}</button>
    </fieldset></form>
  </Dialog>;
}
export function LivingDestinations({experience,houseName,commit}:{experience:LivingExperience;houseName:string;commit:Commit}) {
  const [editing,setEditing] = useState<{base?:LivingDestination}>();
  const routes = activeDestinations(experience);
  const totals = travelBurden(experience);
  return <section className="living-section" aria-label="我的生活范围">
    <div className="living-section-head"><h2>我的生活范围</h2><button className="secondary-button" onClick={()=>setEditing({})}>添加目的地</button></div>
    {!routes.length ? <div className="living-empty"><p>从这套房出发，你每周会去哪里？记下常去地点的简称、往返次数和门到门用时。</p></div> : <>
      <div className="living-route-summary"><div><h3>出行时间{totals.timeMissing.length?'小计':''}</h3>
        <p>{totals.knownTimes?'每周 '+num(totals.weeklyMinutes/60)+' 小时 · 月均 '+num(totals.monthlyMinutes/60)+' 小时':'待填写'}</p>
        {totals.estimatedRoutes>0 && <small>含 {totals.estimatedRoutes} 条估计时长</small>}
        {totals.timeMissing.length>0 && <small>缺次数或时长 · {totals.timeMissing.join('、')}</small>}</div>
        <div><h3>交通费{totals.fareMissing.length?'小计':''}</h3><p>{totals.knownFares?'每周 ¥'+num(totals.weeklyFare)+' · 月均 ¥'+num(totals.monthlyFare):'待填写'}</p>
          {totals.fareMissing.length>0 && <small>缺次数或单价 · {totals.fareMissing.join('、')}</small>}</div></div>
      <p className="muted">每次往返按两个单程计算。月均按每年 52 周折算，取决于你填写的频次与单程情况。</p>
      <ul className="living-tasks">{routes.map(route=><li key={route.id}><RouteLine route={route}/>
        <button className="text-button" aria-label={'修改目的地 · '+route.name} onClick={()=>setEditing({base:route})}>修改路线</button></li>)}</ul>
      {(experience.destinations?.length??0)>routes.length && <details className="living-details"><summary>历史路线</summary>
        <ul className="living-tasks">{experience.destinations!.filter(row=>!routes.some(route=>route.id===row.id)).map(row=><li key={row.id}>
          <RouteLine route={row}/><small>{new Date(row.recordedAt).toLocaleString('zh-CN')}</small></li>)}</ul></details>}
    </>}
    {editing && <EditDestination houseName={houseName} experience={experience} base={editing.base} commit={commit} onClose={()=>setEditing(undefined)}/>}
  </section>;
}
