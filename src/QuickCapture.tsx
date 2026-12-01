import { useEffect, useRef, useState } from 'react';
import { Dialog, newId } from './Editor';
import { splitFieldNotes } from './core/field-capture';
import { speechEngine, type Dictation } from './platform/dictation';
import { isHouseDeleted } from './house-cleanup';
import { storagePrefix } from './storage-context';
import { saveFieldNotes } from './store';
import type { Check, NoteKind } from './model';

type Row = ReturnType<typeof splitFieldNotes>[number] & {id:string};
export function QuickCapture({ check, checks, onClose, onSaved }: {
  check: Check; checks: Check[]; onClose: () => void; onSaved: () => void;
}) {
  const key = storagePrefix + 'capture.draft.v1/' + encodeURIComponent(check.houseId) + '/' + encodeURIComponent(check.visitId);
  const [draft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; }
  });
  const [text, setText] = useState<string>(typeof draft?.text === 'string' ? draft.text : '');
  const [rows, setRows] = useState<Row[] | undefined>(() => Array.isArray(draft?.rows) ? draft.rows : undefined);
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const engine = useRef<Dictation | undefined>(undefined);
  const original = useRef('');
  const lock = useRef(false);
  const Speech = speechEngine();
  useEffect(() => {
    if (isHouseDeleted(check.houseId)) return;
    try {
      if (text || rows?.length) sessionStorage.setItem(key, JSON.stringify({text, rows}));
      else sessionStorage.removeItem(key);
    } catch { /* Reading and editing remain available for this session. */ }
  }, [key, text, rows, check.houseId]);
  useEffect(() => () => {
    if (engine.current) {
      engine.current.onresult = null; engine.current.onerror = null; engine.current.onend = null;
      engine.current.abort();
    }
  }, []);
  function listen() {
    if (!Speech || engine.current) return;
    const recognition = new Speech();
    recognition.lang = 'zh-CN';
    recognition.interimResults = true;
    recognition.continuous = true;
    original.current = text;
    recognition.onresult = event => {
      const results = Array.from(event.results);
      const final = results.filter(r => r.isFinal).map(r => r[0].transcript).join('');
      setText([original.current, final].filter(Boolean).join('\n'));
      setInterim(results.filter(r => !r.isFinal).map(r => r[0].transcript).join(''));
    };
    recognition.onerror = () => setError('听写中断，可继续编辑已转写内容，或用键盘的语音输入。');
    recognition.onend = () => {engine.current = undefined; setListening(false); setInterim('');};
    setError(''); engine.current = recognition;
    try { recognition.start(); setListening(true); }
    catch {engine.current = undefined; setError('无法启动听写，可使用键盘语音输入。');}
  }
  function update(id: string, patch: Partial<Row>) {
    setRows(current => current?.map(row => row.id === id ? {...row, ...patch} : row));
  }
  async function save() {
    if (!rows?.length || lock.current) return;
    setError(''); lock.current = true; setBusy(true);
    try {
      await saveFieldNotes(check.houseId, check.visitId, rows);
      try { sessionStorage.removeItem(key); } catch { /* Notes are already committed. */ }
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '保存失败，请重试。'); }
    finally {lock.current = false;setBusy(false);}
  }
  return <Dialog title="现场速记" context={check.title} onClose={onClose} busy={busy}><div className="form-stack">
    {!rows ? <>
      <label className="field">现场原话<textarea rows={4} maxLength={16000} value={text} readOnly={listening} onChange={e => setText(e.target.value)}
        placeholder="房东说空调自然损坏他修，物业费每月 180 元租客出。"/></label>
      {Speech ? <><p className="muted">听写使用浏览器的语音服务，声音可能发送给系统服务商。居间只保存你确认的文字。</p>
        <button type="button" className="secondary-button" onClick={listening ? () => engine.current?.stop() : listen}>
          {listening ? '结束听写' : '同意并开始听写'}</button></> : <p className="muted">可点手机键盘的麦克风说话，也可粘贴或输入原话。</p>}
      {listening && <p role="status">正在听写… {interim}</p>}
      <button type="button" className="primary-button" disabled={listening || !text.trim()} onClick={() => {
        const notes = splitFieldNotes(text, checks, check.id);
        if (!notes.length || notes.length > 60) {setError('请保留 1 至 60 条原话后再整理。');return;}
        setError('');setRows(notes.map(note => ({...note,id:newId()})));
      }}>拆分并核对</button>
    </> : <>
      <p>核对每条的分类和检查项，确认后一起保存。</p>
      {rows.map((row,i) => <fieldset className="form-stack capture-row" key={row.id} disabled={busy}>
        <legend>第 {i + 1} 条</legend><label className="field">原话<textarea value={row.body} onChange={e => update(row.id,{body:e.target.value})}/></label>
        <label className="field">记录分类<select value={row.kind} onChange={e => update(row.id,{kind:e.target.value as NoteKind})}>
          <option>现场观察</option><option>对方承诺</option></select></label>
        {row.kind === '对方承诺' && <label className="field">谁说的<input value={row.speaker} onChange={e => update(row.id,{speaker:e.target.value})}/></label>}
        <label className="field">归入检查项<select value={row.checkId} onChange={e => update(row.id,{checkId:e.target.value})}>
          {checks.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
        <button type="button" className="text-button" onClick={() => setRows(rows.filter(r => r.id !== row.id))}>移除此条</button>
      </fieldset>)}
      <button type="button" className="primary-button" disabled={busy || !rows.length || rows.some(row=>!row.body.trim())} onClick={() => void save()}>确认保存 {rows.length} 条</button>
      <button type="button" className="text-button" disabled={busy} onClick={()=>setRows(undefined)}>返回原话</button>
    </>}
    {error && <p role="alert" className="error-message">{error}</p>}
  </div></Dialog>;
}
