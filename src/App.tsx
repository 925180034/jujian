import { ArchiveTransfer } from './ArchiveTransfer';
import { HouseRiskTools, isRiskPage, type RiskPage } from './HouseRiskTools';
import { useEffect, useRef, useState } from 'react';
import brandMark from '../design-systems/jujian/assets/brand/logo.svg';
import { Icon, newId, RecordEditor } from './Editor';
import { DepartureReview, FollowUpList } from './FollowUp';
import { Contracts } from './Contracts';
import { isDemo } from './storage-context';
import { RentalJourney } from './RentalJourney';
import { Archive } from './Archive';
import { DaylightStudy } from './DaylightStudy';
import { HomeSketch } from './HomeSketch';
import { SelectionPage } from './Selection';
import { CandidateImport } from './CandidateImport';
import { LivingExperiencePage } from './LivingExperience';
import { CostsForm } from './DecisionTools';
import { CalendarReminder } from './CalendarReminder';
import type { GuideProfile } from './playbook';
import { LandlordChecklist } from './LandlordChecklist';
import './decision.css';
import { stageOf } from './rental-journey';
import { DeleteHouseDialog } from './DeleteHouseDialog';
import { editorKey, finishHouseCleanup, pendingKey, positionKey, reconcileHouseCleanup, subscribeHouseCleanup } from './house-cleanup';
import { type Check, type CheckState, type Finding, type House, type ViewState } from './model';
import { addCheck, createHouse, listDeletedHouseIds, loadView, restoreHouse, selectHouse, setCheckDefect, setStatus, startRevisit } from './store';

import { Home, NameForm, Profile, Visit, closedVisit, type HousePage } from './ViewingScreens';
import { OfflineSpaceWorkspace as SpaceWorkspace } from './OfflineSpaceWorkspace';
type Page = 'home' | 'selection' | 'archive' | 'profile' | 'visit' | 'review' | 'todos' | HousePage;
type Position = { page: Page; houseId?: string; visitId?: string; checkId?: string; versionId?: string; itemId?: string; todoId?: string };
type Modal =
  | { type: 'house'; id: string; visitId: string; firstTitle?: string; name?: string; profile?: GuideProfile; nextPage?: HousePage }
  | { type: 'check'; house: House; id: string; name?: string }
  | { type: 'delete' | 'report' | 'costs'; house: House }
  | { type: 'record'; check: Check; houseName: string; finding?: Finding };
type Problem = { message: string; retry?: () => void };
type OpenEditor = { houseId: string; checkId: string; findingId?: string };

type NameModal = Extract<Modal, { type: 'house' | 'check' }>;
const navItems = [
  { page: 'home', icon: 'home', label: '首页' },
  { page: 'selection', icon: 'compare', label: '选房' },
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
      aria-current={(page === 'experience' && item.page === 'selection') || page === item.page || ((isRiskPage(page) || ['visit', 'review', 'todos', 'contracts', 'journey', 'space'].includes(page)) && item.page === 'archive') ? 'page' : undefined}
      onClick={() => onPage(item.page)}><Icon name={item.icon}/>{item.label}</button>)}
  </nav>;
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
  const [compareOnEntry,setCompareOnEntry] = useState(false);
  const [importing, setImporting] = useState(false);
  const experienceOrigin = useRef<Page>('selection');
  const [experienceTab,setExperienceTab] = useState<'observations'|'day'|'revisit'>('observations');
  const working = useRef(false);
  const seq = useRef(0);
  const initialized = useRef(false);
  const deletedIds = useRef(new Set<string>());

  function locate(next: Position) {
    position.current = next;
    setPage(next.page);
    if (next.page !== 'archive') setCompareOnEntry(false);
    rememberTab(positionKey, next);
  }
  function display(view: ViewState, nextPage: Page, preferred?: string) {
    if (view.house && deletedIds.current.has(view.house.id)) nextPage = 'archive';
    view = withoutDeletedHouses(view, deletedIds.current);
    const chosen = view.checks.find(check => check.id === preferred)?.id || view.checkId;
    let validPage = nextPage;
    if ((isRiskPage(nextPage) || ['visit', 'review', 'todos', 'contracts', 'journey', 'space', 'experience'].includes(nextPage)) && !view.house) validPage = 'archive';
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
  async function saveName(name: string, profile?: GuideProfile) {
    if (!modal || (modal.type !== 'check' && modal.type !== 'house')) return;
    ++seq.current;
    working.current = true;
    rememberTab(pendingKey, { ...modal, name, profile });
    try {
      let view: ViewState;
      if (modal.type === 'house') {
        await createHouse(modal.id, modal.visitId, name, profile);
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

  function openHousePage(target: HousePage, id?: string, tab: 'observations'|'day'|'revisit' = 'observations') {
    if (target === 'experience') {experienceOrigin.current = page;setExperienceTab(tab);}
    if (!id) { openCreate(undefined, target); return; }
    if (id === data?.house?.id) { navigate(target); return; }
    void perform(async () => {
      await selectHouse(id);
      display(await loadView(id), target);
      window.scrollTo(0, 0);
    });
  }
  async function reloadJourney(houseId: string, from: 'home' | 'journey' | 'experience' | RiskPage) {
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
      else await startRevisit(house.id, house.visitId, nextVisitId, stageOf(house));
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
        onImport={() => setImporting(true)} onSelection={() => navigate('selection')} onCompare={()=>{setCompareOnEntry(true);navigate('archive');}} onTodos={() => navigate('todos')} onReport={() => data.house && setModal({type:'report',house:data.house})} onOpen={target => openHousePage(target, data.house?.id,target==='experience'?'day':'observations')} onChanged={() => reloadJourney(data.house!.id, 'home')}/>}
      {data && page === 'selection' && <SelectionPage houses={data.houses} onStart={() => openCreate()}
        onImport={() => setImporting(true)} onRisk={house => openHousePage('risks',house.id)} onCosts={house => setModal({type:'costs',house})}
        onExperience={(house,tab) => openHousePage('experience',house.id,tab)} onDetailedCompare={() => {setCompareOnEntry(true);navigate('archive');}}/>}
      {data?.house && page === 'experience' && <LivingExperiencePage initialTab={experienceTab} key={data.house.id} house={data.house}
        onChanged={() => reloadJourney(data.house!.id, 'experience')} onBack={() => navigate(experienceOrigin.current)}/>}
      {data?.house && page === 'experience' && <DaylightStudy key={'sun/'+data.house.id} house={data.house}
        onChanged={() => reloadJourney(data.house!.id,'experience')}/>}
      {data && page === 'archive' && <Archive onImport={() => setImporting(true)} data={data} initialCompare={compareOnEntry} onStart={() => openCreate()} onVisit={visit} onOpen={openHousePage}
        onRefresh={() => refresh()} onRestored={async (id, status) => { await selectHouse(id); display(await loadView(id), 'archive'); setNotice(status === 'restored' ? '已恢复房屋档案。' : '这份档案已在本机，保留原记录。'); }}
        onReport={house => setModal({ type: 'report', house })} onDelete={house => setModal({ type: 'delete', house })}/>}
      {data?.house && page === 'journey' && <RentalJourney key={'journey/' + data.house.id} house={data.house} data={data} onTodos={() => navigate('todos')} onArchive={() => navigate('archive')}
        onVisit={() => visit(data.house!.id)} onContracts={() => navigate('contracts')} onSpace={() => navigate('space')} onTool={navigate} onReport={() => setModal({type:'report',house:data.house!})}
        onChanged={() => reloadJourney(data.house!.id, 'journey')}/>}
      {data?.house && page === 'journey' && <CalendarReminder key={data.house.id} house={data.house}/>}
      {data?.house && isRiskPage(page) && <HouseRiskTools key={page + '/' + data.house.id} page={page} house={data.house} data={data}
        onReturn={() => navigate('archive')} onReport={() => setModal({type:'report',house:data.house!})} onOpen={navigate} onRefresh={() => reloadJourney(data.house!.id, page)}/>}
      {data?.house && page === 'space' && <>
        <HomeSketch key={'sketch/'+data.house.id} house={data.house} onChanged={() => refresh()}/>
        <SpaceWorkspace key={data.house.id} house={data.house} onArchive={() => navigate('archive')}/>
      </>}
      {data && page === 'profile' && <Profile data={data} onArchive={() => navigate('archive')}/>}
      {data && page === 'visit' && data.house && <Visit data={data} check={chosen} busy={busy} onCaptured={()=>{setNotice('现场速记已保存。');void refresh();}}
        onExperience={() => openHousePage('experience', data.house?.id)} onRisks={() => navigate('risks')} onReview={() => navigate('review')} onTodos={() => navigate('todos')} onContracts={() => navigate('contracts')}
        onSwitch={() => navigate('archive')} onNewHouse={() => openCreate()} onSelect={id => visit(data.house!.id, id, true)} onStatus={changeStatus}
        onDefect={(check, text) => void perform(async () => { await setCheckDefect(check, text); display(await loadView(check.houseId), 'visit', check.id); setNotice(text ? '硬伤已记入房源对比。' : '已记录这项硬伤得到解决。'); })}
        onRecord={edit} onAdd={() => setModal({ type: 'check', house: data.house!, id: newId() })}/>}
      {data?.house && page === 'review' && <DepartureReview key={data.house.visitId} data={data}
        onConflict={sourceChanged => reloadFollowUp(data.house!, 'review', sourceChanged ? 'source' : 'closed')}
        onBack={() => navigate('visit')} onFinished={() => reloadFollowUp(data.house!, 'review')}/>}
      {data?.house && page === 'todos' && <FollowUpList key={'todos/' + data.house.id} data={data}
        initialTodoId={position.current?.todoId} onContracts={(versionId, itemId) => navigate('contracts', { versionId, itemId })}
        onVisit={() => navigate('visit')} onStartRevisit={() => reopen(data.house!, 'revisit')}
        onRestore={() => reopen(data.house!, 'restore')} onArchive={() => navigate('archive')}
        onChanged={() => reloadFollowUp(data.house!, 'todos')}/>}
      {data?.house && page === 'todos' && <LandlordChecklist key={'landlord/' + data.house.id} data={data}/>}
      {data?.house && page === 'contracts' && <Contracts key={'contracts/' + data.house.id} data={data}
        initialVersionId={position.current?.versionId} initialItemId={position.current?.itemId}
        onVersionChange={versionId => {
          if (viewingContract(data.house!.id) && position.current && position.current.versionId !== versionId)
            locate({ ...position.current, versionId, itemId: undefined });
        }}
        onRiskFollow={() => navigate('contractRisks')} onChanged={() => reloadContracts(data.house!.id)} onArchive={() => navigate('archive')}
        onTodo={todoId => { if (viewingContract(data.house!.id)) navigate('todos', { todoId }); }}/>}
      {data?.house && page === 'todos' && <button className="text-button" onClick={() => navigate('riskFollow')}>查看跨阶段跟进事项</button>}
      <p role="status" className={notice ? 'toast visible' : 'toast'}>{notice}</p>
    </main>
    <Navigation mobile page={page} onPage={navigate}/>
    {importing && data && <CandidateImport houses={data.houses} onChanged={() => refresh()} onClose={() => setImporting(false)}/>}
    {modal?.type === 'costs' && data?.houses.some(h => h.id === modal.house.id) &&
      <CostsForm house={data.houses.find(h => h.id === modal.house.id)!} onSaved={() => refresh()} onClose={closeModal}/>}
    {modal?.type === 'record' && <RecordEditor check={modal.check} houseName={modal.houseName} finding={modal.finding} knownFindings={data?.findings}
      visitClosed={!!data?.visits.some(entry => entry.visit.id === modal.check.visitId && entry.visit.endedAt !== undefined)}
      onRefresh={() => void refresh()}
      onClose={closeModal} onSaved={savedRecord}/>}
    {modal?.type === 'report' && <ArchiveTransfer house={data?.houses.find(h => h.id === modal.house.id)} initialAction="report" leavingMaterials onClose={closeModal}
      onRestored={async id => { closeModal(); await selectHouse(id); display(await loadView(id), 'archive'); }}/>}
    {modal?.type === 'delete' && <DeleteHouseDialog key={modal.house.id} house={modal.house} onClose={closeModal} onDeleted={deleted}/>}
    {(modal?.type === 'house' || modal?.type === 'check') && <NameForm key={modal.id} house={modal.type === 'house'} initialName={modal.name} initialProfile={modal.type==='house' ? modal.profile : undefined}
      context={modal.type === 'check' ? modal.house.name : undefined} onSubmit={saveName} onClose={closeModal}/>}
  </>;
}
