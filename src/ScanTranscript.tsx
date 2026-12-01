import { useEffect, useRef, useState } from 'react';
import { ensureOfflineResource } from './offline-client';
import { OfflineResourceHint } from './OfflineTools';
import { useObjectUrl } from './OriginalContract';
import type { ContractInput, ContractSegment } from './contract-model';

export function ScanTranscript({ material, page, locked, onApply, onCancel }: {
  material: ContractInput; page: number; locked: boolean;
  onApply: (segment: ContractSegment) => void; onCancel: () => void;
}) {
  const [image, setImage] = useState<Blob>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const previous = material.segments.find(segment => segment.page === page);
  const [text, setText] = useState(previous?.text ?? '');
  const [method, setMethod] = useState<'ocr' | 'manual'>(previous?.transcription ?? 'manual');
  const [ack, setAck] = useState(false);
  const reading = useRef<AbortController | undefined>(undefined);
  const url = useObjectUrl(image);
  const file = material.originalFile!;
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    if (material.source === 'image') setImage(file);
    else {
      setProgress('正在生成扫描页预览…');
      void import('./pdf-browser').then(pdf => pdf.renderScanPage(file, page, controller.signal)).then(blob => {
        if (!controller.signal.aborted) setImage(blob);
      }).catch(() => {
        if (!controller.signal.aborted) setError('此页无法生成预览，可下载原件逐字核对。');
      }).finally(() => { if (!controller.signal.aborted) setProgress(''); });
    }
    return () => { controller.abort(); reading.current?.abort(); };
  }, [file, material.source, page]);

  async function recognize() {
    if (!image || progress || locked) return;
    const controller = new AbortController();
    reading.current = controller;
    setProgress('正在准备本机简体中文识别…');
    setAck(false);
    setError('');
    try {
      await ensureOfflineResource('ocr');
      controller.signal.throwIfAborted();
      const { recognizePage } = await import('./ocr-browser');
      const result = await recognizePage(image, controller.signal, percent => setProgress('本机识别 ' + percent + '%'));
      controller.signal.throwIfAborted();
      if (result) { setText(result); setMethod('ocr'); }
      else setError('这页未识别出文字，可对照原件逐字录入。');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '本机识别未完成，可手动录入。');
    } finally {
      if (!controller.signal.aborted) setProgress('');
    }
  }

  return <section className="form-stack scan-transcript" aria-label={'校对第 ' + page + ' 页'}>
    <strong>校对第 {page} 页</strong>
    {url && <img className="scan-original" src={url} alt={'所选合同原件第 ' + page + ' 页'}/>}
    <p className="muted">可对照原件手动录入，或用本机简体中文 OCR 起草。请逐字检查金额、日期和否定词。</p>
    <OfflineResourceHint group="ocr"/>
    <button type="button" className="secondary-button" disabled={!image || !!progress || locked} onClick={() => void recognize()}>
      {text ? '用本机 OCR 重新识别此页' : '在本机识别此页文字'}
    </button>
    {progress && <p role="status">{progress}</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    <label className="field">校对文字<textarea rows={5} value={text} disabled={!!progress || locked}
      onChange={e => { setText(e.target.value); setAck(false); }}/></label>
    <label><input type="checkbox" disabled={!!progress || locked || !text.trim()} checked={ack} onChange={e => setAck(e.target.checked)}/> 已逐字对照第 {page} 页原件</label>
    <div className="inline-actions">
      <button type="button" className="secondary-button" disabled={locked || !ack || !text.trim() || !!progress}
        onClick={() => onApply({ id: 'page-' + page, page, text, transcription: method, reviewed: true })}>采用本页校对文字</button>
      <button type="button" className="text-button" disabled={locked} onClick={onCancel}>取消本页校对</button>
    </div>
  </section>;
}
