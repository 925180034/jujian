import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import iconUrl from '../design-systems/jujian/assets/icons/living.svg?url&no-inline';
import type { Check, Finding, NoteKind } from './model';
import { loadView, saveFinding } from './store';
import { preparePhoto, retainOriginal } from './photo';
import {photoDownloadName, type PhotoOriginal} from './core/photo-original';
import { clearDraft, draftScope, newId, readDrafts, writeDraft, type Draft, type Snapshot } from './drafts';
export { newId } from './drafts';

const fieldIcons: Record<string, ReactNode> = {
  water: <><path d="M12 3c-2.1 3.6-6.1 7.5-6.1 11.4a6.1 6.1 0 0 0 12.2 0C18.1 10.5 14.1 6.6 12 3Z"/><path d="M8.7 14.3a3.5 3.5 0 0 0 3.3 3.5"/></>,
  light: <><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2m0 15v2m9.5-9.5h-2m-15 0h-2m16.2-6.7-1.4 1.4M6.7 17.3l-1.4 1.4m13.4 0-1.4-1.4M6.7 6.7 5.3 5.3"/></>,
  appliance: <><rect x="3" y="5" width="18" height="10" rx="2"/><path d="M6 12h12m-2-4h2M7 18v1m5-1v3m5-3v1"/></>,
  wallet: <><path d="M4 8V6l13-3v5"/><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M21 12h-5a2 2 0 0 0 0 4h5"/></>,
};

export function Icon({ name, className = '' }: { name: string; className?: string }) {
  return <svg className={'icon ' + className} width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {fieldIcons[name]
      ? <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{fieldIcons[name]}</g>
      : <use href={iconUrl + '#' + name}/>}
  </svg>;
}

export function Dialog({ title, context, children, onClose, busy = false }: {
  title: string; context?: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    const viewport = window.visualViewport;
    function sizeSheet() {
      if (!viewport) return;
      dialog.style.setProperty('--usable-height', viewport.height + 'px');
      dialog.style.setProperty('--viewport-top', viewport.offsetTop + 'px');
      dialog.toggleAttribute('data-keyboard', window.innerHeight - viewport.height > 120 && viewport.scale === 1);
    }
    viewport?.addEventListener('resize', sizeSheet);
    viewport?.addEventListener('scroll', sizeSheet);
    sizeSheet();
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => {
      viewport?.removeEventListener('resize', sizeSheet);
      viewport?.removeEventListener('scroll', sizeSheet);
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return <dialog className="sheet" ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget || busy) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <div className="sheet-head">
      <div>{context && <p className="eyebrow">{context}</p>}<h2 id={titleId}>{title}</h2></div>
      <button type="button" className="icon-button close-button" aria-label="关闭" onClick={onClose} disabled={busy}>×</button>
    </div>
    {children}
  </dialog>;
}

export function LocalPhoto({ blob, alt }: { blob: Blob; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const source = URL.createObjectURL(blob);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [blob]);
  return url ? <img className="local-photo" src={url} alt={alt}/> : null;
}

export function SavedPhoto({blob, alt, original}: {blob: Blob; alt: string; original?: PhotoOriginal}) {
  const [expanded, setExpanded] = useState(false);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!expanded || !original) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(original.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [expanded, original?.file]);
  return <div><LocalPhoto blob={blob} alt={alt}/>
    {original ? <details onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary>原文件与来源</summary>
      <p>{original.name} · {(original.file.size / 1024).toLocaleString('zh-CN', {maximumFractionDigits:1})} KiB</p>
      <p>原件导入时间　{new Date(original.importedAt).toLocaleString('zh-CN')}<br/>
        {original.lastModified !== undefined && <>文件修改时间（设备提供）　{new Date(original.lastModified).toLocaleString('zh-CN')}</>}</p>
      {url && <><a href={url} download={photoDownloadName(original.name, original.file.type)}>下载原文件</a>
        <details><summary>查看原图</summary><img className="local-photo" src={url} alt={alt + '原图'}/></details></>}
    </details> : <small className="muted">压缩预览 · 未保留原文件</small>}
  </div>;
}

export const originalHint = '所选文件原样保存在本机，可能含位置等元数据。单份上限 40 MiB。';

export function hasRecordDraft(check: Check, known: Finding[], finding?: Finding) {
  const saved = readDrafts(draftScope(check, finding), known, finding);
  return !!saved.own || saved.others.length > 0;
}

function saveError(error: unknown): string {
  if (error instanceof Error && error.name === 'QuotaExceededError') return '本机空间不足。可以移除照片后重试，文字仍在这里。';
  return '保存失败，输入已保留。请重试。';
}

export function RecordEditor({ check, houseName, finding, knownFindings = [], visitClosed, onRefresh, onSaved, onClose }: {
  check: Check; houseName: string; finding?: Finding; knownFindings?: Finding[]; onSaved: () => void; onClose: () => void;
  visitClosed: boolean; onRefresh: () => void;
}) {
  const scope = draftScope(check, finding);
  const [saved] = useState(() => readDrafts(scope, knownFindings, finding));
  const source = useRef(saved.own);
  const written = useRef<Snapshot | undefined>(undefined);
  const durable = useRef<Snapshot | undefined>(undefined);
  const [draft, setDraft] = useState<Draft>(() => saved.own?.draft || {
    id: finding?.id || newId(), revision: finding?.revision || 0, kind: finding?.kind || '现场观察',
    body: finding?.body || '', speaker: finding?.speaker || '', photoChange: 'keep',
  });
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [basePhoto, setBasePhoto] = useState(finding?.photo);
  const [baseOriginal, setBaseOriginal] = useState(finding?.photoOriginal);
  const [selectedFile, setSelectedFile] = useState<{file: File; importedAt: number}>();
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [replacement, setReplacement] = useState<Blob>();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [draftWarning, setDraftWarning] = useState('');
  const [conflict, setConflict] = useState<Finding>();
  const [needsRetry, setNeedsRetry] = useState(false);
  const current = useRef(draft);
  const dirty = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photo = draft.photoChange === 'replace' ? replacement : draft.photoChange === 'remove' ? undefined : basePhoto;
  const missingPhoto = draft.photoChange === 'replace' && !replacement;

  function persist() {
    if (!dirty.current || (written.current?.draft === current.current && !written.current.sessionOnly)) return;
    const result = writeDraft(scope, current.current, source.current, durable.current);
    written.current = result.next;
    if (result.durable) durable.current = result.next;
    setDraftWarning(result.durable ? '' : result.inTab ? '当前只能在这个标签页暂存草稿，请在关闭前保存记录。' : '浏览器无法暂存草稿，请在关闭前保存记录。');
  }
  useEffect(() => {
    const timer = window.setTimeout(persist, 160);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    const hide = () => { if (document.hidden) persist(); };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', hide);
      persist();
    };
  }, [scope]);
  function finishDraft() {
    dirty.current = false;
    clearDraft(scope, written.current || source.current);
    if (durable.current && durable.current !== written.current) clearDraft(scope, durable.current);
  }
  function recover(snapshot: Snapshot) {
    source.current = snapshot;
    current.current = snapshot.draft;
    dirty.current = true;
    setDraft(snapshot.draft);
    setError('');
    if (finding && snapshot.draft.revision !== finding.revision) setConflict(finding);
    input.current?.focus();
  }
  function update(fields: Partial<Draft>) {
    const changed = { ...current.current, ...fields };
    current.current = changed;
    dirty.current = true;
    setDraft(changed);
    setConfirmDiscard(false);
    setError('');
  }
  async function choosePhoto(file?: File) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const compressed = await preparePhoto(file);
      setReplacement(compressed);
      setSelectedFile({file, importedAt: Date.now()});
      setKeepOriginal(false);
      update({ photoChange: 'replace' });
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : '照片读取失败，请重新选择。');
    } finally {
      setPhotoBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || photoBusy || conflict || missingPhoto || visitClosed) return;
    if (!draft.body.trim()) {
      setError('请写下看到的情况或对方的原话。');
      input.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      let photoOriginal = draft.photoChange === 'keep' ? baseOriginal : undefined;
      if (draft.photoChange === 'replace' && selectedFile && keepOriginal) {
        try { photoOriginal = await retainOriginal(selectedFile.file, selectedFile.importedAt); }
        catch (cause) { setPhotoError(cause instanceof Error ? cause.message : '原文件读取失败。'); return; }
      }
      await saveFinding({
        id: draft.id, houseId: check.houseId, visitId: check.visitId, checkId: check.id,
        kind: draft.kind, body: draft.body.trim(), speaker: draft.kind === '对方承诺' ? draft.speaker.trim() : '', photo, photoOriginal,
      }, draft.revision);
      finishDraft();
      onSaved();
    } catch (cause) {
      persist();
      if (cause instanceof Error && cause.name === 'ConflictError') {
        try {
          const view = await loadView(check.houseId);
          const visit = view.visits.find(entry => entry.visit.id === check.visitId);
          if (visit?.visit.endedAt !== undefined) {
            onRefresh();
            return;
          }
          const latest = view.findings.find(record => record.id === draft.id);
          if (!latest) throw new Error();
          setConflict(latest);
        } catch {
          setError('记录已变更，暂时无法读取最新内容。请重试，输入仍在这里。');
          setNeedsRetry(true);
        }
      } else {
        setError(saveError(cause));
        setNeedsRetry(true);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <Dialog title={finding ? '编辑记录' : '添加现场记录'} context={houseName + ' · ' + check.title}
    onClose={onClose} busy={busy || photoBusy}>
    <form className="form-stack" onSubmit={submit} onBlur={persist}>
      {!dirty.current && !source.current && saved.others.length > 0 && <section className="draft-recovery" aria-label="未保存的草稿">
        <strong>本机有未保存的草稿</strong>
        {saved.others.map(snapshot => <div key={snapshot.key}>
          <small>{new Date(snapshot.time).toLocaleString('zh-CN')} · {snapshot.draft.kind}</small>
          <p>{snapshot.draft.body.slice(0, 100) || '已选择记录类型或附件'}</p>
          <button type="button" className="text-button" onClick={() => recover(snapshot)}>恢复草稿</button>
        </div>)}
      </section>}
      <fieldset className="field kind-field" disabled={busy}>
        <legend>记录类型</legend>
        <div className="segmented">{(['现场观察', '对方承诺'] as const).map(kind =>
          <button type="button" key={kind} aria-pressed={draft.kind === kind} onClick={() => update({ kind })}>
            {kind}</button>)}</div>
      </fieldset>
      <label className="field">记录内容
        <textarea ref={input} data-initial-focus rows={4} value={draft.body} disabled={busy} aria-required="true"
          onChange={event => update({ body: event.target.value })}
          placeholder={draft.kind === '现场观察' ? '写下你现场看到、听到或试过的情况' : '尽量记下对方的原话'}/>
      </label>
      {draft.kind === '对方承诺' && <label className="field">承诺人（选填）
        <input value={draft.speaker} disabled={busy} onChange={event => update({ speaker: event.target.value })} placeholder="如房东、中介"/>
      </label>}
      <div className="field attachment-field">
        <span>现场照片（选填）</span>
        {photo && (draft.photoChange === 'keep' ? <SavedPhoto blob={photo} alt="本条记录的现场照片" original={baseOriginal}/> :
          <LocalPhoto blob={photo} alt="本条记录的现场照片"/>)}
        {selectedFile && draft.photoChange === 'replace' && <><label><input type="checkbox" checked={keepOriginal} disabled={busy || photoBusy}
          onChange={e => { setKeepOriginal(e.target.checked); setPhotoError(''); }}/> 保留照片原文件</label>
          <small>{originalHint}</small></>}
        <input type="file" ref={fileInput} hidden accept="image/*" aria-label="选择现场照片" onChange={event => {
          void choosePhoto(event.currentTarget.files?.[0]);
          event.currentTarget.value = '';
        }}/>
        <div className="inline-actions">
          <button type="button" className="secondary-button" disabled={busy || photoBusy} onClick={() => fileInput.current?.click()}>
            <Icon name="photo"/>{photoBusy ? '正在处理照片…' : photo ? '更换照片' : '添加照片'}</button>
          {(photo || missingPhoto) && <button type="button" className="text-button" disabled={busy || photoBusy}
            onClick={() => { setReplacement(undefined); setSelectedFile(undefined); setKeepOriginal(false); setPhotoError(''); update({ photoChange: 'remove' }); }}>移除照片</button>}
        </div>
        {missingPhoto && <small>文字草稿已恢复。请重新选择之前的照片，或移除照片后保存。</small>}
        {photoError && <p role="alert" className="error-message">{photoError}</p>}
      </div>
      {draftWarning && <p role="alert" className="error-message">{draftWarning}</p>}
      {visitClosed && <p className="error-message" role="alert">另一页面已结束本次看房。你的输入仍在上方，可复制到下次到访的记录中。</p>}
      {conflict && !visitClosed && <div className="conflict-message" role="alert">
        <strong>另一页面已修改这条记录</strong><p>你的输入仍在上方。已保存的版本如下。</p>
        <blockquote>{conflict.kind}{conflict.speaker && ' · ' + conflict.speaker}<br/>{conflict.body}</blockquote>
        {conflict.photo && <SavedPhoto blob={conflict.photo} original={conflict.photoOriginal} alt="已保存版本的现场照片"/>}
        <button type="button" className="secondary-button" onClick={() => {
          update({ revision: conflict.revision });
          setBasePhoto(conflict.photo);
          setBaseOriginal(conflict.photoOriginal);
          setConflict(undefined);
          setNeedsRetry(false);
          input.current?.focus();
        }}>保留我的输入，继续编辑</button>
      </div>}
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions">
        {(source.current || dirty.current) && <button type="button" className="text-button" disabled={busy || photoBusy}
          onClick={() => {
            if (!confirmDiscard) { setConfirmDiscard(true); return; }
            finishDraft();
            onClose();
          }}>{confirmDiscard ? '确认舍弃草稿' : '舍弃草稿'}</button>}
        <button type="submit" className="primary-button" disabled={busy || photoBusy || !!conflict || missingPhoto || visitClosed}>
        {busy ? '正在保存…' : needsRetry ? '重试保存' : '保存记录'}<Icon name="check"/></button></div>
    </form>
  </Dialog>;
}
