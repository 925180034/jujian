import { storagePrefix } from './storage-context.ts';
import { isHouseDeleted } from './house-cleanup';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog, Icon, SavedPhoto, newId } from './Editor';
import { addFollowUp, appendReply, finishVisit, setRevisitAppointment, setTodoDone } from './store';
import { appointmentLabel, isOccupancyPhase, phaseOf, stageOf } from './rental-journey';
import { useContractWrite } from './ContractForms';
import { historicalTodo } from './contract-model';
import type {PhotoOriginal} from './core/photo-original';
import type { Decision, FollowUp, House, SelectedSource, SourceRef, ViewState, VisitSummary } from './model';
import './follow-up.css';

const dateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const decisions: Decision[] = ['安排复看', '继续谈', '放弃此房'];
const visitName = (index: number) => index === 0 ? '首次到访' : `第 ${index + 1} 次到访`;
const sourceKey = (source: FollowUp['source']) => source.kind + '/' + source.id;

interface SourceLine {
  source: SourceRef;
  revision: number;
  text: string;
  detail: string;
  hint?: string;
  photo?: Blob;
  photoOriginal?: PhotoOriginal;
}

function sourceGroups({ checks, findings }: Pick<VisitSummary, 'checks' | 'findings'>) {
  const names = new Map(checks.map(check => [check.id, check.title]));
  const notes = (kind: '现场观察' | '对方承诺'): SourceLine[] => findings.filter(note => note.kind === kind).map(note => ({
    source: { kind: 'finding', id: note.id }, revision: note.revision, text: note.body, photo: note.photo, photoOriginal: note.photoOriginal,
    detail: [names.get(note.checkId), note.speaker, dateFormat.format(note.createdAt)].filter(Boolean).join(' · '),
  }));
  const items = (checked: boolean): SourceLine[] => checks.filter(check => (check.status === '已检查') === checked).map(check => ({
    source: { kind: 'check', id: check.id }, revision: check.revision, text: check.title, detail: check.status, hint: check.hint,
  }));
  return [
    { title: '现场观察', rows: notes('现场观察') },
    { title: '对方承诺', rows: notes('对方承诺') },
    { title: '未查与待复看', rows: items(false) },
    { title: '已检查', rows: items(true) },
  ];
}

// Once the write commits, a retry only reloads the view.
function useLocalSave(onConflict?: (sourceChanged: boolean) => Promise<void>) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [written, setWritten] = useState(false);
  const [error, setError] = useState('');
  async function save(write: () => Promise<unknown>, refresh: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    let committed = written;
    try {
      if (!committed) {
        await write();
        committed = true;
        setWritten(true);
      }
      await refresh();
      setWritten(false);
    } catch (cause) {
      if (committed) {
        setError('已保存到本机，暂时无法读取最新记录。请重试。');
      } else if (cause instanceof Error && ['ConflictError', 'SourceChangedError', 'ReadOnlyError'].includes(cause.name)) {
        const sourceChanged = cause.name === 'SourceChangedError';
        if (onConflict) {
          try { await onConflict(sourceChanged); }
          catch { setError('另一页面已更新记录，暂时无法读取最新内容。请重试。'); return; }
        }
        setError(sourceChanged ? '勾选的现场内容已有更新，请查看原文并重新勾选。' : '另一页面已更新记录，请查看最新状态再操作。');
      } else {
        setError('本机保存失败，已保留当前内容。请重试。');
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, written, error, save };
}

function SourcePhoto({ row }: { row: SourceLine }) {
  const [open, setOpen] = useState(false);
  if (!row.photo) return null;
  return <details className="source-photo" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>现场照片</summary>
    {open && <SavedPhoto blob={row.photo} original={row.photoOriginal} alt={'与「' + row.text + '」一起保存的现场照片'}/>}
  </details>;
}

type DepartureProps = {
  data: ViewState; onBack: () => void; onFinished: () => Promise<void>;
  onConflict: (sourceChanged: boolean) => Promise<void>;
};

export function DepartureReview(props: DepartureProps) {
  const house = props.data.house;
  return house ? <DepartureForm key={house.id + '/' + house.visitId} {...props} house={house}/> : null;
}

function DepartureForm({ data, house, onBack, onFinished, onConflict }: DepartureProps & { house: House }) {
  const [selected, setSelected] = useState<SelectedSource[]>([]);
  const [reviewAgain, setReviewAgain] = useState(false);
  const [decision, setDecision] = useState<Decision>();
  const [revisitAt, setRevisitAt] = useState('');
  const [expectedStage] = useState(() => stageOf(house));
  const { busy, written, error, save } = useLocalSave(onConflict);
  const locked = busy || written;
  const groups = sourceGroups(data);
  const existing = new Set(data.todos.filter(todo => todo.visitId === house.visitId).map(todo => sourceKey(todo.source)));
  const revisions = new Map(groups.flatMap(group => group.rows.map(row => [sourceKey(row.source), row.revision] as const)));
  const unchanged = selected.filter(source => revisions.get(sourceKey(source)) === source.revision);
  const hasChanges = unchanged.length < selected.length;
  const additions = unchanged.filter(source => !existing.has(sourceKey(source)));
  const index = data.visits.findIndex(({ visit }) => visit.id === house.visitId);

  function toggle(row: SourceLine, checked: boolean) {
    setReviewAgain(false);
    setSelected(current => {
      const rest = current.filter(source => sourceKey(source) !== sourceKey(row.source));
      return checked ? [...rest, { ...row.source, revision: row.revision }] : rest;
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (hasChanges) {
      setSelected(unchanged);
      setReviewAgain(true);
      return;
    }
    if (decision) void save(() => finishVisit(house.id, house.visitId, decision, additions,
      decision === '安排复看' && revisitAt ? revisitAt : undefined, expectedStage), onFinished);
  }
  function choices(rows: SourceLine[]) {
    return <ul className="review-options">{rows.map(row => {
      const key = sourceKey(row.source);
      const added = existing.has(key);
      return <li key={key}>
        <label className="review-option">
          <input type="checkbox" checked={added || unchanged.some(source => sourceKey(source) === key)}
            disabled={locked || added} onChange={event => toggle(row, event.target.checked)}/>
          <span><strong>{row.text}</strong><small>{row.detail}{added && ' · 已加入待办'}</small></span>
        </label>
        <SourcePhoto row={row}/>
      </li>;
    })}</ul>;
  }

  return <form onSubmit={submit} className="departure-page">
    <header className="page-heading"><div><p className="eyebrow">{house.name} · {visitName(index)}</p>
      <h1>离场回顾</h1><p>勾选下次想问的事，带入这套房的复看待办。</p></div>
      <button type="button" className="text-button" disabled={busy} onClick={onBack}><Icon name="back"/>返回现场</button>
    </header>
    <div className="review-layout">
      <div className="review-groups">
        {groups.slice(0, 3).filter(group => group.rows.length).map(group => <section className="review-group" key={group.title} aria-label={group.title}>
          <h2>{group.title}<span className="section-count">{group.rows.length}</span></h2>
          {choices(group.rows)}
        </section>)}
        {groups[3].rows.length > 0 && <details className="checked-sources">
          <summary>已检查的项目（{groups[3].rows.length}）</summary>{choices(groups[3].rows)}
        </details>}
      </div>
      <section className="decision-panel">
        <fieldset disabled={locked}><legend>这次看房后怎么打算？</legend>
          {decisions.map(item => <label className="decision-choice" key={item}>
            <input type="radio" name="departure-decision" required checked={decision === item} onChange={() => setDecision(item)}/>{item}
          </label>)}
        </fieldset>
        {decision === '安排复看' && <label className="field">复看时间（选填）
          <input type="datetime-local" value={revisitAt} disabled={locked} onChange={event => setRevisitAt(event.target.value)}/>
        </label>}
        {decision === '放弃此房' && <p className="muted">记录将保留在房屋档案的「已放弃」分组，可随时恢复。</p>}
        <div className="decision-save">
          <p className="muted">本次选入待办 {additions.length} 项</p>
          {(hasChanges || reviewAgain) && <p role="alert" className="error-message">勾选的现场内容已有更新，请查看原文并重新勾选。</p>}
          {error && <p role="alert" className="error-message">{error}</p>}
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? '正在保存…' : error ? '重试' : '保存离场决定'}<Icon name="check"/>
          </button>
        </div>
      </section>
    </div>
  </form>;
}

type FollowUpProps = {
  data: ViewState; onVisit: () => void; onStartRevisit: () => void; onRestore: () => void;
  onArchive: () => void; onChanged: () => Promise<void>;
  initialTodoId?: string; onContracts: (versionId?: string, itemId?: string) => void;
};

function focusTodo(id: string) {
  document.getElementById('todo-' + id)?.focus();
}

type ReplyDraft = { id: string; body: string; contentRevision?: number; question?: string };

function readReplyDraft(key: string, todo: FollowUp): ReplyDraft {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || 'null') as ReplyDraft | null;
    if (draft && typeof draft.id === 'string' && draft.id && typeof draft.body === 'string') {
      const stored = todo.replies.find(reply => reply.id === draft.id);
      if (!stored) return draft;
      // A copied tab can still hold this ID with a different, unsaved answer.
      if (stored.body !== draft.body.trim()) return { ...draft, id: newId() };
    }
  } catch { /* The reply can still be saved directly to IndexedDB. */ }
  return { id: newId(), body: '', contentRevision: todo.contentRevision, question: todo.label };
}

function ReplyForm({ house, todo, readonly, onChanged, onClose }: {
  house: House; todo: FollowUp; onChanged: () => Promise<void>; onClose: () => void;
  readonly: boolean;
}) {
  const key = storagePrefix + 'reply.draft.v1/' + encodeURIComponent(house.id) + '/' + encodeURIComponent(todo.id);
  const [draft, setDraft] = useState(() => readReplyDraft(key, todo));
  const [draftWarning, setDraftWarning] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { busy, written, error, save } = useLocalSave(async () => {
    await onChanged();
    persist({ ...draft, id: newId() });
  });
  const changed = todo.source.kind === 'contract' && draft.contentRevision !== todo.contentRevision;
  function persist(next: ReplyDraft) {
    setDraft(next);
    setInvalid(false);
    try {
      if (next.body && !isHouseDeleted(house.id)) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      setDraftWarning(false);
    } catch { setDraftWarning(true); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if ((readonly || changed) && !written) return;
    if (!draft.body.trim()) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    void save(async () => {
      await appendReply(house.id, todo.id, draft.id, draft.body.trim(), draft.contentRevision);
      try { sessionStorage.removeItem(key); } catch { /* A committed reply ID also invalidates its draft. */ }
    }, async () => {
      await onChanged();
      onClose();
    });
  }
  return <Dialog title="记录答复" context={house.name} busy={busy} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <blockquote className="reply-subject">{todo.label}</blockquote>
      {changed && !readonly && <div className="conflict-message">
        <p>问题或所引条款已修改。请确认这条答复是否仍适用。</p>
        {draft.question && <p>原问题　{draft.question}</p>}
        <p>{todo.context}</p>
        <button type="button" className="secondary-button" onClick={() => persist({
          ...draft, id: newId(), contentRevision: todo.contentRevision, question: todo.label,
        })}>按当前问题记录答复</button>
      </div>}
      <label className="field">答复内容
        <textarea rows={4} data-initial-focus ref={input} aria-required="true" value={draft.body} readOnly={readonly} disabled={busy || written}
          onChange={event => persist({ ...draft, body: event.target.value })} placeholder="写下对方怎么说，可以一并记下是谁答复的"/>
      </label>
      {draftWarning && <p className="muted" role="status">此页无法暂存草稿，关闭前请保存答复。</p>}
      {(invalid || error) && <p className="error-message" role="alert">{invalid ? '请先写下答复内容。' : error}</p>}
      {readonly && <p role="status">已导入新版合同。旧版待办现为只读，你可以复制上方的答复。</p>}
      <div className="form-actions"><button type="submit" className="primary-button" disabled={busy || ((readonly || changed) && !written)}>
        {busy ? '正在保存…' : error ? '重试' : '保存答复'}<Icon name="check"/>
      </button></div>
    </form>
  </Dialog>;
}

function TodoRow({ todo, visitLabel, readonly, onReply, onChanged, onContracts }: {
  todo: FollowUp; visitLabel?: string; onReply: () => void; onChanged: () => Promise<void>;
  readonly: boolean; onContracts: FollowUpProps['onContracts'];
}) {
  const { busy, error, save } = useLocalSave(onChanged);
  function toggleDone() {
    void save(() => setTodoDone(todo.houseId, todo.id, !todo.done, todo.revision), async () => {
      await onChanged();
      requestAnimationFrame(() => focusTodo(todo.id));
    });
  }
  return <li className="todo-row" id={'todo-' + todo.id} tabIndex={-1}>
    <p className="source-detail">{visitLabel && visitLabel + ' · '}{todo.context}</p>
    <h3>{todo.label}</h3>
    {todo.replies.length > 0 && <ol className="reply-history" aria-label="答复历史">
      {todo.replies.map(reply => <li key={reply.id}>
        <small>答复 · <time dateTime={new Date(reply.createdAt).toISOString()}>{dateFormat.format(reply.createdAt)}</time></small>
        {reply.context && reply.context.contentRevision !== todo.contentRevision && <>
          <small>答复当时的问题　{reply.context.question}</small>
          {reply.context.quote && <small>当时所引原句　{reply.context.quote.text}</small>}
        </>}
        <p>{reply.body}</p>
      </li>)}
    </ol>}
    <div className="inline-actions todo-actions">
      {readonly ? <span className="muted">{todo.done ? '当时已完成' : '当时未完成'} · 只读</span> : <>
      <button type="button" className="text-button" disabled={busy} onClick={onReply}><Icon name="chat"/>记录答复</button>
      <button type="button" className="text-button" disabled={busy} onClick={toggleDone}>
        {busy ? '正在保存…' : error ? '重试' : todo.done ? '重新打开' : '标记完成'}
      </button></>}
      {todo.source.kind === 'contract' && todo.versionId && <button type="button" className="text-button"
        onClick={() => onContracts(todo.versionId, todo.source.id)}>查看合同出处<Icon name="arrow"/></button>}
    </div>
    {error && <p className="error-message" role="alert">{error}</p>}
  </li>;
}

function HistoricalSource({ summary, row, todo, onChanged }: {
  summary: VisitSummary; row: SourceLine; todo?: FollowUp; onChanged: () => Promise<void>;
}) {
  const { busy, error, save } = useLocalSave(onChanged);
  return <li className="history-source">
    <strong>{row.text}</strong>
    <p className="source-detail">{row.detail}</p>
    {row.hint && <p className="source-hint">{row.hint}</p>}
    <SourcePhoto row={row}/>
    {todo ? <button type="button" className="text-button" onClick={() => focusTodo(todo.id)}>已加入 · 查看待办<Icon name="arrow"/></button>
      : summary.visit.endedAt !== undefined && <button type="button" className="text-button" disabled={busy}
        onClick={() => void save(() => addFollowUp(summary.visit.houseId, summary.visit.id, row.source), onChanged)}>
        <Icon name="add"/>{busy ? '正在保存…' : error ? '重试' : '加入待办'}
      </button>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </li>;
}

function VisitHistory({ summary, label, todoBySource, onChanged }: {
  summary: VisitSummary; label: string; todoBySource: Map<string, FollowUp>; onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return <details className="history-visit" id={'visit-history-' + summary.visit.id} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span><strong>{label}</strong><small>{dateFormat.format(summary.visit.createdAt)} · {summary.visit.decision || '进行中'}</small></span></summary>
    {open && <div className="history-content">
      {summary.visit.revisitAt && <p className="source-detail">离场时约定复看 · <time dateTime={summary.visit.revisitAt}>{appointmentLabel(summary.visit.revisitAt)}</time></p>}
      {summary.visit.endedAt === undefined && <p className="quiet-line">本次仍在看房，离场回顾时可勾选待办。</p>}
      {sourceGroups(summary).filter(group => group.rows.length > 0).map(group =>
      <section key={group.title}><h3>{group.title}</h3><ul>{group.rows.map(row => <HistoricalSource key={sourceKey(row.source)}
        summary={summary} row={row} todo={todoBySource.get(sourceKey(row.source))} onChanged={onChanged}/>)}</ul></section>
    )}</div>}
  </details>;
}

export function FollowUpList(props: FollowUpProps) {
  const house = props.data.house;
  return house ? <FollowUpPage key={house.id} {...props} house={house}/> : null;
}

function AppointmentForm({ house, onChanged, onClose }: { house: House; onChanged: () => Promise<void>; onClose: () => void }) {
  const [original] = useState(house.revisitAt);
  const [value, setValue] = useState(house.revisitAt ?? '');
  const { busy, committed, error, run } = useContractWrite(onChanged);
  const changed = original !== house.revisitAt;
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(() => setRevisitAppointment(house.id, house.visitId, value || undefined, house.revisitAt), onClose);
  }
  return <Dialog title="复看预约" context={house.name} onClose={onClose} busy={busy}>
    <form onSubmit={submit}><label className="field">复看时间（选填）
      <input type="datetime-local" value={value} disabled={busy || committed} onChange={event => setValue(event.target.value)}/>
    </label>
    {changed && <p className="muted" role="status">本机预约已更新为{house.revisitAt ? appointmentLabel(house.revisitAt) : '尚未约定'}。请核对后保存。</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    <button type="submit" className="primary-button" disabled={busy}>{committed ? '重试读取' : changed ? '确认使用填写的时间' : '保存复看时间'}</button>
    </form>
  </Dialog>;
}

function FollowUpPage({ data, house, onVisit, onStartRevisit, onRestore, onArchive, onChanged, initialTodoId, onContracts }: FollowUpProps & { house: House }) {
  const [replyTo, setReplyTo] = useState<string>();
  const [scheduling, setScheduling] = useState(false);
  useEffect(() => { if (initialTodoId) focusTodo(initialTodoId); }, [initialTodoId]);
  const editing = data.todos.find(todo => todo.id === replyTo);
  const todoBySource = new Map(data.todos.map(todo => [sourceKey(todo.source), todo]));
  const visits = data.visits.map((summary, index) => ({ summary, label: visitName(index) }));
  const labels = new Map(visits.map(({ summary, label }) => [summary.visit.id, label]));
  const current = data.visits.find(({ visit }) => visit.id === house.visitId);
  const stage = stageOf(house);
  const abandoned = stage === '已放弃';
  const ended = current?.visit.endedAt !== undefined;
  const archived = (todo: FollowUp) => historicalTodo(todo, data.contracts[0]?.id);
  const active = data.todos.filter(todo => !archived(todo));
  const completed = active.filter(todo => todo.done);
  const groups = [{ title: '未完成', todos: active.filter(todo => !todo.done) }, { title: '已完成', todos: completed }];
  const historical = data.todos.filter(archived);
  if (historical.length) groups.push({ title: '历史合同待办', todos: historical });
  const latestEnded = data.visits.filter(({ visit }) => visit.endedAt !== undefined).at(-1);
  function openHistory() {
    const details = document.getElementById('visit-history-' + latestEnded?.visit.id);
    if (details instanceof HTMLDetailsElement) {
      details.open = true;
      details.querySelector('summary')?.focus();
    }
  }
  return <>
    <header className="page-heading"><div><p className="eyebrow">{house.name} · {stage}</p>
      <h1>复看待办</h1>
      {stage === '待复看' && <div className="inline-actions">
        {house.revisitAt && <time dateTime={house.revisitAt}>复看预约 · {appointmentLabel(house.revisitAt)}</time>}
        <button className="text-button" onClick={() => setScheduling(true)}><Icon name="calendar"/>{house.revisitAt ? '修改复看时间' : '约定复看时间'}</button>
      </div>}</div>
      <div className="inline-actions">
        <button type="button" className="text-button" onClick={onArchive}><Icon name="back"/>返回房屋档案</button>
        <button type="button" className={stage === '谈判签约' ? 'primary-button' : 'text-button'}
          onClick={() => onContracts()}><Icon name="contract"/>核对合同</button>
        {!isOccupancyPhase(phaseOf(house)) && <button type="button" className={stage === '谈判签约' ? 'secondary-button' : 'primary-button'} onClick={abandoned ? onRestore : ended ? onStartRevisit : onVisit}>
          {abandoned ? '恢复此房' : ended ? '开始复看' : '返回现场'}<Icon name="arrow"/>
        </button>}
      </div>
    </header>
    <div className="follow-up-layout">
      <div>{groups.map(({ title, todos }) =>
        <section className="todo-group" aria-label={title} key={title}>
          <h2>{title}<span className="section-count">{todos.length}</span></h2>
          {todos.length ? <ul>{todos.map(todo => <TodoRow key={todo.id} todo={todo} visitLabel={todo.visitId ? labels.get(todo.visitId) : undefined} onContracts={onContracts}
            readonly={archived(todo)} onReply={() => setReplyTo(todo.id)} onChanged={onChanged}/>)}</ul> :
            <div className="todo-empty"><p className="quiet-line">{title === '已完成' ? '还没有已完成的待办。' :
              completed.length ? '这套房的待办都已完成。' : '还没有选入待办。'}</p>
              {title === '未完成' && (latestEnded
                ? <button type="button" className="text-button" onClick={openHistory}>从到访记录添加<Icon name="arrow"/></button>
                : <p className="quiet-line">返回现场清单，点「结束本次看房」后可勾选待办。</p>)}
            </div>}
        </section>
      )}</div>
      <section className="history-panel" aria-label="到访记录">
        <h2>到访记录<span className="section-count">{visits.length}</span></h2>
        {visits.reverse().map(({ summary, label }) => <VisitHistory key={summary.visit.id} summary={summary} label={label}
          todoBySource={todoBySource} onChanged={onChanged}/>)}
      </section>
    </div>
    {editing && <ReplyForm key={editing.id} house={house} todo={editing} readonly={archived(editing)} onChanged={onChanged} onClose={() => setReplyTo(undefined)}/>}
    {scheduling && stage === '待复看' && <AppointmentForm key={house.visitId} house={house} onChanged={onChanged} onClose={() => setScheduling(false)}/>}
  </>;
}
