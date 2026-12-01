import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import brandMark from '../design-systems/jujian/assets/brand/logo.svg';
import threshold from '../design-systems/jujian/assets/brand/threshold.svg';
import { Dialog, Icon, LocalPhoto, newId, RecordEditor, hasRecordDraft } from './Editor';
import { DepartureReview, FollowUpList } from './FollowUp';
import { Contracts } from './Contracts';
import { isDemo } from './storage-context';
import { RentalJourney } from './RentalJourney';
import { phaseLabels, phaseOf } from './rental-journey';
import { DeleteHouseDialog } from './DeleteHouseDialog';
import { editorKey, finishHouseCleanup, pendingKey, positionKey, reconcileHouseCleanup, subscribeHouseCleanup } from './house-cleanup';
import { historicalTodo } from './contract-model';
import { checklist, type Check, type CheckState, type Finding, type House, type ViewState } from './model';
import { addCheck, createHouse, listDeletedHouseIds, loadView, restoreHouse, selectHouse, setStatus, startRevisit } from './store';

type HousePage = 'contracts' | 'journey' | 'space';
const SpaceWorkspace = lazy(async () => ({ default: (await import('./SpaceWorkspace')).SpaceWorkspace }));
type Page = 'home' | 'archive' | 'profile' | 'visit' | 'review' | 'todos' | HousePage;
type Position = { page: Page; houseId?: string; visitId?: string; checkId?: string; versionId?: string; itemId?: string; todoId?: string };
type Modal =
  | { type: 'house'; id: string; visitId: string; firstTitle?: string; name?: string; nextPage?: HousePage }
  | { type: 'check'; house: House; id: string; name?: string }
  | { type: 'delete'; house: House }
  | { type: 'record'; check: Check; houseName: string; finding?: Finding };
type Problem = { message: string; retry?: () => void };
type OpenEditor = { houseId: string; checkId: string; findingId?: string };

type NameModal = Extract<Modal, { type: 'house' | 'check' }>;
const fieldIcons = ['water', 'light', 'appliance', 'wallet'];
const options: CheckState[] = ['未查', '已检查', '待复看'];
const navItems = [
  { page: 'home', icon: 'home', label: '首页' },
  { page: 'archive', icon: 'archive', label: '房屋档案' },
  { page: 'profile', icon: 'user', label: '我的' },
] as const;

function readTab<T>(key: string): T | undefined {
  try { return JSON.parse(sessionStorage.getItem(key) || 'null') ?? undefined; }
  catch { return undefined; }
}
function rememberTab(key: string, value?: unknown) {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* Committed data and the last visited checklist remain in IndexedDB. */ }
}

function dateLabel(timestamp: number, time = false) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long', day: 'numeric', ...(time && { hour: '2-digit', minute: '2-digit' }),
  }).format(timestamp);
}

function closedVisit(data: ViewState) {
  return data.visits.some(entry => entry.visit.id === data.house?.visitId && entry.visit.endedAt !== undefined);
}

function modalHouseId(modal: Modal) {
  if (modal.type === 'house') return modal.id;
  if (modal.type === 'record') return modal.check.houseId;
  return modal.house.id;
}

function withoutDeletedHouses(view: ViewState, removed: Set<string>): ViewState {
  if (!view.houses.some(house => removed.has(house.id))) return view;
  const houses = view.houses.filter(house => !removed.has(house.id));
  if (view.house && removed.has(view.house.id)) {
    return { houses, checks: [], findings: [], visits: [], todos: [], contracts: [], contractItems: [], analyses: [] };
  }
  return { ...view, houses };
}

function Navigation({ mobile, page, onPage }: { mobile?: boolean; page: Page; onPage: (page: Page) => void }) {
  return <nav className={mobile ? 'bottom-nav' : 'top-nav'} aria-label={mobile ? '移动端导航' : '主导航'}>
    {navItems.map(item => <button type="button" key={item.page} className="nav-link"
      aria-current={page === item.page || (['visit', 'review', 'todos', 'contracts', 'journey', 'space'].includes(page) && item.page === 'archive') ? 'page' : undefined}
      onClick={() => onPage(item.page)}><Icon name={item.icon}/>{item.label}</button>)}
  </nav>;
}

function Home({ data, onStart, onVisit, onArchive, onOpen, onChanged }: {
  data: ViewState; onStart: (title?: string) => void; onVisit: (id: string, checkId?: string) => void; onArchive: () => void;
  onOpen: (target: HousePage) => void; onChanged: () => Promise<void>;
}) {
  const house = data.house;
  const ended = closedVisit(data);
  const pending = data.todos.filter(todo => !todo.done && !historicalTodo(todo, data.contracts[0]?.id));
  const recent = data.findings.reduce<Finding | undefined>((last, record) => !last || record.updatedAt > last.updatedAt ? record : last, undefined);
  const viewing = !house || phaseOf(house) === 'viewing';
  return <>
    {house ? <RentalJourney key={house.id} house={house} onArchive={onArchive} onVisit={() => onVisit(house.id)}
      onContracts={() => onOpen('contracts')} onSpace={() => onOpen('space')} onChanged={onChanged}/> :
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-copy">
        <h1 id="home-title">住进自己的生活<span className="title-stop">。</span></h1>
        <p className="hero-lede">把现场看到的、当面说好的，记进每一套房的档案。</p>
        <button className="primary-button" onClick={() => onStart()}>开始看房<Icon name="arrow"/></button>
        <button className="text-button" onClick={() => onOpen('contracts')}><Icon name="contract"/>核对合同</button>
      </div>
      <div className="hero-art" aria-hidden="true"><img src={threshold} alt=""/></div>
    </section>}
    <div className="home-grid">
      <section className="prep-section" aria-labelledby="prep-title">
        {!viewing ? <><div className="section-head"><h2 id="prep-title">房屋工具</h2></div>
          <button className="prep-row" onClick={() => onOpen('contracts')}><Icon name="contract"/>核对合同<Icon name="next"/></button>
          <button className="prep-row" onClick={() => onOpen('space')}><Icon name="home"/>空间布置<Icon name="next"/></button>
        </> : <>
        <div className="section-head"><h2 id="prep-title">{ended ? '这套房的复看待办' : '看房时，先看这四项'}</h2></div>
        {ended && house ? <div className="prep-list">
          {pending.slice(0, 3).map(todo => <div className="prep-row" key={todo.id}>
            <span className="row-icon"><Icon name="list"/></span>
            <span className="row-copy"><strong>{todo.label}</strong><small>{todo.context}</small></span>
          </div>)}
          {!pending.length && <p className="archive-empty">当前没有未完成的待办。</p>}
        </div> : <div className="prep-list">{checklist.map(([title, hint], index) => <button key={title} className="prep-row"
          onClick={() => house ? onVisit(house.id, data.checks.find(check => check.title === title)?.id) : onStart(title)}>
          <span className="row-icon"><Icon name={fieldIcons[index]}/></span>
          <span className="row-copy"><strong>{title}</strong><small>{hint}</small></span><Icon name="next" className="row-arrow"/>
        </button>)}</div>}</>}
      </section>
      <aside className="archive-panel">
        <span className="panel-icon"><Icon name="archive"/></span>
        <p className="eyebrow">本机档案</p>
        <h2>{house ? house.name : '你的房屋档案'}</h2>
        {house ? <>
          <p>{data.checks.filter(check => check.status === '已检查').length} / {data.checks.length} 项已检查 · {data.findings.length} 条记录</p>
          {ended && <p>{data.visits.length} 次到访 · {data.todos.length} 项复看待办</p>}
          {!ended && recent && <button className="recent-finding" onClick={() => onVisit(house.id, recent.checkId)}>
            <small>最近记录 · {recent.kind}</small><strong>{recent.body}</strong><Icon name="next"/></button>}
        </> : <p>每套房各有一份清单。建档后，可以在这里找回观察、承诺和现场照片。</p>}
        <div className="inline-actions">
          <button className="text-button" onClick={() => onOpen('journey')}>租房步骤</button>
          {house && viewing && <button className="text-button" onClick={() => onOpen('contracts')}>核对合同</button>}
          {viewing && <button className="text-button" onClick={() => onOpen('space')}>空间布置</button>}
        </div>
        <button className="text-button" onClick={onArchive}>查看房屋档案<Icon name="arrow"/></button>
      </aside>
    </div>
  </>;
}

function archiveStage(house: House) {
  if (house.stage === '已放弃') return '已放弃';
  const phase = phaseOf(house);
  if (phase === 'viewing') return house.stage === '待复看' ? '待复看' : '看房中';
  if (phase === 'signing') return '谈判签约';
  return phaseLabels[phase];
}

function Archive({ data, onVisit, onStart, onOpen, onDelete }: {
  data: ViewState; onVisit: (id: string) => void; onStart: () => void; onOpen: (page: HousePage, id: string) => void; onDelete: (house: House) => void;
}) {
  const stages = ['租房准备', '看房中', '待复看', '谈判签约', '刚刚入住', '正在居住', '即将退租', '已放弃'];
  return <>
    <div className="page-heading"><div><p className="eyebrow">本机档案</p><h1 id="archive-title" tabIndex={-1}>房屋档案</h1></div>
      <button className="primary-button" onClick={onStart}><Icon name="add"/>新建房屋</button></div>
    {data.houses.length > 0 ? stages.map(stage => {
      const houses = data.houses.filter(house => archiveStage(house) === stage);
      if (!houses.length) return null;
      const rows = <div className="archive-list">{houses.map(house => <div className="archive-entry" role="group" aria-label={house.name} key={house.id}><button className="archive-row" onClick={() => onVisit(house.id)}>
        <span className="row-icon"><Icon name="home"/></span><span className="row-copy"><strong>{house.name}</strong>
          <small>{dateLabel(house.createdAt)}建档{house.id === data.house?.id && ' · 当前房屋'}</small></span><Icon name="next" className="row-arrow"/>
      </button><div className="archive-actions">
        <button className="text-button" onClick={() => onOpen('journey', house.id)}>租房步骤</button>
        <button className="text-button" onClick={() => onOpen('contracts', house.id)}>核对合同</button>
        <button className="text-button" onClick={() => onOpen('space', house.id)}>空间布置</button>
        <button className="text-button delete-link" onClick={() => onDelete(house)}>删除此房</button></div></div>)}</div>;
      return stage === '已放弃'
        ? <details className="archive-group" key={stage}><summary>已放弃（{houses.length}）</summary>{rows}</details>
        : <section aria-label={stage + '的房屋'} className="archive-group" key={stage}>
          <div className="section-head"><h2>{stage}</h2><span className="muted">{houses.length} 套房</span></div>{rows}</section>;
    }) : <section className="archive-panel"><span className="panel-icon"><Icon name="archive"/></span>
      <h2>还没有房屋档案</h2><p>点「新建房屋」，给要看的房子起个简称，就能开始记录。</p></section>}
  </>;
}

function Profile({ data, onArchive }: { data: ViewState; onArchive: () => void }) {
  return <>
    <div className="page-heading"><div><p className="eyebrow">本机资料</p><h1>我的</h1></div></div>
    <section className="storage-panel"><span className="panel-icon"><Icon name="archive"/></span>
      <h2>记录保存在这个浏览器</h2>
      <p>已建立 {data.houses.length} 套房屋档案。下次使用同一设备和浏览器，打开「房屋档案」就能接着看。</p>
      <p>现场文字、照片、合同原文和核实记录保存在本机。清除网站数据、结束无痕浏览或更换设备后，可能无法找回。</p>
      <button className="text-button" onClick={onArchive}>查看房屋档案<Icon name="arrow"/></button>
    </section>
  </>;
}

function Visit({ data, check, onSwitch, onNewHouse, onSelect, onStatus, onRecord, onAdd, onReview, onTodos, onContracts, busy }: {
  data: ViewState; check?: Check; onSwitch: () => void; onNewHouse: () => void; onSelect: (id: string) => void;
  onStatus: (check: Check, status: CheckState) => void; onRecord: (check: Check, finding?: Finding) => void; onAdd: () => void;
  onReview: () => void; onTodos: () => void; onContracts: () => void; busy: boolean;
}) {
  const records = data.findings.filter(record => record.checkId === check?.id);
  return <>
    <div className="page-heading"><div><p className="eyebrow">看房清单 · {data.visits.length === 1 ? '首次到访' : '第 ' + data.visits.length + ' 次到访'}</p><h1>{data.house?.name}</h1>
      <p>{data.checks.filter(item => item.status === '已检查').length} / {data.checks.length} 项已检查 · {data.findings.length} 条现场记录</p></div>
      <div className="inline-actions"><button className="text-button" onClick={onSwitch}>切换房屋</button>
        <button className="secondary-button" onClick={onNewHouse}><Icon name="add"/>新建房屋</button></div>
    </div>
    <div className="visit-actions">
      {check && <div className="quick-record"><button className="primary-button" onClick={() => onRecord(check)} disabled={busy}
        aria-describedby="quick-record-topic"><Icon name="add"/>记一条</button>
        <span className="muted" id="quick-record-topic">{check.title}</span></div>}
      <button className="text-button" onClick={onReview} disabled={busy}>结束本次看房<Icon name="arrow"/></button>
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
        <div className="section-head findings-heading"><h3>现场记录</h3>
          <button className="text-button" onClick={() => onRecord(check)}><Icon name="add"/>添加记录</button></div>
        {hasRecordDraft(check, data.findings) && <button className="text-button" onClick={() => onRecord(check)}>查看未保存的草稿</button>}
        {records.length ? <ul className="finding-list">{records.map(record => <li className="finding-card" key={record.id}>
          <div className="finding-meta"><strong>{record.kind}{record.speaker && ' · ' + record.speaker}</strong>
            <time dateTime={new Date(record.updatedAt).toISOString()}>{dateLabel(record.updatedAt, true)}</time></div>
          <p className="finding-body">{record.body}</p>
          {record.photo && <LocalPhoto blob={record.photo} alt={check.title + '的现场照片'}/>}
          <div><button className="text-button" onClick={() => onRecord(check, record)}>编辑记录</button></div>
        </li>)}</ul> : <p className="empty-records">还没有记录。可以写下现场观察，也可以记下对方的承诺。</p>}
      </section>}
    </div>
  </>;
}

function NameForm({ house, context, initialName = '', onSubmit, onClose }: {
  house: boolean; context?: string; initialName?: string; onSubmit: (name: string) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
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
    try { await onSubmit(name.trim()); }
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
      {house && <p className="muted">档案保存在当前浏览器。清除网站数据会移除本机记录。</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions"><button className="primary-button" type="submit" disabled={busy}>
        {busy ? '正在保存…' : failed ? '重试保存' : house ? '建立档案' : '保存检查项'}<Icon name="arrow"/></button></div>
    </form>
  </Dialog>;
}

export default function App() {
  const initial = useRef(readTab<Position>(positionKey));
  const position = useRef<Position | undefined>(initial.current);
  const [page, setPage] = useState<Page>(initial.current?.page || 'home');
  const [data, setData] = useState<ViewState>();
  const [modal, setModal] = useState<Modal>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const working = useRef(false);
  const seq = useRef(0);
  const initialized = useRef(false);
  const deletedIds = useRef(new Set<string>());

  function locate(next: Position) {
    position.current = next;
    setPage(next.page);
    rememberTab(positionKey, next);
  }
  function display(view: ViewState, nextPage: Page, preferred?: string) {
    if (view.house && deletedIds.current.has(view.house.id)) nextPage = 'archive';
    view = withoutDeletedHouses(view, deletedIds.current);
    const chosen = view.checks.find(check => check.id === preferred)?.id || view.checkId;
    let validPage = nextPage;
    if (['visit', 'review', 'todos', 'contracts', 'journey', 'space'].includes(nextPage) && !view.house) validPage = 'archive';
    else if ((nextPage === 'visit' || nextPage === 'review') && closedVisit(view)) validPage = 'todos';
    setData({ ...view, checkId: chosen });
    const previous = position.current;
    const samePage = previous?.page === validPage && previous.houseId === view.house?.id;
    locate({ ...(samePage ? previous : {}), page: validPage, houseId: view.house?.id, visitId: view.house?.visitId, checkId: chosen });
  }
  function removeDeleted(ids: string[]) {
    if (!ids.length) return;
    const removed = deletedIds.current;
    ids.forEach(id => removed.add(id));
    setData(view => view && withoutDeletedHouses(view, removed));
    setModal(current => current && removed.has(modalHouseId(current)) ? undefined : current);
    if (position.current?.houseId && removed.has(position.current.houseId)) {
      locate({ page: 'archive' });
      setNotice('这套房的档案已删除。');
      setProblem(undefined);
    }
  }
  async function refresh(restoreEditor = false, reconcile = false) {
    if (working.current && !reconcile) return;
    const version = ++seq.current;
    try {
      if (reconcile) {
        const ids = await listDeletedHouseIds();
        if (seq.current !== version) return;
        try { reconcileHouseCleanup(ids); setCleanupFailed(false); }
        catch { setCleanupFailed(true); }
        removeDeleted(ids);
        if (working.current) return;
      }
      const saved = position.current;
      const draft = !initialized.current ? readTab<NameModal>(pendingKey) : undefined;
      const pending = draft && !deletedIds.current.has(modalHouseId(draft)) ? draft : undefined;
      const target = pending?.type === 'house' ? pending.id : pending?.house.id;
      let view = await loadView(target ?? saved?.houseId);
      if (seq.current !== version) return;
      if (pending) {
        const committed = pending.type === 'house' ? view.house?.id === pending.id
          : view.checks.some(check => check.id === pending.id);
        if (committed && view.house) {
          const first = pending.type === 'house'
            ? view.checks.find(check => check.title === pending.firstTitle)?.id : pending.id;
          await selectHouse(view.house.id, first);
          if (seq.current !== version) return;
          display(view, pending.type === 'house' && pending.nextPage ? pending.nextPage : 'visit', first);
          rememberTab(pendingKey);
          initialized.current = true;
          setProblem(undefined);
          return;
        }
        view = await loadView(saved?.houseId);
        if (seq.current !== version) return;
        setModal(pending);
      }
      let nextPage = saved?.page || (isDemo ? 'archive' : view.house ? 'visit' : 'home');
      if (nextPage === 'review' && saved?.visitId && saved.visitId !== view.house?.visitId) nextPage = 'todos';
      display(view, nextPage, saved?.checkId);
      if (!pending && restoreEditor && nextPage === 'visit' && view.house && !closedVisit(view)) {
        const marker = readTab<OpenEditor>(editorKey);
        const check = view.checks.find(item => item.id === marker?.checkId);
        const finding = view.findings.find(item => item.id === marker?.findingId);
        if (marker?.houseId === view.house.id && check && (!marker.findingId || finding)) {
          setModal({ type: 'record', check, finding, houseName: view.house.name });
        }
      }
      initialized.current = true;
      setProblem(undefined);
    } catch {
      if (seq.current === version) setProblem({ message: '无法读取本机档案。请允许浏览器使用本机存储，再重试。', retry: () => void refresh(restoreEditor, reconcile) });
    }
  }
  function handleDeleted(id: string, cleanupError?: unknown) {
    const currentRemoved = position.current?.houseId === id;
    removeDeleted([id]);
    if (cleanupError) setCleanupFailed(true);
    if (currentRemoved || !initialized.current) void refresh();
  }
  function deleted(id: string) {
    let cleanupError: unknown;
    try { finishHouseCleanup(id); } catch (cause) { cleanupError = cause; }
    handleDeleted(id, cleanupError);
    setNotice(cleanupError ? '' : '已永久删除这套房的本机档案。');
    requestAnimationFrame(() => document.getElementById('archive-title')?.focus());
  }
  useEffect(() => {
    const unsubscribe = subscribeHouseCleanup(handleDeleted);
    void refresh(true, true);
    const onVisible = () => { if (initialized.current && !document.hidden) void refresh(false, true); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      ++seq.current;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 7500);
    return () => clearTimeout(timer);
  }, [notice]);

  function navigate(next: Page, target?: Pick<Position, 'versionId' | 'itemId' | 'todoId'>) {
    if (working.current || !data) return;
    ++seq.current;
    setProblem(undefined);
    setNotice('');
    locate({ ...position.current, page: next, versionId: undefined, itemId: undefined, todoId: undefined, ...target });
    window.scrollTo(0, 0);
  }
  function openCreate(firstTitle?: string, nextPage?: HousePage) {
    setModal({ type: 'house', id: newId(), visitId: newId(), firstTitle, nextPage });
  }
  function closeModal() {
    setModal(undefined);
    rememberTab(editorKey);
    rememberTab(pendingKey);
  }
  function edit(check: Check, finding?: Finding) {
    if (!data?.house) return;
    rememberTab(editorKey, { houseId: check.houseId, checkId: check.id, findingId: finding?.id });
    setModal({ type: 'record', check, finding, houseName: data.house.name });
  }
  async function perform(work: () => Promise<void>) {
    if (working.current) return;
    ++seq.current;
    working.current = true;
    setBusy(true);
    setProblem(undefined);
    try { await work(); }
    catch (error) {
      if (error instanceof Error && error.name === 'ConflictError') {
        const saved = position.current;
        try {
          const view = await loadView(saved?.houseId);
          display(view, saved?.page || 'visit', saved?.checkId);
        } catch { /* The next refresh can retry reading the stored state. */ }
        setProblem({ message: '另一页面已更新记录。请查看当前状态，再选择要保存的状态。' });
      } else {
        setProblem({ message: '本机操作失败，请重试。', retry: () => void perform(work) });
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  function visit(id: string, checkId?: string, focusDetail = false) {
    void perform(async () => {
      await selectHouse(id, checkId);
      const view = await loadView(id);
      display(view, 'visit', checkId);
      setNotice('');
      if (focusDetail && window.matchMedia('(max-width: 760px)').matches) {
        requestAnimationFrame(() => document.getElementById('check-detail')?.focus());
      } else if (!focusDetail) window.scrollTo(0, 0);
    });
  }
  function changeStatus(check: Check, status: CheckState) {
    if (check.status === status) return;
    void perform(async () => {
      await setStatus(check, status);
      display(await loadView(check.houseId), 'visit', check.id);
      setNotice('检查状态已保存。');
    });
  }
  async function saveName(name: string) {
    if (!modal || (modal.type !== 'check' && modal.type !== 'house')) return;
    ++seq.current;
    working.current = true;
    rememberTab(pendingKey, { ...modal, name });
    try {
      let view: ViewState;
      if (modal.type === 'house') {
        await createHouse(modal.id, modal.visitId, name);
        view = await loadView(modal.id);
        const first = view.checks.find(check => check.title === modal.firstTitle);
        if (first && first.id !== view.checkId) {
          await selectHouse(modal.id, first.id);
          view.checkId = first.id;
        }
        setNotice('已建立档案，可从「房屋档案」找回。');
      } else {
        await addCheck(modal.house.id, modal.house.visitId, modal.id, name);
        view = await loadView(modal.house.id);
        setNotice('检查项已保存。');
      }
      display(view, modal.type === 'house' && modal.nextPage ? modal.nextPage : 'visit');
      closeModal();
      setProblem(undefined);
      window.scrollTo(0, 0);
    } finally {
      working.current = false;
    }
  }
  function savedRecord() {
    closeModal();
    setNotice('记录已保存到本机。');
    void refresh();
  }

  function openHousePage(target: HousePage, id?: string) {
    if (!id) { openCreate(undefined, target); return; }
    if (id === data?.house?.id) { navigate(target); return; }
    void perform(async () => {
      await selectHouse(id);
      display(await loadView(id), target);
      window.scrollTo(0, 0);
    });
  }
  async function reloadJourney(houseId: string, from: 'home' | 'journey') {
    if (working.current || position.current?.houseId !== houseId || position.current.page !== from) return;
    const token = ++seq.current;
    const view = await loadView(houseId);
    if (seq.current === token && !working.current && position.current?.houseId === houseId && position.current.page === from) {
      display(view, from);
    }
  }
  function viewingContract(houseId: string) {
    return position.current?.houseId === houseId && position.current.page === 'contracts';
  }
  async function reloadContracts(houseId: string) {
    const view = await loadView(houseId);
    if (!working.current && viewingContract(houseId)) {
      ++seq.current;
      display(view, 'contracts');
    }
  }

  async function reloadFollowUp(house: House, from: 'review' | 'todos', conflict?: 'source' | 'closed') {
    const stillHere = () => !working.current && position.current?.page === from &&
      position.current.houseId === house.id && (from === 'todos' || position.current.visitId === house.visitId);
    if (!stillHere()) return;
    const view = await loadView(house.id);
    if (!stillHere()) return;
    ++seq.current;
    if (conflict === 'source' && view.house?.visitId === house.visitId && !closedVisit(view)) {
      display(view, 'review');
      return;
    }
    const abandoned = view.house?.stage === '已放弃';
    display(view, from === 'review' && abandoned && !conflict ? 'archive' : 'todos');
    if (from === 'review') {
      const savedNotice = abandoned ? '已移至「已放弃」，现场记录和待办均已保留。' : '离场决定已保存。';
      setNotice(conflict ? '另一页面已保存离场决定，已打开最新记录。' : savedNotice);
      window.scrollTo(0, 0);
    }
  }
  function reopen(house: House, action: 'restore' | 'revisit') {
    const nextVisitId = newId();
    void perform(async () => {
      if (action === 'restore') await restoreHouse(house.id, house.visitId);
      else await startRevisit(house.id, house.visitId, nextVisitId);
      display(await loadView(house.id), action === 'restore' ? 'todos' : 'visit');
      setNotice(action === 'restore' ? '已恢复到「待复看」。' : '已开始新的到访。');
      window.scrollTo(0, 0);
    });
  }

  const chosen = data?.checks.find(check => check.id === data.checkId);
  return <>
    <header className="mast"><div className="mast-inner">
      <button className="identity" onClick={() => navigate('home')} aria-label="居间首页">
        <img src={brandMark} alt=""/><span className="brand-name">居间</span></button>
      <Navigation page={page} onPage={navigate}/>
    </div></header>
    <main className={page === 'space' ? 'container space-container' : 'container'} id="content">
      {cleanupFailed && <div className="error-message action-error" role="alert">房屋档案已删除，仍需清理浏览器中的草稿和上次位置。
        <button className="text-button" onClick={() => void refresh(false, true)}>重试清理</button></div>}
      {problem && <div className="error-message action-error" role="alert">{problem.message}
        {problem.retry && <button className="text-button" onClick={problem.retry}>重试</button>}</div>}
      {!data && !problem && <p role="status">正在打开本机档案…</p>}
      {data && page === 'home' && <Home data={data} onStart={openCreate} onVisit={visit} onArchive={() => navigate('archive')}
        onOpen={target => openHousePage(target, data.house?.id)} onChanged={() => reloadJourney(data.house!.id, 'home')}/>}
      {data && page === 'archive' && <Archive data={data} onStart={() => openCreate()} onVisit={visit} onOpen={openHousePage}
        onDelete={house => setModal({ type: 'delete', house })}/>}
      {data?.house && page === 'journey' && <RentalJourney key={data.house.id} house={data.house} onArchive={() => navigate('archive')}
        onVisit={() => visit(data.house!.id)} onContracts={() => navigate('contracts')} onSpace={() => navigate('space')}
        onChanged={() => reloadJourney(data.house!.id, 'journey')}/>}
      {data?.house && page === 'space' && <Suspense fallback={<p role="status">正在打开空间布置…</p>}>
        <SpaceWorkspace key={data.house.id} house={data.house} onArchive={() => navigate('archive')}/>
      </Suspense>}
      {data && page === 'profile' && <Profile data={data} onArchive={() => navigate('archive')}/>}
      {data && page === 'visit' && data.house && <Visit data={data} check={chosen} busy={busy}
        onReview={() => navigate('review')} onTodos={() => navigate('todos')} onContracts={() => navigate('contracts')}
        onSwitch={() => navigate('archive')} onNewHouse={() => openCreate()} onSelect={id => visit(data.house!.id, id, true)} onStatus={changeStatus}
        onRecord={edit} onAdd={() => setModal({ type: 'check', house: data.house!, id: newId() })}/>}
      {data?.house && page === 'review' && <DepartureReview key={data.house.visitId} data={data}
        onConflict={sourceChanged => reloadFollowUp(data.house!, 'review', sourceChanged ? 'source' : 'closed')}
        onBack={() => navigate('visit')} onFinished={() => reloadFollowUp(data.house!, 'review')}/>}
      {data?.house && page === 'todos' && <FollowUpList key={data.house.id} data={data}
        initialTodoId={position.current?.todoId} onContracts={(versionId, itemId) => navigate('contracts', { versionId, itemId })}
        onVisit={() => navigate('visit')} onStartRevisit={() => reopen(data.house!, 'revisit')}
        onRestore={() => reopen(data.house!, 'restore')} onArchive={() => navigate('archive')}
        onChanged={() => reloadFollowUp(data.house!, 'todos')}/>}
      {data?.house && page === 'contracts' && <Contracts key={data.house.id} data={data}
        initialVersionId={position.current?.versionId} initialItemId={position.current?.itemId}
        onVersionChange={versionId => {
          if (viewingContract(data.house!.id) && position.current && position.current.versionId !== versionId)
            locate({ ...position.current, versionId, itemId: undefined });
        }}
        onChanged={() => reloadContracts(data.house!.id)} onArchive={() => navigate('archive')}
        onTodo={todoId => { if (viewingContract(data.house!.id)) navigate('todos', { todoId }); }}/>}
      <p role="status" className={notice ? 'toast visible' : 'toast'}>{notice}</p>
    </main>
    <Navigation mobile page={page} onPage={navigate}/>
    {modal?.type === 'record' && <RecordEditor check={modal.check} houseName={modal.houseName} finding={modal.finding} knownFindings={data?.findings}
      visitClosed={!!data?.visits.some(entry => entry.visit.id === modal.check.visitId && entry.visit.endedAt !== undefined)}
      onRefresh={() => void refresh()}
      onClose={closeModal} onSaved={savedRecord}/>}
    {modal?.type === 'delete' && <DeleteHouseDialog key={modal.house.id} house={modal.house} onClose={closeModal} onDeleted={deleted}/>}
    {(modal?.type === 'house' || modal?.type === 'check') && <NameForm key={modal.id} house={modal.type === 'house'} initialName={modal.name}
      context={modal.type === 'check' ? modal.house.name : undefined} onSubmit={saveName} onClose={closeModal}/>}
  </>;
}
