import { useEffect, useRef, useState } from 'react';
import { Dialog, Icon, newId } from './Editor';
import { segmentLabel, selectedRange, useContractWrite } from './ContractForms';
import { prepareAnalysis, validateAnalysis, type PreparedAnalysis } from './analysis-grounding';
import { analysisFingerprint, type AnalysisRequest, type Candidate, type SavedAnalysis, type ServiceInfo } from './analysis-model';
import type { ContractVersion, Quote } from './contract-model';
import type { Finding, House } from './model';
import { acceptAnalysisCandidate, beginAnalysis, finishAnalysis } from './store';
import './analysis.css';

const endpoint = '/api/contract-analysis';
type Choices = { segments: string[]; promises: string[]; masks: string };

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

function maskTerms(text: string) {
  return [...new Set(text.split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
}

function readService(value: unknown): ServiceInfo | undefined {
  if (!value || typeof value !== 'object') return;
  const fields = value as Partial<ServiceInfo>;
  if (typeof fields.available !== 'boolean' || !fields.provider?.trim() || !fields.model?.trim() ||
      !fields.retention?.trim() || !fields.policyVersion?.trim() || !fields.policyUrl?.startsWith('https://')) return;
  return fields as ServiceInfo;
}

function SendReview({ house, version, promises, choices, change, onSend, onClose, onDecline }: {
  house: House; version: ContractVersion; promises: Finding[]; choices: Choices; change: (value: Choices) => void;
  onSend: (prepared: PreparedAnalysis, service: ServiceInfo) => void; onClose: () => void; onDecline: () => void;
}) {
  const [prepared, setPrepared] = useState<PreparedAnalysis>();
  const [problem, setProblem] = useState('');
  const [service, setService] = useState<ServiceInfo>();
  const [loading, setLoading] = useState(true);
  const [check, setCheck] = useState(0);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const optionsHeading = useRef<HTMLLegendElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    setLoading(true);
    setService(undefined);
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store', redirect: 'error' });
        if (!response.ok) return;
        const info = readService(await response.json());
        if (current) setService(info);
      } catch { /* The preview and manual review are available offline. */ }
      finally {
        window.clearTimeout(timeout);
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; controller.abort(); window.clearTimeout(timeout); };
  }, [check]);

  useEffect(() => { if (prepared) previewHeading.current?.focus(); }, [prepared]);

  function preview() {
    try {
      const selected = promises.filter(p => choices.promises.includes(p.id));
      if (selected.length !== choices.promises.length) throw new Error('所选承诺有更新，请重新选择。');
      setPrepared(prepareAnalysis(version, selected, maskTerms(choices.masks), choices.segments, house.name));
      setProblem('');
    } catch (error) { setProblem(error instanceof Error ? error.message : '无法生成发送预览，请重新选择材料。'); }
  }

  const material = prepared?.material;
  const previewSegmentIds = prepared?.sources.segmentIds ?? [];
  return <Dialog title="发送前核对" context={house.name + ' · V' + version.number} onClose={onClose}>
    <div className="analysis-review">
      {!material ? <>
        <fieldset className="analysis-options">
          <legend ref={optionsHeading} tabIndex={-1}>选择合同片段</legend>
          {version.segments.map((segment, i) => <label key={segment.id} className="analysis-option">
            <input type="checkbox" checked={choices.segments.includes(segment.id)}
              onChange={() => change({ ...choices, segments: toggle(choices.segments, segment.id) })}/>
            <span><strong>{segmentLabel(version, i)}</strong><span>{segment.text}</span></span>
          </label>)}
        </fieldset>
        {promises.length > 0 && <fieldset className="analysis-options">
          <legend>一同对照的现场承诺（选填）</legend>
          {promises.map(p => <label key={p.id} className="analysis-option">
            <input type="checkbox" checked={choices.promises.includes(p.id)}
              onChange={() => change({ ...choices, promises: toggle(choices.promises, p.id) })}/>
            <span>{p.body}</span>
          </label>)}
        </fieldset>}
        <label className="field">额外遮盖的文字（每行一项）
          <textarea rows={2} value={choices.masks} placeholder="例如姓名、地址、签名中的文字"
            onChange={event => change({ ...choices, masks: event.target.value })}/>
        </label>
        <p className="muted">下一步可逐段检查脱敏后的文字。合同文件、照片和房屋档案留在本机。</p>
        {problem && <p role="alert">{problem}</p>}
        <div className="form-actions">
          <button type="button" className="text-button" onClick={onDecline}>拒绝发送，仅手动核对</button>
          <button type="button" className="primary-button" disabled={!choices.segments.length} onClick={preview}>生成发送预览</button>
        </div>
      </> : <>
        <div><h3 tabIndex={-1} ref={previewHeading}>本次发送内容</h3>
          <p className="muted">{selectedRange(version, previewSegmentIds, material.scope)} · {material.promises.length} 条承诺</p>
        </div>
        <div className="analysis-material" role="group" aria-label="脱敏后的发送内容">
          {material.segments.map((s, i) => <div key={s.id}>
            <small>合同 · {segmentLabel(version, version.segments.findIndex(part => part.id === previewSegmentIds[i]))} · {s.id}</small><p>{s.text}</p>
          </div>)}
          {material.promises.map(p => <div key={p.id}><small>现场承诺 · {p.id}</small><p>{p.text}</p></div>)}
        </div>
        <p className="muted">请检查姓名、住址和签名等细节。需要继续遮盖时，可返回调整并重新预览。</p>
        <section className="analysis-disclosure" aria-label="服务商与数据处理">
          <h3>服务商与数据处理</h3>
          <p>经你确认，服务端会把上面的文字交给模型，用来对照承诺、定位原句和起草待问。请求附带临时编号、核对范围和本次同意的处理说明版本。</p>
          {loading ? <p role="status">正在读取服务处理说明…</p> : service ? <>
            <p><strong>{service.provider}</strong> · {service.model}</p><p>{service.retention}</p>
            <a href={service.policyUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">查看服务商数据政策</a>
          </> : null}
          {!loading && !service?.available && <div><p role="status">{service ?
            '当前环境未启用自动分析服务。可以保留本机材料，继续手动核对。' :
            '未能取得完整的服务商处理与留存说明。当前可继续手动核对。'}</p>
            <button type="button" className="text-button" onClick={() => setCheck(n => n + 1)}>重新检查服务</button>
          </div>}
        </section>
        <div className="form-actions">
          <button type="button" className="text-button" onClick={() => {
            setPrepared(undefined);
            requestAnimationFrame(() => optionsHeading.current?.focus());
          }}>返回调整</button>
          <button type="button" className="secondary-button" onClick={onDecline}>拒绝发送，仅手动核对</button>
          <button type="button" className="primary-button" disabled={!service?.available || loading}
            onClick={() => { if (prepared && service?.available && !loading) onSend(prepared, service); }}>确认发送分析</button>
        </div>
      </>}
    </div>
  </Dialog>;
}

function CandidateItem({ candidate, saved, version, promises, readonly, onChanged, onRead }: {
  candidate: Candidate; saved: SavedAnalysis; version: ContractVersion; promises: Finding[]; readonly: boolean;
  onChanged: () => Promise<void>; onRead: (quote: Quote) => void;
}) {
  const { busy, error, run } = useContractWrite(onChanged);
  const { draft } = candidate;
  const accepted = saved.accepted.find(entry => entry.key === candidate.key);
  const promise = promises.find(p => p.id === draft.promiseId && p.revision === draft.promiseRevision);
  const stale = !!draft.promiseId && !promise;
  const index = version.segments.findIndex(s => s.id === draft.quote?.segmentId);
  return <article className="analysis-candidate" aria-label={'候选 · ' + draft.question}>
    <p className="analysis-candidate-label">{draft.category || draft.comparison} · {draft.attention}</p>
    {promise && <blockquote className="contract-promise"><small>现场承诺</small>{promise.body}</blockquote>}
    {draft.quote && <><blockquote className="contract-citation">{draft.quote.text}</blockquote>
      <div className="contract-source-link"><span>V{version.number} · {segmentLabel(version, index)}</span>
        <button type="button" className="text-button contract-location" onClick={() => onRead(draft.quote!)}><Icon name="pin"/>定位候选原句</button>
      </div></>}
    {!draft.quote && <p className="contract-note">当前材料未找到对应原句。已查范围为{selectedRange(version, saved.segmentIds, saved.scope)}。</p>}
    <h4>{draft.question}</h4>
    {candidate.reason && <p className="analysis-reason">{candidate.reason}</p>}
    {stale && <p className="muted">这条现场承诺已变更。请用最新承诺重新分析。</p>}
    {accepted ? <button type="button" className="text-button" onClick={() => {
      document.getElementById('contract-item-' + accepted.itemId)?.focus();
    }}>查看已保存核对项<Icon name="arrow"/></button> : !readonly && !stale && <button type="button" className="text-button" disabled={busy}
      onClick={() => void run(async () => {
        await acceptAnalysisCandidate(version.houseId, version.id, saved.requestId, candidate.key);
      })}><Icon name="add"/>{busy ? '正在保存…' : '采纳为待处理项'}</button>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

function responseProblem(status: number) {
  if (status === 409) return '服务商的处理说明或请求状态已变更。请重新检查发送预览。';
  if (status === 413) return '所选文字超出服务上限，请减少片段后重试。';
  if (status === 429) return '服务请求较多，请稍后重试。';
  if (status === 503) return '自动分析服务暂不可用，请稍后重试。';
  if (status === 504) return '等待服务响应超时，请稍后重试。';
  return '服务未完成本次分析，请重试或继续手动核对。';
}

export function AnalysisPanel({ house, version, promises, saved, readonly, onRead, onChanged, onManual }: {
  house: House; version: ContractVersion; promises: Finding[]; saved?: SavedAnalysis; readonly: boolean;
  onRead: (quote: Quote) => void; onChanged: () => Promise<void>; onManual: () => void;
}) {
  const [review, setReview] = useState(false);
  const [choices, setChoices] = useState<Choices>(() => ({
    segments: saved?.segmentIds ?? version.segments.map(s => s.id),
    promises: saved?.promises.map(p => p.id).filter(id => promises.some(p => p.id === id)) ?? [],
    masks: saved?.maskTerms?.join('\n') ?? '',
  }));
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const flight = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; flight.current?.abort(); };
  }, []);
  useEffect(() => { if (readonly) { flight.current?.abort(); setReview(false); } }, [readonly]);

  function prepare() {
    if (readonly || flight.current) return;
    setChoices(previous => ({ ...previous, promises: previous.promises.filter(id => promises.some(p => p.id === id)) }));
    setReview(true);
  }

  async function send(prepared: PreparedAnalysis, service: ServiceInfo) {
    if (readonly || flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    const { signal } = controller;
    const attemptId = newId();
    let requestId: string | undefined;
    let completed = false;
    let timedOut = false;
    setReview(false);
    setRunning(true);
    setMessage('');
    setInterrupted(false);
    const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
    try {
      const fingerprint = await analysisFingerprint(prepared.material, prepared.sources, service.policyVersion);
      signal.throwIfAborted();
      requestId = await beginAnalysis(prepared.sources, fingerprint, attemptId, maskTerms(choices.masks));
      signal.throwIfAborted();
      const body: AnalysisRequest = { ...prepared.material, requestId, confirmed: true, policyVersion: service.policyVersion };
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        signal, cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error(responseProblem(response.status));
      const result = validateAnalysis(prepared, requestId, await response.json());
      signal.throwIfAborted();
      await finishAnalysis(prepared.sources, requestId, attemptId, result);
      completed = true;
    } catch (error) {
      const reason = timedOut ? '等待服务响应超时。' : signal.aborted ? '已停止等待此次分析。' :
        error instanceof Error && ['Error', 'SourceChangedError', 'ReadOnlyError', 'ConflictError'].includes(error.name) ?
          error.message : '未能完成请求，请检查网络和本机存储。';
      let detail = reason;
      if (requestId) {
        try { await finishAnalysis(prepared.sources, requestId, attemptId, null); }
        catch { detail += ' 本机未能记录此次中断。'; }
      }
      if (mounted.current) { setInterrupted(true); setMessage(detail); }
    } finally {
      window.clearTimeout(timer);
      if (mounted.current) {
        try { await onChanged(); }
        catch { if (mounted.current && completed) setMessage('分析已保存到本机。请刷新页面查看结果。'); }
      }
      if (flight.current === controller) flight.current = null;
      if (mounted.current) setRunning(false);
    }
  }

  const failed = interrupted || (saved && saved.status !== 'ready');
  if (readonly && !saved) return null;
  return <section className="analysis-panel" aria-label="可选自动分析">
    <div className="analysis-heading">
      <div><h2>可选自动分析</h2>
        <p className="muted" role="status">{running ? '分析中，仍可查看原文和手动核对。' :
          failed ? '分析未完成。原文和已保存的核对项仍可查看。' :
          saved?.status === 'ready' ? '候选需逐项核对。采纳后可加入清单并记录核实依据。' : '当前为手动核对。也可以选择片段，让模型起草待问。'}</p>
      </div>
      {!readonly && (running ? <button type="button" className="secondary-button" onClick={() => flight.current?.abort()}>取消分析</button> :
        <button type="button" className="secondary-button" onClick={prepare}>{failed || saved?.status === 'ready' ? '重新分析' : '准备自动分析'}<Icon name="arrow"/></button>)}
    </div>
    {message && <p className="analysis-feedback" role="status">{message}</p>}
    {failed && !running && !readonly && <button type="button" className="text-button" onClick={onManual}>先手动核对</button>}
    {!running && saved?.status === 'ready' && <div className="analysis-results">
      <p className="muted">本次分析范围 · {selectedRange(version, saved.segmentIds, saved.scope)} · {saved.promises.length} 条承诺</p>
      {saved.candidates.length ? <h3>待核对的候选（{saved.candidates.length}）</h3> :
        <p>本次没有可供采纳的候选项。可以继续逐段查看原文。</p>}
      {saved.candidates.map(candidate => <CandidateItem key={saved.requestId + candidate.key} candidate={candidate} saved={saved}
        version={version} promises={promises} readonly={readonly} onChanged={onChanged} onRead={onRead}/>)}
      {saved.rejected > 0 && <div className="contract-note">
        <p>有 {saved.rejected} 项未通过来源或内容校验，请手动核对。</p>
        {!readonly && <button className="text-button" type="button" onClick={onManual}>手动选取原句</button>}
      </div>}
    </div>}
    {review && !readonly && <SendReview house={house} version={version} promises={promises} choices={choices} change={setChoices}
      onClose={() => setReview(false)} onDecline={() => {
        setReview(false);
        setMessage('已选择手动核对，本次内容未发送。');
      }} onSend={(prepared, service) => void send(prepared, service)}/>}
  </section>;
}
