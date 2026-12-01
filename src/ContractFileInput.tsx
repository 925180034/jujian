import { useEffect, useId, useRef, useState } from 'react';
import { docxMime, wordWarningLabels, type ContractInput, type ContractSegment } from './contract-model';
import { segmentLabel } from './contract-scope';
import { OriginalContract } from './OriginalContract';
import { ScanTranscript } from './ScanTranscript';
import { OfflineResourceHint } from './OfflineTools';
import { ensureOfflineResource } from './offline-client';
import { checkImageFile } from './archive-files';

export type FileSource = Exclude<ContractInput['source'], 'paste'>;
const options = {
  pdf: { label: 'PDF 文件', accept: 'application/pdf,.pdf' },
  docx: { label: 'Word 文件', accept: '.docx,' + docxMime },
  image: { label: '合同图片', accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp' },
};

export function ContractFileInput({ source, material, onChange, locked, setEditing, onPaste }: {
  source: FileSource; material?: ContractInput; onChange: (input?: ContractInput) => void;
  locked: boolean; setEditing: (value: boolean) => void; onPaste: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [previewIndex, setPreviewIndex] = useState(0);
  const [editPage, setEditPage] = useState<number>();
  const read = useRef<AbortController | undefined>(undefined);
  const filenameId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const { label, accept } = options[source];
  useEffect(() => () => read.current?.abort(), []);

  function edit(page?: number) { setEditPage(page); setEditing(page !== undefined); }
  function clear() {
    read.current?.abort();
    onChange();
    edit();
    setFile(undefined);
    setProgress('');
    setPreviewIndex(0);
    setError('');
  }
  async function select(file: File) {
    clear();
    const controller = new AbortController();
    read.current = controller;
    setFile(file);
    setProgress('正在本机读取文件…');
    try {
      if (!file.size || file.size > 40 * 1024 * 1024) throw new Error('请选择非空且不超过 40 MiB 的原件。');
      let input: ContractInput;
      if (source === 'image') {
        await checkImageFile(file);
        input = { source, originalFile: file, filename: file.name, pageCount: 1, scope: 'excerpt', segments: [] };
      } else if (source === 'docx') {
        await ensureOfflineResource('docx');
        input = await (await import('./docx-reader')).readWord(file, controller.signal);
      } else {
        await ensureOfflineResource('pdf');
        input = await (await import('./pdf-browser')).readLocalPdf(file, controller.signal, (page, total) => {
          if (!controller.signal.aborted) setProgress(`正在读取第 ${page} 页，共 ${total} 页…`);
        });
      }
      if (!controller.signal.aborted) {
        onChange(input);
        if (source === 'image') edit(1);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        const message = cause instanceof Error ? cause.message : '';
        setError(/[\u4e00-\u9fff]/.test(message) ? message : '本机无法读取该文件，请检查格式，或粘贴条款。');
      }
    } finally { if (!controller.signal.aborted) setProgress(''); }
  }

  function apply(segment: ContractSegment) {
    if (!material) return;
    const segments = [...material.segments.filter(s => s.page !== segment.page), segment].sort((a, b) => a.page! - b.page!);
    const failedPages = material.failedPages?.filter(f => f.page !== segment.page);
    onChange({ ...material, segments, failedPages, scope: failedPages?.length ? 'partial' : 'excerpt' });
    setPreviewIndex(segments.indexOf(segment));
    edit();
  }
  const segment = material?.segments[previewIndex];
  return <>
    {source !== 'image' && <OfflineResourceHint group={source}/>}
    <div className="contract-file">
      <input ref={fileInput} type="file" hidden aria-label={'选择' + (source === 'image' ? '' : ' ') + label} accept={accept}
        disabled={locked} onChange={e => {
          const selected = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (selected) void select(selected);
        }}/>
      <button type="button" className="secondary-button" disabled={locked} aria-describedby={file ? filenameId : undefined} onClick={() => fileInput.current?.click()}>
        {file ? '重新选择' : '选择'}{source === 'image' ? '' : ' '}{label}
      </button>
      {file && <span id={filenameId} className="muted">{file.name}</span>}
    </div>
    {source === 'docx' && <p className="muted">选择 .docx 文件。旧版 .doc 可先另存为 .docx，再导入。</p>}
    {source === 'image' && <p className="muted">每次选择一页纸质合同照片，支持 JPG、PNG 和 WebP。多页原件可作为扫描 PDF 导入。</p>}
    {progress && <div className="inline-actions"><p role="status">{progress}</p>
      <button type="button" className="text-button" onClick={clear}>取消读取</button></div>}
    {error && <p role="alert" className="error-message">{error}</p>}
    {material && <div className="form-stack" aria-label={label + '提取结果'}>
      {material.originalFile && <OriginalContract file={material.originalFile} name={material.filename ?? '合同原件'}/>}
      {material.source === 'docx' ? <>
        <p role="status">Word 正文和表格已读取 {material.segments.length} 段，按文档结构定位。</p>
        {material.wordWarnings?.map(w => <p className="muted" key={w}>{wordWarningLabels[w]}</p>)}
      </> : material.source === 'pdf' && <p role="status">{material.segments.length ? '已读取第 ' + material.segments.map(s => s.page).join('、') + ' 页' :
        '没有读到可核对的文字'}（共 {material.pageCount} 页）</p>}
      {segment && editPage === undefined && <>
        <label className="field">{source === 'docx' ? '预览段落' : '预览页码'}<select value={previewIndex} onChange={e => setPreviewIndex(Number(e.target.value))}>
          {material.segments.map((s, i) => <option key={s.id} value={i}>{segmentLabel(material, i)}</option>)}
        </select></label>
        <label className="field">提取的原文<textarea readOnly rows={4} value={segment.text}/></label>
        {segment.transcription && <button type="button" className="text-button" disabled={locked} onClick={() => edit(segment.page)}>重新校对此页</button>}
        {material.scope !== 'partial' && <label className="field">核对范围<select value={material.scope} disabled={locked}
          onChange={e => onChange({ ...material, scope: e.target.value === 'full' ? 'full' : 'excerpt' })}>
          <option value="excerpt">节选</option><option value="full">全文（已确认正文完整）</option>
        </select></label>}
      </>}
      {!!material.failedPages?.length && <ul>{material.failedPages.map(f => <li key={f.page}>第 {f.page} 页无法读取。{f.reason}
        {editPage === undefined && <button type="button" className="text-button" disabled={locked} onClick={() => edit(f.page)}>校对第 {f.page} 页扫描图像</button>}
      </li>)}</ul>}
      {source === 'image' && !material.segments.length && editPage === undefined &&
        <button type="button" className="text-button" disabled={locked} onClick={() => edit(1)}>校对图片文字</button>}
      {editPage !== undefined && <ScanTranscript key={editPage} material={material} page={editPage} locked={locked} onApply={apply} onCancel={() => edit()}/>}
    </div>}
    {(error || material?.scope === 'partial' || material && !material.segments.length) &&
      <button type="button" className="secondary-button" disabled={locked} onClick={onPaste}>改为粘贴相关条款</button>}
  </>;
}
