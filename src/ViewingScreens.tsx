import {useRef,useState,type FormEvent} from 'react';
import threshold from '../design-systems/jujian/assets/brand/threshold.svg';
import { Dialog, Icon, SavedPhoto, hasRecordDraft } from './Editor';
import { RentalJourney } from './RentalJourney';
import { QuickCapture } from './QuickCapture';
import { DefectField, HomeComparison } from './DecisionTools';
import { GuideProfileFields, FieldPlaybook } from './CheckGuides';
import type { GuideProfile } from './playbook';
import { historicalTodo } from './contract-model';
import { isOccupancyPhase, phaseOf } from './rental-journey';
import { checklist, type Check, type CheckState, type Finding, type House, type ViewState } from './model';
export type HousePage = 'experience' | 'contracts' | 'journey' | 'space' | import('./HouseRiskTools').RiskPage;
const fieldIcons = ['water', 'light', 'appliance', 'wallet'];
const options: CheckState[] = ['未查', '已检查', '待复看'];
function dateLabel(timestamp: number, time = false) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long', day: 'numeric', ...(time && { hour: '2-digit', minute: '2-digit' }),
  }).format(timestamp);
}

export function closedVisit(data: ViewState) {
  return data.visits.some(entry => entry.visit.id === data.house?.visitId && entry.visit.endedAt !== undefined);
}

export function Home({ data, onStart, onVisit, onArchive, onOpen, onTodos, onCompare, onSelection, onImport, onReport, onChanged }: {
  data: ViewState; onStart: (title?: string) => void; onVisit: (id: string, checkId?: string) => void; onArchive: () => void;
  onSelection: () => void; onImport: () => void; onReport: () => void; onOpen: (target: HousePage) => void; onCompare: () => void; onTodos: () => void; onChanged: () => Promise<void>;
}) {
  const house = data.house;
  const ended = closedVisit(data);
  const pending = data.todos.filter(todo => !todo.done && !historicalTodo(todo, data.contracts[0]?.id));
  const recent = data.findings.reduce<Finding | undefined>((last, record) => !last || record.updatedAt > last.updatedAt ? record : last, undefined);
  const viewing = !house || phaseOf(house) === 'viewing';
  return <>
    {house ? <RentalJourney key={house.id} house={house} data={data} onTodos={onTodos} onArchive={onArchive} onVisit={() => onVisit(house.id)}
      onTool={onOpen} onReport={onReport} onContracts={() => onOpen('contracts')} onSpace={() => onOpen('space')} onChanged={onChanged}/> :
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-copy">
        <h1 id="home-title">住进自己的生活<span className="title-stop">。</span></h1>
        <p className="hero-lede">先了解住进去的生活，再决定租不租。</p>
        <button className="primary-button" onClick={() => onStart()}>开始看房<Icon name="arrow"/></button>
        <button type="button" className="text-button" onClick={onImport}>从房源截图建档</button>
        <button type="button" className="text-button" onClick={() => onOpen('payment')}>对方要求先付款？核对这套房</button>
        <details className="start-contract"><summary>已经拿到合同？</summary><button className="text-button" onClick={() => onOpen('contracts')}>核对合同</button></details>
      </div>
      <div className="hero-art" aria-hidden="true"><img src={threshold} alt=""/></div>
    </section>}
    {data.houses.length >= 2 && <HomeComparison houses={data.houses} onOpen={onCompare} onSelection={onSelection}/>}
    {house && <div className="home-grid">
      <section className="prep-section" aria-labelledby="prep-title">
        {!viewing ? <><div className="section-head"><h2 id="prep-title">房屋工具</h2></div>
          <button className="prep-row" onClick={() => onOpen('contracts')}><Icon name="contract"/>核对合同<Icon name="next"/></button>
          <button className="prep-row" onClick={() => onOpen('space')}><Icon name="home"/>空间布置<Icon name="next"/></button>
        </> : <>
        <div className="section-head"><h2 id="prep-title">{ended ? '这套房的复看待办' : '看房时，先看这四项'}</h2></div>
        {ended ? <div className="prep-list">
          {pending.slice(0, 3).map(todo => <div className="prep-row" key={todo.id}>
            <span className="row-icon"><Icon name="list"/></span>
            <span className="row-copy"><strong>{todo.label}</strong><small>{todo.context}</small></span>
          </div>)}
          {!pending.length && <p className="archive-empty">当前没有未完成的待办。</p>}
        </div> : <div className="prep-list">{checklist.map(([title, hint], index) => <button key={title} className="prep-row"
          onClick={() => onVisit(house.id, data.checks.find(check => check.title === title)?.id)}>
          <span className="row-icon"><Icon name={fieldIcons[index]}/></span>
          <span className="row-copy"><strong>{title}</strong><small>{hint}</small></span><Icon name="next" className="row-arrow"/>
        </button>)}</div>}</>}
      </section>
      <aside className="archive-panel">
        <span className="panel-icon"><Icon name="archive"/></span>
        <p className="eyebrow">本机档案</p>
        <h2>{house.name}</h2>
          <p>{data.checks.filter(check => check.status === '已检查').length} / {data.checks.length} 项已检查 · {data.findings.length} 条记录</p>
          {ended && <p>{data.visits.length} 次到访 · {data.todos.length} 项复看待办</p>}
          {!ended && recent && <button className="recent-finding" onClick={() => onVisit(house.id, recent.checkId)}>
            <small>最近记录 · {recent.kind}</small><strong>{recent.body}</strong><Icon name="next"/></button>}
        <div className="inline-actions">
          <button className="text-button" onClick={() => onOpen('experience')}>住进去的一天</button>
          <button className="text-button" onClick={() => onOpen('journey')}>租房步骤</button>
          {viewing && <button className="text-button" onClick={() => onOpen('contracts')}>核对合同</button>}

        </div>
        <button className="text-button" onClick={onArchive}>查看房屋档案<Icon name="arrow"/></button>
      </aside>
    </div>}
  </>;
}

export function Profile({ data, onArchive }: { data: ViewState; onArchive: () => void }) {
  return <>
    <div className="page-heading"><div><p className="eyebrow">本机资料</p><h1>我的</h1></div></div>
    <section className="storage-panel"><span className="panel-icon"><Icon name="archive"/></span>
      <h2>记录保存在这个浏览器</h2>
      <p>已建立 {data.houses.length} 套房屋档案。下次使用同一设备和浏览器，打开「房屋档案」就能接着看。</p>
      <p>现场文字、照片、合同原文和核实记录保存在本机。在房屋档案的「更多操作」中保存备份，换手机时点「恢复备份」。清除网站数据后需要用备份找回。</p>
      <button className="text-button" onClick={onArchive}>查看房屋档案<Icon name="arrow"/></button>
    </section>
  </>;
}

export function Visit({ data, check, onSwitch, onNewHouse, onSelect, onStatus, onDefect, onRecord, onAdd, onReview, onTodos, onContracts, onCaptured, onRisks, onExperience, busy }: {
  data: ViewState; check?: Check; onSwitch: () => void; onNewHouse: () => void; onSelect: (id: string) => void;
  onStatus: (check: Check, status: CheckState) => void; onDefect: (check: Check, text: string) => void; onRecord: (check: Check, finding?: Finding) => void; onAdd: () => void;
  onExperience: () => void; onRisks: () => void; onCaptured: () => void; onReview: () => void; onTodos: () => void; onContracts: () => void; busy: boolean;
}) {
  const [capture, setCapture] = useState(false);
  const records = data.findings.filter(record => record.checkId === check?.id);
  const defect = data.visits.flatMap(entry => entry.checks).filter(c => c.title === check?.title && c.defect !== undefined).at(-1)?.defect;
  return <>
    <div className="page-heading"><div><p className="eyebrow">看房清单 · {data.visits.length === 1 ? '首次到访' : '第 ' + data.visits.length + ' 次到访'}</p><h1>{data.house?.name}</h1>
      <p>{data.checks.filter(item => item.status === '已检查').length} / {data.checks.length} 项已检查 · {data.findings.length} 条现场记录</p></div>
      <div className="inline-actions"><button className="text-button" onClick={onSwitch}>切换房屋</button>
        <button className="secondary-button" onClick={onNewHouse}><Icon name="add"/>新建房屋</button></div>
    </div>
    <div className="visit-actions">
      {check && <div className="quick-record"><button className="primary-button" onClick={() => onRecord(check)} disabled={busy}
        aria-describedby="quick-record-topic"><Icon name="add"/>记一条</button>
        <span className="muted" id="quick-record-topic">{check.title}</span>
        <button type="button" className="text-button" onClick={()=>setCapture(true)}>现场速记</button></div>}
      {capture && check && <QuickCapture key={check.visitId} check={check} checks={data.checks} onClose={()=>setCapture(false)} onSaved={()=>{setCapture(false);onCaptured();}}/>}
      {data.house && !isOccupancyPhase(phaseOf(data.house)) && <button className="text-button" onClick={onReview} disabled={busy}>结束本次看房<Icon name="arrow"/></button>}
      <button className="text-button" onClick={onExperience} disabled={busy}>记居住体验</button>
      <button className="text-button" onClick={onRisks} disabled={busy}>个性化避坑清单</button>
      <button className="text-button" onClick={onTodos} disabled={busy}>复看待办（{data.todos.filter(todo => !todo.done && !historicalTodo(todo, data.contracts[0]?.id)).length}）</button>
      <button className="text-button" onClick={onContracts} disabled={busy}><Icon name="contract"/>核对合同</button></div>
    <div className="checklist-layout">
      <section className="check-selector" aria-label="检查项目">
        <div className="check-list">{data.checks.map(item => <button key={item.id} className="check-row" disabled={busy}
          aria-current={item.id === check?.id ? 'true' : undefined} onClick={() => onSelect(item.id)}>
          <span className="row-icon"><Icon name={fieldIcons[item.order] || 'list'}/></span>
          <span className="row-copy"><strong>{item.title}</strong><small>{item.status}</small></span><Icon name="next" className="row-arrow"/>
        </button>)}</div>
        <button className="text-button" onClick={onAdd}><Icon name="add"/>添加检查项</button>
      </section>
      {check && <section className="check-detail" id="check-detail" aria-label={check.title} tabIndex={-1}>
        <p className="eyebrow">当前检查项</p><h2>{check.title}</h2>{check.hint && <p className="check-hint">{check.hint}</p>}
        <div className="status-options" role="group" aria-label="检查状态">{options.map(status => <button key={status}
          aria-pressed={check.status === status} disabled={busy} onClick={() => onStatus(check, status)}>{status}</button>)}</div>
        <FieldPlaybook title={check.title} profile={data.house?.guideProfile}/>
        <DefectField key={check.id + '/' + (defect ?? '')} current={defect} busy={busy} onSave={text => onDefect(check, text)}/>
        <div className="section-head findings-heading"><h3>现场记录</h3>
          <button className="text-button" onClick={() => onRecord(check)}><Icon name="add"/>添加记录</button></div>
        {hasRecordDraft(check, data.findings) && <button className="text-button" onClick={() => onRecord(check)}>查看未保存的草稿</button>}
        {records.length ? <ul className="finding-list">{records.map(record => <li className="finding-card" key={record.id}>
          <div className="finding-meta"><strong>{record.kind}{record.speaker && ' · ' + record.speaker}</strong>
            <time dateTime={new Date(record.updatedAt).toISOString()}>{dateLabel(record.updatedAt, true)}</time></div>
          <p className="finding-body">{record.body}</p>
          {record.photo && <SavedPhoto blob={record.photo} original={record.photoOriginal} alt={check.title + '的现场照片'}/>}
          <div><button className="text-button" onClick={() => onRecord(check, record)}>编辑记录</button></div>
        </li>)}</ul> : <p className="empty-records">还没有记录。可以写下现场观察，也可以记下对方的承诺。</p>}
      </section>}
    </div>
  </>;
}

export function NameForm({ house, context, initialName = '', initialProfile, onSubmit, onClose }: {
  house: boolean; context?: string; initialName?: string; initialProfile?: GuideProfile; onSubmit: (name: string, profile?: GuideProfile) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [profile,setProfile] = useState<GuideProfile>(initialProfile ?? {});
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    if (!name.trim()) {
      setError(house ? '请填写房源简称。' : '请填写检查项名称。');
      input.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try { await onSubmit(name.trim(), house && Object.keys(profile).length ? profile : undefined); }
    catch {
      setError('本机写入失败，输入已保留。请重试。');
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return <Dialog title={house ? '新建房屋档案' : '添加检查项'} context={context} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={submit}>
      <label className="field">{house ? '房源简称' : '检查项名称'}
        <input ref={input} data-initial-focus aria-required="true" value={name} disabled={busy}
          onChange={event => { setName(event.target.value); setError(''); }}
          placeholder={house ? '例如，桂花里 402' : '例如，手机信号'}/>
      </label>
      {house && <details className="decision-guide"><summary>房源类型与地区（选填）</summary>
        <GuideProfileFields value={profile} onChange={setProfile}/></details>}
      {house && <p className="muted">档案保存在当前浏览器。清除网站数据会移除本机记录。</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions"><button className="primary-button" type="submit" disabled={busy}>
        {busy ? '正在保存…' : failed ? '重试保存' : house ? '建立档案' : '保存检查项'}<Icon name="arrow"/></button></div>
    </form>
  </Dialog>;
}
