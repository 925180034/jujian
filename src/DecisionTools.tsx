import { useState } from 'react';
import { Dialog } from './Editor';
import { amountFields, monthlyEstimate, tariffs, type DecisionCosts, type DecisionFacts } from './decision-model';
import { stageOf } from './rental-journey';
import { loadRoomLayoutHouse, saveDecisionCosts } from './store';
import type { House } from './model';

export function costLabel(costs?: DecisionCosts) {
  const {known, complete, total} = monthlyEstimate(costs);
  if (!known) return '月支出待补';
  return (complete ? '预计月支出 ' : '已知月支出 ') + '¥' + total.toLocaleString('zh-CN', {maximumFractionDigits: 2});
}

export function CostsForm({house, facts, onClose, onSaved}: {house: House; facts?: DecisionFacts; onClose: () => void; onSaved: () => Promise<void>}) {
  const [initial, setInitial] = useState(house.decisionCosts);
  const [conflict, setConflict] = useState(false);
  const [costs, setCosts] = useState<DecisionCosts>(initial ?? {});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const estimate = monthlyEstimate(costs);
  const hints = (facts?.suggestions ?? []).filter(hint => costs[hint.key] === undefined);
  function set(key: keyof DecisionCosts, value: string | number) {
    const next = {...costs, [key]: value};
    if (value === '') delete next[key];
    setCosts(next);
  }
  return <Dialog title="每月实际支出估算" context={house.name} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (busy || conflict) return;
      setBusy(true);
      setError('');
      try {
        await saveDecisionCosts(house.id, costs, initial);
        await onSaved();
        onClose();
      } catch (cause) {
        setConflict(cause instanceof Error && cause.name === 'ConflictError');
        setError(cause instanceof Error ? cause.message : '本机保存失败，请重试。');
      } finally { setBusy(false); }
    }}>
      <p>按这套房的报价和预计用量填写。未知留空，已包含在租金中的费用填 0。</p>
      {hints.length > 0 && <section className="cost-suggestions"><h3>现场记录里的报价</h3>
        {hints.map(hint => <p key={hint.key}>{hint.source} <button className="text-button" type="button" onClick={() => set(hint.key, hint.value)}>填入{amountFields[hint.key]}</button></p>)}</section>}
      <div className="cost-fields">{(Object.keys(amountFields) as (keyof typeof amountFields)[]).map(key =>
        <label className="field" key={key}>{amountFields[key]}<input type="number" inputMode="decimal" min="0" max="1000000" step="any"
          value={costs[key] ?? ''} onChange={event => set(key, event.target.value === '' ? '' : Number(event.target.value))}/></label>)}
        {(['waterTariff','powerTariff'] as const).map(key => <label className="field" key={key}>{key === 'waterTariff' ? '水费计价类型' : '电费计价类型'}
          <select value={costs[key] || ''} onChange={e => set(key, e.target.value)}><option value="">待确认</option>{tariffs.map(t => <option key={t}>{t}</option>)}</select></label>)}</div>
      <p aria-live="polite"><strong>{costLabel(costs)}</strong>{!estimate.complete && ' · 待补：' + estimate.missing.join('、')}</p>
      {error && <p role="alert" className="error-message">{error}</p>}
      {conflict && <button className="secondary-button" type="button" onClick={async () => {
        try {
          const latest = (await loadRoomLayoutHouse(house.id)).decisionCosts;
          setInitial(latest);
          setCosts(latest ?? {});
          setConflict(false);
          setError('');
        } catch { setError('读取最新报价失败，请重试。'); }
      }}>载入已保存的报价重新编辑</button>}
      <button type="submit" className="primary-button" disabled={busy || conflict}>保存房屋费用</button></form></Dialog>;
}

export function Comparison({houses, facts, onClose}: {houses: House[]; facts: Record<string, DecisionFacts>; onClose: () => void}) {
  const [showArchived, setShowArchived] = useState(false);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const selected = houses.filter(h => showArchived || stageOf(h) !== '已放弃');
  const complete = selected.filter(h => monthlyEstimate(h.decisionCosts).complete)
    .sort((a,b) => monthlyEstimate(a.decisionCosts).total - monthlyEstimate(b.decisionCosts).total);
  const lowest = complete.filter(h => monthlyEstimate(h.decisionCosts).total === monthlyEstimate(complete[0]?.decisionCosts).total);
  const revisit = selected.filter(h => stageOf(h) === '待复看').sort((a,b) =>
    (a.revisitAt || '9999').localeCompare(b.revisitAt || '9999'));
  const left = selected.find(h => h.id === leftId) ?? selected[0];
  const right = selected.find(h => h.id === rightId && h.id !== left?.id) ?? selected.find(h => h.id !== left?.id);
  const pair = [left, right].filter((h): h is House => !!h);
  const candidates = complete.filter(h => ['看房中', '待复看'].includes(stageOf(h)) && facts[h.id]?.checked > 0 &&
    !facts[h.id].defects.length && !facts[h.id].priority);
  const columns = pair.map(house => {
    const record = facts[house.id];
    const costs = house.decisionCosts;
    let priority = '摘要待加载';
    if (record) {
      priority = '尚未导入合同';
      if (record.hasContract) priority = record.reviewed ? record.priority + ' 项' : '暂无核对记录';
    }
    return {
      house,
      values: [stageOf(house), costLabel(costs), monthlyEstimate(costs).missing.join('、') || '已填齐',
        costs?.waterTariff || '待确认', costs?.powerTariff || '待确认',
        record ? record.unwritten + ' 项' : '摘要待加载', priority,
        record ? record.defects.join('、') || '尚无标记' : '摘要待加载',
        record?.preview ? record.previewKind + ' · ' + record.preview : '暂无记录'],
    };
  });
  const labels = ['租房进度', '月支出', '费用待补', '水费计价', '电费计价', '待书面落实', '重点待核实', '现场硬伤', '原话与待问'];
  return <Dialog title="房源对比" onClose={onClose}><div className="form-stack">
    {houses.some(h => stageOf(h) === '已放弃') && <label><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)}/> 包含已放弃房源</label>}
    {complete.length >= 2 && <p><strong>费用已填齐的 {complete.length} 套中，月支出最低</strong><br/>{lowest.map(h => h.name).join('、')} · {costLabel(lowest[0].decisionCosts)}</p>}
    {revisit.length > 0 && <p><strong>{revisit[0].revisitAt ? '优先查看已有预约' : '已安排复看'}</strong><br/>{revisit[0].name}{revisit[0].revisitAt && ' · ' + revisit[0].revisitAt.replace('T',' ')}</p>}
    {!revisit.length && candidates.length >= 2 && <p><strong>可先复看 · {candidates[0].name}</strong><br/>已做现场检查、费用齐全且尚无硬伤或重点待核实标记的房源中，这套预计月支出最低。</p>}
    {!selected.length ? <p>当前没有可比较的房源。</p> : <>
      <div className="cost-fields">{pair.map((h,i) => <label key={i} className="field">{i===0 ? '第一套房源' : '第二套房源'}
        <select value={h.id} onChange={e => i === 0 ? setLeftId(e.target.value) : setRightId(e.target.value)}>
          {selected.filter(other => i === 0 || other.id !== left?.id).map(other => <option value={other.id} key={other.id}>{other.name}</option>)}
        </select></label>)}</div>
      <table className="comparison-table"><thead><tr><th scope="col">对比项</th>{pair.map(h => <th scope="col" key={h.id}>{h.name}</th>)}</tr></thead>
      <tbody>{labels.map((label,index) => <tr key={label}><th scope="row">{label}</th>{columns.map(column => <td key={column.house.id}>{column.values[index]}</td>)}</tr>)}</tbody></table>
    </>}</div></Dialog>;
}

export function DefectField({current, busy, onSave}: { current?: string; busy:boolean; onSave:(text:string)=>void }) {
  const [text,setText] = useState(current ?? '');
  return <details className="decision-guide"><summary>{current ? '已标记硬伤 · '+current : '标记影响选房的硬伤'}</summary>
    <form className="form-stack" onSubmit={e => {e.preventDefault(); if(text.trim()) onSave(text.trim());}}>
      <label className="field">硬伤说明<input maxLength={160} value={text} placeholder="例如，卧室关窗后仍有持续车流声" onChange={e=>setText(e.target.value)}/></label>
      <div className="inline-actions"><button className="secondary-button" disabled={busy || !text.trim()}>保存硬伤</button>
      {current && <button type="button" className="text-button" disabled={busy} onClick={()=>onSave('')}>记录为已解决</button>}</div>
    </form></details>;
}
