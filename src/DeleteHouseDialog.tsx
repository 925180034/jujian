import { useEffect, useRef, useState } from 'react';
import { Dialog } from './Editor';
import type { House } from './model';
import { deleteHouse, getHouseDeletionSummary, type HouseDeletionSummary } from './store';

const categories = [
  ['visits', '到访', '次'], ['checks', '检查项', '项'], ['findings', '观察与承诺', '条'],
  ['photos', '现场照片', '张'], ['contracts', '合同版本', '份'], ['segments', '合同原文', '段'],
  ['analyses', '分析记录', '条'], ['contractItems', '合同核对项', '项'], ['todos', '复看待办', '项'],
] as const;

export function DeleteHouseDialog({ house, onClose, onDeleted }: {
  house: House; onClose: () => void; onDeleted: (id: string) => void;
}) {
  const [summary, setSummary] = useState<HouseDeletionSummary>();
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [retryDelete, setRetryDelete] = useState(false);
  const lock = useRef(false);

  async function readSummary(changed = false) {
    setSummary(undefined);
    setLoading(true);
    setRetryDelete(false);
    setError('');
    try {
      setSummary(await getHouseDeletionSummary(house.id));
      if (changed) setError('这套房的资料已有更新，请查看最新范围并重新确认。');
    } catch {
      setError('无法读取删除范围，请重试。');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void readSummary(); }, [house.id]);

  async function confirm() {
    if (!summary || lock.current) return;
    lock.current = true;
    setDeleting(true);
    setError('');
    try {
      await deleteHouse(house.id, summary);
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'SourceChangedError') await readSummary(true);
      else {
        setError('删除失败，本次操作未完成。请重试。');
        setRetryDelete(true);
      }
      return;
    } finally {
      lock.current = false;
      setDeleting(false);
    }
    onDeleted(house.id);
  }

  return <Dialog title={'删除「' + house.name + '」？'} busy={deleting} onClose={onClose}>
    <div className="form-stack">
      <p>永久删除后，这套房的本机资料将无法恢复。</p>
      {summary && <dl className="deletion-counts" aria-label="将删除的资料">
        {categories.map(([key, label, unit]) => <div key={key}><dt>{label}</dt><dd>{summary[key]} {unit}</dd></div>)}
        {summary.handoverEntries > 0 && <div><dt>入住与退租留档</dt><dd>{summary.handoverEntries} 条</dd></div>}
        {summary.rentalPlans > 0 && <div><dt>租房计划及阶段清单</dt><dd>1 份</dd></div>}
        {summary.layouts > 0 && <div><dt>空间布置方案</dt><dd>{summary.layouts} 份</dd></div>}
      </dl>}
      {loading && <p role="status">正在统计这套房的资料…</p>}
      <p className="muted">草稿、沟通答复和核实依据也会一并清除。若要保留资料，可在离场回顾选择「放弃此房」。</p>
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions">
        <button type="button" className="secondary-button" data-initial-focus disabled={deleting} onClick={onClose}>取消</button>
        {summary ? <button type="button" className="danger-button" disabled={deleting} onClick={() => void confirm()}>
          {deleting ? '正在删除…' : retryDelete ? '重试删除' : '确认永久删除'}
        </button> : !loading && <button type="button" className="secondary-button" onClick={() => void readSummary()}>重试读取</button>}
      </div>
    </div>
  </Dialog>;
}
