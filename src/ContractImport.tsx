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
  const [mode, setMode] = useState<'paste' | 'pdf'>('paste');
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'excerpt' | 'full'>('excerpt');
  const [pdf, setPdf] = useState<ContractInput>();
  const [previewIndex, setPreviewIndex] = useState(0);
  const [filename, setFilename] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState('');
  const [readError, setReadError] = useState('');
  const [partialAccepted, setPartialAccepted] = useState(false);
  const read = useRef<AbortController | undefined>(undefined);
  const active = useRef(false);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const paste = useMemo(() => pasteContract(text, scope), [text, scope]);
  const material = mode === 'paste' ? paste : pdf;
  const canSubmit = !!material?.segments.length && (material.scope !== 'partial' || partialAccepted);
  const locked = busy || saved;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      read.current?.abort();
    };
  }, []);

  function clearPdf() {
    read.current?.abort();
    setPdf(undefined);
    setPreviewIndex(0);
    setFilename('');
    setProgress('');
    setReadError('');
    setPartialAccepted(false);
  }

  function changeMode(next: 'paste' | 'pdf') {
    if (next === mode) return;
    clearPdf();
    setSaveError('');
    setMode(next);
  }

  async function readFile(file: File) {
    clearPdf();
    setSaveError('');
    setFilename(file.name);
    if (file.type.startsWith('image/')) {
      setReadError('照片需要先转成文字。请粘贴相关条款，或选择可提取文字的 PDF。');
      return;
    }
    const controller = new AbortController();
    read.current = controller;
    setProgress('正在打开 PDF…');
    try {
      const { readLocalPdf } = await import('./pdf-browser');
      const result = await readLocalPdf(file, controller.signal, (page, total) => {
        if (!controller.signal.aborted) setProgress(`正在读取第 ${page} 页，共 ${total} 页…`);
      });
      if (!controller.signal.aborted) setPdf(result);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setReadError(cause instanceof Error && /^(文件已加密|PDF 格式)/.test(cause.message) ? cause.message :
        '本机无法读取此文件。请重新选择文字 PDF，或粘贴相关条款。');
    } finally {
      if (!controller.signal.aborted) setProgress('');
    }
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
        <button type="button" aria-pressed={mode === 'paste'} disabled={locked} onClick={() => changeMode('paste')}>粘贴条款</button>
        <button type="button" aria-pressed={mode === 'pdf'} disabled={locked} onClick={() => changeMode('pdf')}>选择 PDF</button>
      </div>
      {mode === 'paste' ? <>
        <label className="field">合同原文<textarea rows={6} value={text} disabled={locked}
          placeholder="粘贴要核对的条款，每段单独一行。" onChange={event => setText(event.target.value)}/></label>
        <label className="field">核对范围<select value={scope} disabled={locked} onChange={event => setScope(event.target.value === 'full' ? 'full' : 'excerpt')}>
          <option value="excerpt">节选</option><option value="full">全文</option>
        </select></label>
        {!!paste.segments.length && <p className="muted">已粘贴 {paste.segments.length} 段条款</p>}
      </> : <>
        <div className="contract-file">
          <input ref={fileInput} type="file" hidden aria-label="选择 PDF 文件" accept=".pdf,application/pdf" disabled={locked}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void readFile(file);
            }}/>
          <button type="button" className="secondary-button" disabled={locked}
            aria-describedby={filename ? versionId + '-filename' : undefined} onClick={() => fileInput.current?.click()}>
            {filename ? '重新选择 PDF 文件' : '选择 PDF 文件'}
          </button>
          {filename && <span id={versionId + '-filename'} className="muted">{filename}</span>}
        </div>
        {progress && <div className="inline-actions"><p role="status">{progress}</p>
          <button type="button" className="text-button" onClick={clearPdf}>取消读取</button></div>}
        {readError && <p className="error-message" role="alert">{readError}</p>}
        {pdf && <div className="form-stack" aria-label="PDF 提取结果">
          <p role="status">{pdf.segments.length
            ? '已读取第 ' + pdf.segments.map(segment => segment.page).join('、') + ' 页'
            : '没有读到可核对的文字'}（共 {pdf.pageCount} 页）</p>
          {!!pdf.segments.length && <>
            <label className="field">预览页码<select value={previewIndex} onChange={event => setPreviewIndex(Number(event.target.value))}>
              {pdf.segments.map((segment, index) => <option value={index} key={segment.id}>第 {segment.page} 页</option>)}
            </select></label>
            <label className="field">提取的原文<textarea readOnly rows={4} value={pdf.segments[previewIndex].text}/></label>
            <p className="muted">对照原件检查是否缺字、漏行。有遗漏时，可以改为粘贴相关条款。</p>
            {pdf.scope !== 'partial' && <label className="field">核对范围<select value={pdf.scope} disabled={locked}
              onChange={event => setPdf({ ...pdf, scope: event.target.value === 'full' ? 'full' : 'excerpt' })}>
              <option value="excerpt">节选</option><option value="full">全文（已确认正文完整）</option>
            </select></label>}
          </>}
          {!!pdf.failedPages?.length && <>
            <ul>{pdf.failedPages.map(failure => <li key={failure.page}>第 {failure.page} 页无法读取。{failure.reason}</li>)}</ul>
            {!!pdf.segments.length && <label><input type="checkbox" checked={partialAccepted} disabled={locked}
              onChange={event => setPartialAccepted(event.target.checked)}/> 仅核对已读取的页面</label>}
          </>}
        </div>}
        {(readError || !!pdf?.failedPages?.length) && <button type="button" className="secondary-button" disabled={locked}
          onClick={() => changeMode('paste')}>改为粘贴相关条款</button>}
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
