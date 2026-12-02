import { wordWarningLabels } from './contract-model';
import { OriginalContract } from './OriginalContract';
import { useEffect, useRef, useState } from 'react';
import { Dialog, Icon } from './Editor';
import { ContractImport } from './ContractImport';
import { AnalysisPanel } from './AnalysisPanel';
import { ContractComparison } from './ContractComparison';
import { LandlordChecklist } from './LandlordChecklist';
import { ContractPlaybook } from './CheckGuides';
import { byAttention } from './landlord-checklist';
import { decisionFacts } from './decision-model';
import { ContractReplyForm, ItemForm, scopeLabel, segmentLabel, selectedRange, useContractWrite, VerificationForm } from './ContractForms';
import { addContractTodo } from './store';
import type { Category, ContractEvidenceContext, ContractItem, ContractVersion, Quote } from './contract-model';
import type { Finding, FollowUp, House, ViewState } from './model';
import './contracts.css';

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});
const categoryReasons = {
  租金押金: '核对租金、押金的金额，以及支付、扣除和退还条件。',
  额外费用: '核对每项费用的计费标准、收取时间和承担方。',
  维修责任: '核对报修联系人、维修安排及费用承担。',
  提前退租: '核对通知期限、交还房屋和费用结算的条件。',
};

function RangeNote({ version }: { version: ContractVersion }) {
  return <div className="contract-range">
    <Icon name="info"/>
    <div><strong>核对范围</strong><p>{scopeLabel(version)}</p>
      {version.wordWarnings?.map(warning => <p key={warning}>{wordWarningLabels[warning]}</p>)}
      {version.originalFile && <OriginalContract file={version.originalFile} name={version.filename ?? '合同原件'}/>}
      {version.source === 'pdf' && version.scope !== 'full' && <details className="contract-pages">
        <summary>查看页码与读取情况</summary>
        <p>已读取页码　{version.segments.map(segment => segment.page).join('、')}</p>
        {version.failedPages?.map(failure => <p key={failure.page}>第 {failure.page} 页未读取 · {failure.reason}</p>)}
      </details>}
    </div>
  </div>;
}

function Reader({ version, quote, houseName, onClose }: {
  version: ContractVersion; quote?: Quote; houseName: string; onClose: () => void;
}) {
  const [segmentId, setSegmentId] = useState(quote?.segmentId || version.segments[0]?.id);
  const [range, setRange] = useState(false);
  const mark = useRef<HTMLElement>(null);
  const segment = version.segments.find(part => part.id === segmentId);
  const matches = segment && quote && quote.versionId === version.id && quote.segmentId === segment.id &&
    segment.text.slice(quote.start, quote.end) === quote.text;
  useEffect(() => {
    if (!range) mark.current?.scrollIntoView({ block: 'nearest' });
  }, [segmentId, range]);
  const index = version.segments.findIndex(part => part.id === segmentId);
  return <Dialog title="合同原文" context={houseName + ' · V' + version.number + ' · ' + segmentLabel(version, index)} onClose={onClose}>
    <div className="segmented" aria-label="原文与范围">
      <button type="button" aria-pressed={!range} onClick={() => setRange(false)}>可读原文</button>
      <button type="button" aria-pressed={range} onClick={() => setRange(true)}>导入范围说明</button>
    </div>
    {range ? <RangeNote version={version}/> : <>
      <label className="field">原文位置
        <select value={segmentId} onChange={event => setSegmentId(event.target.value)}>
          {version.segments.map((part, index) => <option key={part.id} value={part.id}>{segmentLabel(version, index)}</option>)}
        </select>
      </label>
      {segment && <p className="contract-reader-text">{matches && quote
        ? <>{segment.text.slice(0, quote.start)}<mark ref={mark}>{quote.text}</mark>{segment.text.slice(quote.end)}</>
        : segment.text}</p>}
    </>}
  </Dialog>;
}

function LocationButton({ version, quote, onRead }: {
  version: ContractVersion; quote: Quote; onRead: (quote: Quote) => void;
}) {
  const index = version.segments.findIndex(part => part.id === quote.segmentId);
  return <div className="contract-source-link"><span>V{version.number} · {segmentLabel(version, index)}</span>
    <button type="button" className="text-button contract-location" onClick={() => onRead(quote)}><Icon name="pin"/>定位原句</button>
  </div>;
}

function analysisRange(version: ContractVersion, item: ContractItem) {
  if (!item.analysis) return scopeLabel(version);
  return selectedRange(version, item.analysis.segmentIds, item.analysis.scope);
}

function SavedContext({ context, item, version, onRead, basisQuote }: {
  context?: ContractEvidenceContext; item: ContractItem; version: ContractVersion; onRead: (quote: Quote) => void; basisQuote?: Quote;
}) {
  if (!context) return <small>这条历史记录未保存当时的问法。</small>;
  const quote = context.quote;
  const sameQuote = quote && basisQuote && quote.segmentId === basisQuote.segmentId && quote.start === basisQuote.start && quote.end === basisQuote.end;
  return <div className="contract-evidence-context"><small>当时的问题</small><p>{context.question}</p>
    {item.contentRevision !== context.contentRevision && <>
      {context.promiseText && <blockquote className="contract-promise"><small>当时的{context.sourceKind ?? '对方承诺'}</small>{context.promiseText}</blockquote>}
      {quote && !sameQuote && <><blockquote className="contract-citation">{quote.text}</blockquote>
        <LocationButton version={version} quote={quote} onRead={onRead}/></>}
      {!quote && <small>当时未选原句 · {analysisRange(version, item)}</small>}
    </>}
  </div>;
}

function History({ item, version, onRead }: {
  item: ContractItem; version: ContractVersion; onRead: (quote: Quote) => void;
}) {
  if (!item.history.length) return null;
  return <details className="contract-history"><summary>核实历史（{item.history.length}）</summary>
    <ol>{item.history.slice().reverse().map(event => <li key={event.id}>
      <strong>{event.action === 'reopen' ? '重新打开' : '已核实 · ' + event.basis}</strong>
      <time dateTime={new Date(event.createdAt).toISOString()}>{dateFormat.format(event.createdAt)}</time>
      <SavedContext context={event.context} item={item} version={version} onRead={onRead} basisQuote={event.quote}/>
      {event.note && <p>{event.note}</p>}
      {event.quote && <><blockquote className="contract-citation">{event.quote.text}</blockquote>
        <LocationButton version={version} quote={event.quote} onRead={onRead}/></>}
    </li>)}</ol>
  </details>;
}

type RowActions = {
  onRead: (quote: Quote) => void; onEdit: () => void; onVerify: (reopen: boolean) => void; onTodo: (id: string) => void; onReply: () => void;
  onChanged: () => Promise<void>;
};

function ReviewItem({ item, version, todo, readonly, visitOrigin, onRead, onEdit, onVerify, onTodo, onReply, onChanged }: RowActions & {
  item: ContractItem; version: ContractVersion; todo?: FollowUp; readonly: boolean;
  visitOrigin?: { visitLabel: string; checkTitle?: string; createdAt: number };
}) {
  const { busy, error, run } = useContractWrite(onChanged);
  const recent = item.history.at(-1);
  const oral = item.verified && recent?.basis === '口头答复';
  const replies = item.replies ?? [];
  const asked = replies.some(reply => reply.context && reply.context.contentRevision === item.contentRevision);
  const level = item.attention === '重点关注' ? 'danger' : item.attention === '需要确认' ? 'warn' : 'info';
  return <article className="contract-item" id={'contract-item-' + item.id} tabIndex={-1} aria-label={item.question}>
    <div className="contract-item-labels">
      <span className={'contract-level ' + level}><Icon name={level === 'danger' ? 'alert' : level === 'warn' ? 'clock' : 'info'}/>{item.attention}</span>
      <span>{item.category || item.comparison}</span>
    </div>
    <h3>{item.question}</h3>
    <div className={item.promiseId ? 'contract-evidence-pair' : ''}>
    {item.promiseId && <div><blockquote className="contract-promise">
      <small>{item.sourceKind ?? '对方承诺'}{item.promiseSpeaker && ' · ' + item.promiseSpeaker}</small>{item.promiseText}
    </blockquote>
    {visitOrigin && <details className="contract-reason"><summary>查看到访出处</summary>
      <p>{[visitOrigin.visitLabel, visitOrigin.checkTitle, item.sourceKind ?? '对方承诺'].filter(Boolean).join(' · ')}<br/>
        <time dateTime={new Date(visitOrigin.createdAt).toISOString()}>{dateFormat.format(visitOrigin.createdAt)}</time></p>
    </details>}</div>}
    {item.quote ? <div className="contract-item-source">
      <small>合同原句</small><blockquote className="contract-citation">{item.quote.text}</blockquote>
      <LocationButton version={version} quote={item.quote} onRead={onRead}/>
    </div> : <p className="contract-note">已检查范围　{analysisRange(version, item)}。{item.comparison === '当前材料未找到' ? '在此范围内未找到对应原句。' : '本项尚未关联原句。'}</p>}
    </div>
    <details className="contract-reason"><summary>查看判断依据</summary>
      <p>{item.analysis && !item.analysis.edited ? item.analysis.reason : item.category ? categoryReasons[item.category] :
        item.comparison === '表述有差异' ? '对照现场记录与所选条款，向对方确认两处表述的具体差别。' :
        item.comparison === '文字相符' ? '租客已将这条现场记录与所引原句逐字对照。' : '请对方指出约定所在的条款，或补充书面约定。'}</p>
      <small>{item.analysis ? (item.analysis.edited ? '来自自动分析 · 租客采纳后已修改' : '来自自动分析 · 租客已采纳') : '本项由租客手动记录'} · V{version.number}</small>
    </details>
    <div className="contract-status" aria-label="处理进度">
      {todo && <span>已加入清单</span>}{asked && <span>已询问</span>}
      <span className={item.verified ? 'contract-verified' : ''}>{item.verified ? '已核实 · ' + recent?.basis : '待处理'}</span>
    </div>
    {oral && <p className="contract-oral"><Icon name="info"/>本次核实依据为口头答复，尚待书面约定。</p>}
    {replies.length > 0 && <details className="contract-history"><summary>沟通答复（{replies.length}）</summary>
      <ol>{replies.slice().reverse().map(reply => <li key={reply.id}>
        <time dateTime={new Date(reply.createdAt).toISOString()}>{dateFormat.format(reply.createdAt)}</time>
        <SavedContext context={reply.context} item={item} version={version} onRead={onRead}/>
        <strong>对方答复</strong><p>{reply.body}</p>
      </li>)}</ol>
    </details>}
    <History item={item} version={version} onRead={onRead}/>
    <div className="contract-actions">
      {todo ? <button type="button" className="text-button" onClick={() => onTodo(todo.id)}>已加入 · 查看清单<Icon name="arrow"/></button> :
        !readonly && <button type="button" className="text-button" disabled={busy} onClick={() => {
          void run(() => addContractTodo(version.houseId, version.id, item.id, item.revision));
        }}><Icon name="add"/>{busy ? '正在保存…' : error ? '重试加入清单' : '加入复看清单'}</button>}
      {!readonly && <>
        <button type="button" className="text-button" onClick={onReply}><Icon name="chat"/>记录沟通答复</button>
        {!item.verified && <button type="button" className="text-button" onClick={onEdit}>修正核对项</button>}
        <button type="button" className="text-button" onClick={() => onVerify(item.verified)}>
          <Icon name={item.verified ? 'back' : 'check'}/>{item.verified ? '重新打开' : '标记已核实'}
        </button>
      </>}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
  </article>;
}

type ContractProps = {
  data: ViewState; onRiskFollow: () => void; onChanged: () => Promise<void>; onArchive: () => void; onTodo: (id: string) => void;
  initialVersionId?: string; initialItemId?: string; onVersionChange?: (versionId: string) => void;
};

export function Contracts(props: ContractProps) {
  return props.data.house ? <ContractPage key={props.data.house.id} {...props} house={props.data.house}/> : null;
}

function ContractPage({ data, house, initialVersionId, initialItemId, onVersionChange, onArchive, onChanged, onTodo, onRiskFollow }: ContractProps & { house: House }) {
  const versions = data.contracts.filter(version => version.houseId === house.id);
  const [selected, setSelected] = useState(initialVersionId || versions[0]?.id);
  const [importing, setImporting] = useState(!versions.length);
  const version = versions.find(value => value.id === selected) || versions[0];
  function selectVersion(id: string) {
    setSelected(id);
    onVersionChange?.(id);
  }
  const showImport = !version || importing;
  return <div className="contract-page">
    <header className="page-heading"><div><p className="eyebrow">{house.name} · 本机档案</p>
      <h1>{showImport ? '合同导入' : '合同核对'}</h1></div>
      <div className="inline-actions"><button type="button" className="text-button" onClick={onRiskFollow}>签约核验与现场问题</button>
        <button type="button" className="text-button" onClick={onArchive}><Icon name="back"/>返回房屋档案</button></div>
    </header>
    {showImport ? <><ContractImport houseId={house.id} onCancel={version ? () => setImporting(false) : onArchive}
      onImported={async id => {
        await onChanged();
        selectVersion(id);
        setImporting(false);
      }}/>{!version && <div className="contract-before-import"><LandlordChecklist data={data}/></div>}</> : <>
      {version.id !== versions[0]?.id && <p className="contract-readonly">V{version.number} 为历史版本，只读。切换到当前版本可继续核对。</p>}
      <div className="contract-toolbar">
        <label className="field contract-version">合同版本
          <select value={version.id} onChange={event => selectVersion(event.target.value)}>
            {versions.map((value, index) => <option key={value.id} value={value.id}>
              V{value.number} · {index ? '历史版本（只读）' : '当前版本'} · {dateFormat.format(value.createdAt)}
            </option>)}
          </select>
        </label>
        <button type="button" className="secondary-button" onClick={() => setImporting(true)}><Icon name="add"/>导入新版本</button>
      </div>
      <VersionReview key={version.id} version={version} house={house} data={data} readonly={version.id !== versions[0]?.id}
        initialItemId={initialItemId} onChanged={onChanged} onTodo={onTodo}/>
    </>}
  </div>;
}

type Panel =
  | { type: 'read'; quote?: Quote; version?: ContractVersion }
  | { type: 'edit'; item?: ContractItem; promise?: Finding; suggestion?: {category: Category; question: string} }
  | { type: 'reply'; item: ContractItem }
  | { type: 'verify'; item: ContractItem; reopen: boolean };

function VersionReview({ version, house, data, readonly, onChanged, onTodo, initialItemId }: {
  version: ContractVersion; house: House; data: ViewState; readonly: boolean; onChanged: () => Promise<void>;
  onTodo: (id: string) => void; initialItemId?: string;
}) {
  const [panel, setPanel] = useState<Panel>();
  const items = data.contractItems.filter(item => item.houseId === house.id && item.versionId === version.id);
  const pending = items.filter(item => !item.verified).sort(byAttention);
  const verified = items.filter(item => item.verified);
  const facts = decisionFacts(data.visits.filter(entry => entry.visit.houseId === house.id), items, version.id);
  const records = data.visits.flatMap(({ findings, checks }, index) => findings.filter(f => f.houseId === house.id).map(finding => ({
    finding, visitLabel: index === 0 ? '首次到访' : '第 ' + (index + 1) + ' 次到访',
    checkTitle: checks.find(check => check.id === finding.checkId)?.title,
  })));
  const promises = records.map(row => row.finding).filter(finding => finding.kind === '对方承诺');
  const linked = new Set(items.map(item => item.promiseId));
  const available = records.filter(row => !linked.has(row.finding.id)).reverse();
  const hasObservations = available.some(row => row.finding.kind === '现场观察');
  const close = () => setPanel(undefined);
  const read = (quote: Quote) => setPanel({ type: 'read', quote });
  useEffect(() => {
    if (initialItemId) document.getElementById('contract-item-' + initialItemId)?.focus();
  }, [initialItemId]);

  function renderItem(item: ContractItem) {
    const todo = data.todos.find(row => row.houseId === house.id && row.source.kind === 'contract' && row.source.id === item.id);
    const origin = records.find(row => row.finding.id === item.promiseId);
    const visitOrigin = origin && { visitLabel: origin.visitLabel, checkTitle: item.sourceCheckTitle ?? origin.checkTitle,
      createdAt: item.sourceCreatedAt ?? origin.finding.createdAt };
    return <ReviewItem key={item.id} item={item} version={version} readonly={readonly} todo={todo} visitOrigin={visitOrigin} onChanged={onChanged}
      onTodo={onTodo} onRead={read} onEdit={() => setPanel({ type: 'edit', item })}
      onReply={() => setPanel({ type: 'reply', item })} onVerify={reopen => setPanel({ type: 'verify', item, reopen })}/>;
  }
  const openItem = panel && panel.type !== 'read' && panel.item
    ? items.find(item => item.id === panel.item?.id) || panel.item : undefined;
  const openPromise = panel?.type === 'edit' && panel.promise ? records.find(row =>
    row.finding.id === panel.promise?.id && row.finding.kind === panel.promise.kind)?.finding : undefined;
  return <>
    <RangeNote version={version}/>
    <div className="contract-layout"><div className="contract-main">
      <section className="contract-group" aria-label="本版待核问题">
        <header className="section-head"><h2>本版待核问题 <span className="section-count">{pending.length}</span></h2>
          {!readonly && <button type="button" className="primary-button" onClick={() => setPanel({ type: 'edit' })}><Icon name="add"/>新建待问</button>}
        </header>
        {!readonly && <div className="contract-next">
          <p>{items.length ? `重点待核实 ${facts.priority} 项` : '本版尚无核对记录'} · 承诺待书面落实 {facts.unwritten} 项</p>
          <LandlordChecklist data={data}/>
        </div>}
        {pending.map(renderItem)}
        {!pending.length && <p className="contract-empty">{items.length ? '本版已记录的问题都已核实。' :
          readonly ? '此历史版本没有保存待问。' : promises.length ? '从下面的现场承诺选一条，与合同原文对照。' : '可以从下面的常见问题开始，或自己新建待问。'}</p>}
      </section>
      <ContractComparison version={version} versions={data.contracts} onRead={(source, quote) => setPanel({type:'read', version:source, quote})}/>
      <section className="contract-group" aria-label="现场承诺对照">
        <header className="section-head"><h2>现场承诺对照</h2></header>
        {!readonly && promises.filter(p => !linked.has(p.id)).map(p => <div key={p.id} className="unlinked-promise">
          <div><small>{p.speaker || '对方承诺'} · {dateFormat.format(p.createdAt)}</small><p>{p.body}</p></div>
          <button type="button" className="text-button" onClick={() => setPanel({ type: 'edit', promise: p })}>关联原句<Icon name="arrow"/></button>
        </div>)}
        {!readonly && hasObservations && <details className="visit-record-picker"><summary>从本房到访记录选取</summary>
          {available.map(({ finding, visitLabel, checkTitle }) => <button type="button" key={finding.id}
            onClick={() => setPanel({ type: 'edit', promise: finding })}>
            <small>{[visitLabel, checkTitle, finding.kind, dateFormat.format(finding.createdAt)].filter(Boolean).join(' · ')}</small>
            <span>{finding.body}</span>
          </button>)}
        </details>}
        {(!available.length || readonly) && <p className="contract-empty">{readonly ? '历史版本仅保留当时保存的对照。' :
          records.length ? '已关联的现场记录可在核对项内查看。' : '这套房还没有现场记录。'}</p>}
      </section>
      <section className="contract-group" aria-label="常见待确认事项">
        <header className="section-head"><h2>常见待确认事项</h2></header>
        <ContractPlaybook profile={house.guideProfile} onPick={readonly ? undefined : (category, question) => setPanel({type: 'edit', suggestion: {category, question}})}/>
      </section>
      {!!verified.length && <section className="contract-group" aria-label="已核实的问题">
        <header className="section-head"><h2>已核实的问题 <span className="section-count">{verified.length}</span></h2></header>
        {verified.map(renderItem)}
      </section>}
    </div>
    <aside className="contract-original" aria-label="本版合同原文">
      <div className="contract-original-label"><Icon name="contract"/><span>合同原文 · V{version.number}</span></div>
      <h2>{version.filename || '粘贴的合同条款'}</h2>
      {version.segments[0] && <><small>{segmentLabel(version, 0)}</small><p className="contract-excerpt">{version.segments[0].text}</p></>}
      <button type="button" className="text-button" onClick={() => setPanel({ type: 'read' })}>查看可读原文<Icon name="arrow"/></button>
    </aside></div>
    <AnalysisPanel house={house} version={version} promises={promises} readonly={readonly}
      saved={data.analyses.find(analysis => analysis.houseId === house.id && analysis.versionId === version.id)}
      onRead={read} onManual={() => setPanel({ type: 'edit' })} onChanged={onChanged}/>
    {panel?.type === 'read' && <Reader version={panel.version ?? version} quote={panel.quote} houseName={house.name} onClose={close}/>}
    {panel?.type === 'edit' && <ItemForm item={openItem} promise={openPromise || panel.promise} suggestion={panel.suggestion} unavailable={!openItem && !!panel.promise && !openPromise}
      version={version} houseName={house.name} readonly={readonly}
      onClose={close} onChanged={onChanged} onSaved={id => {
        close();
        if (!openItem) requestAnimationFrame(() => document.getElementById('contract-item-' + id)?.focus());
      }}/>}
    {panel?.type === 'verify' && openItem && <VerificationForm item={openItem} version={version} houseName={house.name} readonly={readonly}
      reopen={panel.reopen} onClose={close} onChanged={onChanged}/>}
    {panel?.type === 'reply' && openItem && <ContractReplyForm item={openItem} version={version} houseName={house.name} readonly={readonly}
      onClose={close} onChanged={onChanged}/>}
  </>;
}
