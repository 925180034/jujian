import { ContractFileInput } from './ContractFileInput';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { newId } from './drafts';
import { pasteContract } from './contract-input';
import type { ContractInput } from './contract-model';
import { createContract } from './store';

interface ImportProps {
  houseId: string;
  onImported: (versionId: string) => Promise<void>;
  onCancel?: () => void;
}

export function ContractImport(props: ImportProps) {
  return <ImportForm key={props.houseId} {...props}/>;
}

function ImportForm({ houseId, onImported, onCancel }: ImportProps) {
  const [versionId] = useState(newId);
  const [mode, setMode] = useState<ContractInput['source']>('paste');
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'excerpt' | 'full'>('excerpt');
  const [file, setFile] = useState<ContractInput>();
  const [editingPage, setEditingPage] = useState(false);
  const [partialAccepted, setPartialAccepted] = useState(false);
  const active = useRef(false);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const paste = useMemo(() => pasteContract(text, scope), [text, scope]);
  const material = mode === 'paste' ? paste : file;
  const canSubmit = !editingPage && !!material?.segments.length && (material.scope !== 'partial' || partialAccepted);
  const locked = busy || saved;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  function changeMode(next: ContractInput['source']) {
    if (next === mode) return;
    setFile(undefined);
    setEditingPage(false);
    setPartialAccepted(false);
    setSaveError('');
    setMode(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!material || !canSubmit || saving.current) return;
    saving.current = true;
    setBusy(true);
    setSaveError('');
    let committed = saved;
    try {
      if (!committed) {
        await createContract(houseId, versionId, material);
        committed = true;
      }
      if (!active.current) return;
      setSaved(true);
      await onImported(versionId);
    } catch {
      if (active.current) setSaveError(committed ? '合同已保存到本机，打开版本失败。请重试。' : '本机保存失败，已保留当前内容。请重试。');
    } finally {
      saving.current = false;
      if (active.current) setBusy(false);
    }
  }

  return <section className="check-detail contract-import" aria-label="导入合同">
    <h2>导入合同</h2>
    <p>原文仅保存在当前设备。导入后可以逐条选句，记录想问的问题。</p>
    <form className="form-stack" onSubmit={submit}>
      <div className="segmented" role="group" aria-label="导入方式">
        {([['paste', '粘贴条款'], ['pdf', '选择 PDF'], ['docx', '选择 Word'], ['image', '纸质或图片']] as const).map(([key, label]) =>
          <button type="button" key={key} aria-pressed={mode === key} disabled={locked} onClick={() => changeMode(key)}>{label}</button>)}
      </div>
      {mode === 'paste' ? <>
        <label className="field">合同原文<textarea rows={6} value={text} disabled={locked}
          placeholder="粘贴要核对的条款，每段单独一行。" onChange={event => setText(event.target.value)}/></label>
        <label className="field">核对范围<select value={scope} disabled={locked} onChange={event => setScope(event.target.value === 'full' ? 'full' : 'excerpt')}>
          <option value="excerpt">节选</option><option value="full">全文</option>
        </select></label>
        {!!paste.segments.length && <p className="muted">已粘贴 {paste.segments.length} 段条款</p>}
      </> : <>
        <ContractFileInput key={mode} source={mode} material={file} locked={locked} setEditing={setEditingPage}
          onPaste={() => changeMode('paste')} onChange={value => { setFile(value); setPartialAccepted(false); setSaveError(''); }}/>
        {file?.scope === 'partial' && !!file.segments.length && !editingPage && <label><input type="checkbox" checked={partialAccepted} disabled={locked}
          onChange={event => setPartialAccepted(event.target.checked)}/> {file.source === 'docx' ? '仅核对已读取的正文与表格段落' : '仅核对已读取的页面'}</label>}
      </>}
      {saveError && <p className="error-message" role="alert">{saveError}</p>}
      <div className="form-actions">
        {onCancel && <button type="button" className="text-button" onClick={onCancel} disabled={busy}>取消</button>}
        <button className="primary-button" type="submit" disabled={busy || !canSubmit}>
          {busy ? '正在保存…' : saveError ? '重试' : '开始手动核对'}
        </button>
      </div>
    </form>
  </section>;
}
