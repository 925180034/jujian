import { useRef, useState, type FormEvent } from 'react';
import { Dialog, Icon, newId } from './Editor';
import { recordContractReply, recordVerification, saveContractItem } from './store';
import {
  attentionLevels, comparisons, contractCategories, evidenceKinds,
  type Attention, type Category, type Comparison, type ContractItem, type ContractVersion, type EvidenceKind, type Quote,
} from './contract-model';
import type { Finding } from './model';

export function segmentLabel(version: ContractVersion, index: number) {
  const page = version.segments[index]?.page;
  return page === undefined ? `第 ${index + 1} 段` : `第 ${page} 页`;
}

export function selectedRange(version: ContractVersion, segmentIds: string[], scope: ContractVersion['scope']) {
  const selected = new Set(segmentIds);
  const ranges: { first: number; last: number }[] = [];
  version.segments.forEach((segment, index) => {
    if (!selected.has(segment.id)) return;
    const position = segment.page ?? index + 1;
    const previous = ranges.at(-1);
    if (previous && position === previous.last + 1) previous.last = position;
    else if (previous?.last !== position) ranges.push({ first: position, last: position });
  });
  const label = scope === 'full' ? '已导入的全文' : scope === 'partial' ? 'PDF 的可读部分' : '本次所选节选';
  const positions = ranges.map(r => r.first === r.last ? r.first : r.first + '–' + r.last).join('、');
  return positions ? `${label} · 第 ${positions} ${version.source === 'pdf' ? '页' : '段'}` : label;
}

export function scopeLabel(version: ContractVersion) {
  if (version.source === 'paste') {
    return `${version.scope === 'full' ? '全文' : '仅核对本次节选'} · 已粘贴 ${version.segments.length} 段条款`;
  }
  const readable = new Set(version.segments.map(segment => segment.page)).size;
  const range = version.scope === 'full' ? '全文' : version.scope === 'excerpt' ? '仅核对 PDF 节选' : '仅核对已读部分';
  return `${range} · 共 ${version.pageCount} 页，已读取 ${readable} 页`;
}

const prompts: Record<Category, string> = {
  租金押金: '租金何时支付，交接后几天退押金，哪些费用会扣？',
  额外费用: '除租金外，还有哪些费用，由谁支付，按什么标准收取？',
  维修责任: '设施自然损坏时，谁负责安排维修并承担费用？',
  提前退租: '如果提前退租，需要提前多久通知，费用如何结算？',
};

// A refresh can fail after the local transaction commits. In that case retry the read only.
export function useContractWrite(onChanged: () => Promise<void>) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  async function run(write: () => Promise<void>, after?: () => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    let saved = committed;
    try {
      if (!saved) {
        await write();
        saved = true;
        setCommitted(true);
      }
      await onChanged();
      setCommitted(false);
      setConflict(false);
      after?.();
    } catch (cause) {
      if (saved) {
        setError('已保存到本机。读取最新记录失败，请重试。');
      } else if (cause instanceof Error && ['ConflictError', 'SourceChangedError', 'ReadOnlyError', 'Error'].includes(cause.name)) {
        setConflict(true);
        try { await onChanged(); } catch { /* The open form keeps its own values. */ }
        setError(cause.name === 'Error' ? cause.message : '这份记录已有更新。请查看最新内容，再决定是否保存。');
      } else {
        setError('本机保存失败，已保留当前内容。请重试。');
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function clearError() {
    setError('');
    setConflict(false);
  }
  return { busy, committed, error, conflict, clearError, run };
}

function QuotePicker({ version, initial, onChange }: {
  version: ContractVersion; initial?: Quote; onChange: (quote?: Quote) => void;
}) {
  const [segmentId, setSegmentId] = useState(initial?.segmentId || version.segments[0]?.id);
  const [query, setQuery] = useState(initial?.text || '');
  const [start, setStart] = useState<number | undefined>(initial?.start);
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const segment = version.segments.find(part => part.id === segmentId);
  if (!segment) return null;
  const source = segment.text;
  function matches(text: string) {
    const offsets: number[] = [];
    if (!text.trim()) return offsets;
    let offset = source.indexOf(text);
    while (offset !== -1) {
      offsets.push(offset);
      offset = source.indexOf(text, offset + 1);
    }
    return offsets;
  }
  const offsets = matches(query);
  function select(text: string, position?: number) {
    setQuery(text);
    setStart(position);
    onChange(position === undefined ? undefined : {
      versionId: version.id, segmentId, start: position, end: position + text.length, text,
    });
  }
  function selectSourceText() {
    const input = sourceInput.current;
    if (!input) return;
    const text = source.slice(input.selectionStart, input.selectionEnd);
    if (text.trim()) select(text, input.selectionStart);
  }
  return <div className="contract-picker">
    <label className="field">原文位置
      <select value={segmentId} onChange={event => { setSegmentId(event.target.value); select(''); }}>
        {version.segments.map((part, index) => <option key={part.id} value={part.id}>
          {segmentLabel(version, index)} · {part.text.slice(0, 32)}
        </option>)}
      </select>
    </label>
    <label className="field">可选择的合同原文
      <textarea ref={sourceInput} className="contract-select-source" readOnly value={source} rows={4}
        onSelect={selectSourceText} onPointerUp={selectSourceText} onKeyUp={selectSourceText}/>
    </label>
    <button type="button" className="text-button contract-example" onClick={selectSourceText}>使用所选文字</button>
    <label className="field">引用原句
      <textarea rows={2} value={query} placeholder="在上方选中文字，或在这里输入原句" onChange={event => {
        const text = event.target.value;
        const possible = matches(text);
        select(text, possible.length === 1 ? possible[0] : undefined);
      }}/>
    </label>
    {offsets.length > 1 && <label className="field">出现位置
      <select value={start ?? ''} onChange={event => select(query, event.target.value === '' ? undefined : Number(event.target.value))}>
        <option value="">请选择同一句在原文中的位置</option>
        {offsets.map((offset, index) => <option key={offset} value={offset}>
          第 {index + 1} 处 · {source.slice(Math.max(0, offset - 8), offset)}「{query.slice(0, 24)}」{source.slice(offset + query.length, offset + query.length + 8)}
        </option>)}
      </select>
    </label>}
    {query && !offsets.length && <p className="muted" role="status">当前原文中找不到逐字相同的句子，请检查标点或重新选取。</p>}
  </div>;
}

type FormProps = {
  version: ContractVersion; houseName: string; readonly: boolean; onChanged: () => Promise<void>; onClose: () => void;
};

export function ItemForm({ version, houseName, readonly, item, promise, unavailable, onChanged, onClose, onSaved }: FormProps & {
  item?: ContractItem; promise?: Finding; unavailable?: boolean; onSaved: (id: string) => void;
}) {
  const [id] = useState(() => item?.id || newId());
  const [revision, setRevision] = useState(item?.revision || 0);
  const source = item?.promiseId ? {
    id: item.promiseId, revision: item.promiseRevision, text: item.promiseText, speaker: item.promiseSpeaker, kind: item.sourceKind,
  } : promise ? { id: promise.id, revision: promise.revision, text: promise.body, speaker: promise.speaker, kind: promise.kind } : undefined;
  const [promiseSnapshot, setPromiseSnapshot] = useState(source);
  const [category, setCategory] = useState<Category>(item?.category || '租金押金');
  const [comparison, setComparison] = useState<Comparison | ''>(item?.comparison || '');
  const [attention, setAttention] = useState<Attention>(item?.attention || '需要确认');
  const [question, setQuestion] = useState(item?.question || '');
  const [quote, setQuote] = useState<Quote | undefined>(item?.quote);
  const [withoutQuote, setWithoutQuote] = useState(!!item && !item.quote);
  const [invalid, setInvalid] = useState('');
  const { busy, committed, error, conflict, clearError, run } = useContractWrite(onChanged);
  const isPromise = Boolean(promiseSnapshot);
  const needsQuote = isPromise ? comparison !== '当前材料未找到' : !withoutQuote;
  const changed = (item?.revision || 0) !== revision || source?.revision !== promiseSnapshot?.revision;
  const locked = readonly || unavailable || Boolean(item?.verified) || busy || committed;

  function submit(event: FormEvent) {
    event.preventDefault();
    setInvalid('');
    if (isPromise && !comparison) { setInvalid('请先选择现场记录和合同原文的对照结论。'); return; }
    if (needsQuote && !quote) { setInvalid('请选择合同原句，同一句出现多次时还需选定位置。'); return; }
    if (!question.trim()) { setInvalid('请先填写想问对方的问题。'); return; }
    if (changed && !committed) { setInvalid('请先核对另一页面保存的内容。'); return; }
    void run(() => saveContractItem(version.houseId, version.id, id, {
      question: question.trim(), attention, quote: needsQuote ? quote : undefined,
      ...(promiseSnapshot ? { promiseId: promiseSnapshot.id, promiseRevision: promiseSnapshot.revision,
        sourceKind: promiseSnapshot.kind, comparison: comparison || undefined } : { category }),
    }, revision), () => onSaved(id));
  }

  return <Dialog title={item ? '修正核对项' : isPromise ? '关联原句' : '新建待问'} context={houseName + ' · V' + version.number} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={submit}>
      <fieldset className="contract-fields" disabled={locked}>
        {isPromise ? <>
          <blockquote className="contract-promise"><small>{promiseSnapshot?.kind ?? '对方承诺'}{promiseSnapshot?.speaker && ' · ' + promiseSnapshot.speaker}</small>{promiseSnapshot?.text}</blockquote>
          <label className="field">对照结论
            <select data-initial-focus value={comparison} onChange={event => setComparison(event.target.value as Comparison)}>
              <option value="">选择对照结论</option>{comparisons.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        </> : <>
          <label className="field">事项类别
            <select data-initial-focus value={category} onChange={event => setCategory(event.target.value as Category)}>
              {contractCategories.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="contract-check"><input type="checkbox" checked={withoutQuote} onChange={event => setWithoutQuote(event.target.checked)}/>当前范围中未找到对应原句</label>
        </>}
        {needsQuote
          ? <QuotePicker version={version} initial={quote} onChange={setQuote}/>
          : <p className="contract-note"><strong>已检查范围</strong>{scopeLabel(version)}</p>}
        <label className="field">关注程度
          <select value={attention} onChange={event => setAttention(event.target.value as Attention)}>
            {attentionLevels.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="field">具体问法
          <textarea rows={2} value={question} placeholder={isPromise ? '想请对方具体确认什么？' : prompts[category]}
            onChange={event => setQuestion(event.target.value)}/>
        </label>
        {!isPromise && !question && <button type="button" className="text-button contract-example" onClick={() => setQuestion(prompts[category])}>使用这句问法</button>}
      </fieldset>
      {(readonly || item?.verified) && <p className="contract-note">{readonly ? '已有更新的合同版本，这一版现为只读。' : '此项已核实，重新打开后可修正。'}</p>}
      {unavailable && <p className="contract-note">这条现场记录已有变动，请关闭后重新选取。</p>}
      {changed && !locked && <div className="conflict-message">
        <p>最新记录</p><blockquote>{item?.question} {item?.quote?.text} {source?.text}</blockquote>
        <button type="button" className="secondary-button" onClick={() => {
          setRevision(item?.revision || 0); setPromiseSnapshot(source); setInvalid(''); clearError();
        }}>已查看，继续编辑</button>
      </div>}
      {(invalid || error) && <p role="alert" className="error-message">{invalid || error}</p>}
      <div className="form-actions"><button className="primary-button" type="submit" disabled={busy || (!committed && (readonly || unavailable || item?.verified || (conflict && changed)))}>
        {busy ? '正在保存…' : error ? '重试' : '保存待问'}<Icon name="check"/>
      </button></div>
    </form>
  </Dialog>;
}

export function VerificationForm({ version, houseName, readonly, item, reopen, onChanged, onClose }: FormProps & {
  item: ContractItem; reopen: boolean;
}) {
  const [id] = useState(newId);
  const [initialRevision] = useState(item.revision);
  const [basis, setBasis] = useState<EvidenceKind | ''>('');
  const [note, setNote] = useState('');
  const [quote, setQuote] = useState<Quote | undefined>(item.quote);
  const [invalid, setInvalid] = useState('');
  const { busy, committed, error, run } = useContractWrite(onChanged);
  const stale = initialRevision !== item.revision && !committed;
  function submit(event: FormEvent) {
    event.preventDefault();
    setInvalid('');
    if (!reopen && !basis) { setInvalid('请选择这一次的核实依据。'); return; }
    if (!reopen && basis === '合同原文' && !quote) { setInvalid('请选择作为核实依据的合同原句。'); return; }
    if (!reopen && basis !== '合同原文' && !note.trim()) { setInvalid('请写下具体依据，方便下次回看。'); return; }
    void run(() => recordVerification(version.houseId, version.id, item.id, {
      id, action: reopen ? 'reopen' : 'verify', basis: !reopen && basis ? basis : undefined,
      note: note.trim(), quote: !reopen && basis === '合同原文' ? quote : undefined,
    }, initialRevision), onClose);
  }
  return <Dialog title={reopen ? '重新打开' : '标记已核实'} context={houseName + ' · V' + version.number} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={submit}>
      <p className="contract-subject">{item.question}</p>
      <fieldset className="contract-fields" disabled={busy || committed || readonly || stale}>
        {reopen ? <p className="muted">重新打开后，这条问题将回到待处理。之前的核实依据仍可查阅。</p> :
          <label className="field">核实依据
            <select data-initial-focus value={basis} onChange={event => setBasis(event.target.value as EvidenceKind)}>
              <option value="">请选择依据</option>{evidenceKinds.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>}
        {basis === '合同原文' && <QuotePicker version={version} initial={quote} onChange={setQuote}/>}
        {basis === '口头答复' && <p className="contract-note">此次核实将标为口头答复，尚待书面约定。</p>}
        {basis === '合同原文' && <p className="muted">已选原句将随核实记录保存，可补充说明。</p>}
        <label className="field">{reopen ? '重开说明（选填）' : '依据说明'}
          <textarea rows={3} value={note} onChange={event => setNote(event.target.value)}
            placeholder={basis === '口头答复' ? '谁在什么时候答复，具体怎么说？' : basis === '补充约定' ? '记下补充约定的出处与具体内容' : undefined}/>
        </label>
      </fieldset>
      {readonly && <p className="contract-note">已有更新的合同版本，这一版现为只读。</p>}
      {stale && <p role="alert">此项已有新记录，请关闭后查看最新核实历史。</p>}
      {(invalid || error) && <p role="alert" className="error-message">{invalid || error}</p>}
      <div className="form-actions"><button className="primary-button" type="submit" disabled={busy || stale || (readonly && !committed)}>
        {busy ? '正在保存…' : error ? '重试' : reopen ? '确认重新打开' : '保存核实'}<Icon name="check"/>
      </button></div>
    </form>
  </Dialog>;
}

export function ContractReplyForm({ version, houseName, readonly, item, onChanged, onClose }: FormProps & {
  item: ContractItem;
}) {
  const [id] = useState(newId);
  const [subject, setSubject] = useState(item);
  const [body, setBody] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { busy, committed, error, clearError, run } = useContractWrite(onChanged);
  const changed = subject.contentRevision !== item.contentRevision;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) { setInvalid(true); return; }
    if (changed && !committed) return;
    void run(() => recordContractReply(version.houseId, version.id, item.id, id, body.trim(), subject.contentRevision), onClose);
  }
  return <Dialog title="记录沟通答复" context={houseName + ' · V' + version.number} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={submit}>
      <p className="contract-subject">{subject.question}</p>
      <label className="field">答复内容
        <textarea rows={4} data-initial-focus value={body} readOnly={readonly || committed} disabled={busy}
          placeholder="记下谁在什么时候答复，以及对方的原话" onChange={event => { setBody(event.target.value); setInvalid(false); }}/>
      </label>
      {readonly && <p className="contract-note">本版合同已成为历史版本，只可查阅。</p>}
      {changed && !committed && <div className="conflict-message" role="alert"><p>问题或关联原句已有修改，请核对这条答复针对的内容。</p>
        <blockquote>{item.question}{item.quote && <p>合同原句　{item.quote.text}</p>}
          {item.promiseText && <p>{item.sourceKind ?? '对方承诺'}　{item.promiseText}</p>}
          {!item.quote && <p>未选原句 · {scopeLabel(version)}</p>}
        </blockquote>
        {!readonly && <button type="button" className="secondary-button" onClick={() => { setSubject(item); clearError(); }}>这条答复针对更新后的问题</button>}
      </div>}
      {(invalid || error) && <p className="error-message" role="alert">{invalid ? '请先写下答复内容。' : error}</p>}
      <div className="form-actions"><button className="primary-button" type="submit" disabled={busy || (!committed && (readonly || changed))}>
        {busy ? '正在保存…' : error ? '重试' : '保存答复'}<Icon name="check"/>
      </button></div>
    </form>
  </Dialog>;
}
