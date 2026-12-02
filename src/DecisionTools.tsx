import { riskBookSummary } from './core/risk-book';
import { useEffect, useState } from 'react';
import { Dialog } from './Editor';
import { amountFields, leaseFields, leaseProjection, monthlyEstimate, penaltyUnits, rentSchedule, tariffs, utilityDifference,
  type CostEstimate, type DecisionCosts, type DecisionFacts } from './decision-model';
import { readDecisionFacts } from './decision-store';
import { stageOf } from './rental-journey';
import { loadRoomLayoutHouse, saveDecisionCosts } from './store';
import type { House } from './model';

const money = (value: number) => '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
function billLabel(bill: CostEstimate) {
  if (bill.complete) return money(bill.total);
  return (bill.known ? '已知 ' + money(bill.total) + ' · ' : '') + '待补' + bill.missing.join('、');
}
function differenceLabel(bill: CostEstimate) {
  if (!bill.complete) return '待补' + bill.missing.map(key => key.replace('差额', '报价或用量')).join('、');
  if (bill.total === 0) return '同用量水电费相同';
  return '每月' + (bill.total > 0 ? '多 ' : '少 ') + money(Math.abs(bill.total));
}
export function signingLabel(costs?: DecisionCosts) {
  const { signing } = leaseProjection(costs);
  return signing.complete ? '签约现金 ' + money(signing.total) : '签约现金待补';
}

export function costLabel(costs?: DecisionCosts) {
  const {known, complete, total} = monthlyEstimate(costs);
  if (!known) return '月支出待补';
  return (complete ? '预计月支出 ' : '已知月支出 ') + '¥' + total.toLocaleString('zh-CN', {maximumFractionDigits: 2});
}

export function HomeComparison({houses, onOpen, onSelection}: {houses: House[]; onOpen: () => void; onSelection: () => void}) {
  const [facts, setFacts] = useState<Record<string, DecisionFacts>>({});
  const active = houses.filter(h => stageOf(h) !== '已放弃');
  const priced = active.map(h => ({ house: h, month: monthlyEstimate(h.decisionCosts) }))
    .filter(entry => entry.month.complete).sort((a, b) => a.month.total - b.month.total);
  useEffect(() => {
    let current = true;
    if (houses.length >= 2 && priced.length < 2) readDecisionFacts(houses.map(h => h.id)).then(
      result => { if (current) setFacts(result); }, () => { if (current) setFacts({}); });
    return () => { current = false; };
  }, [houses, priced.length]);
  if (houses.length < 2) return null;
  let summary = active.length < 2 ? '对比时可以将已放弃的房源加入。' : '补齐两套房的报价和用量，就能比较预计月支出。';
  if (priced.length >= 2) {
    const [first, second] = priced;
    summary = first.month.total === second.month.total ?
      first.house.name + '和' + second.house.name + '的预计月支出相同，都是 ' + money(first.month.total) + '。' :
      first.house.name + '比' + second.house.name + '预计每月少花 ' + money(second.month.total - first.month.total) + '。';
  } else if (active.length >= 2 && active.slice(0, 2).every(h => facts[h.id]) && active.slice(0, 2).some(h => facts[h.id].unwritten)) {
    summary = active.slice(0, 2).map(h => h.name + '有 ' + facts[h.id].unwritten + ' 条承诺待书面落实').join('，') + '。';
  }
  return <section className="home-comparison"><div><h2>哪套更适合我？</h2><p>{summary}</p></div>
    <div className="inline-actions"><button className="primary-button" onClick={onSelection}>按我的偏好选房</button>
    <button type="button" className="text-button" onClick={onOpen}>查看房源对比</button></div></section>;
}

export function CostsForm({house, facts, onClose, onSaved}: {house: House; facts?: DecisionFacts; onClose: () => void; onSaved: () => Promise<void>}) {
  const [initial, setInitial] = useState(house.decisionCosts);
  const [conflict, setConflict] = useState(false);
  const [costs, setCosts] = useState<DecisionCosts>(initial ?? {});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const estimate = monthlyEstimate(costs);
  const projection = leaseProjection(costs);
  const schedule = rentSchedule(costs);
  const hints = (facts?.suggestions ?? []).filter(hint => costs[hint.key] === undefined);
  function set(key: keyof DecisionCosts, value: string | number) {
    const next = {...costs, [key]: value};
    if (value === '') delete next[key];
    setCosts(next);
  }
  function numberField(key: keyof typeof amountFields | keyof typeof leaseFields, month = false) {
    const label = key in amountFields ? amountFields[key as keyof typeof amountFields] : leaseFields[key as keyof typeof leaseFields];
    return <label className="field" key={key}>{label}<input type="number" inputMode={month ? 'numeric' : 'decimal'}
      min={key === 'termMonths' || key === 'prepaidMonths' ? 1 : 0} max={month ? 600 : 1000000} step={month ? 1 : 'any'}
      value={costs[key] ?? ''} onChange={e => set(key, e.target.value === '' ? '' : Number(e.target.value))}/></label>;
  }
  return <Dialog title="房屋费用与租期试算" context={house.name} onClose={onClose} busy={busy}>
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
      <details open className="bill-section"><summary>每月房租与日常费用</summary>
      <div className="cost-fields">{(Object.keys(amountFields) as (keyof typeof amountFields)[]).map(key => numberField(key))}
        {(['waterTariff','powerTariff'] as const).map(key => <label className="field" key={key}>{key === 'waterTariff' ? '水费计价类型' : '电费计价类型'}
          <select value={costs[key] || ''} onChange={e => set(key, e.target.value)}><option value="">待确认</option>{tariffs.map(t => <option key={t}>{t}</option>)}</select></label>)}</div>
      <p aria-live="polite"><strong>{costLabel(costs)}</strong>{!estimate.complete && ' · 待补' + estimate.missing.join('、')}</p></details>
      <details className="bill-section"><summary>签约当天要带多少钱</summary>
        <p>填签约时实付的押金、首期房租和费用。一次性费用在全租期只计算一次。</p>
        <div className="cost-fields">{numberField('deposit')}{numberField('prepaidMonths', true)}{numberField('agencyFee')}{numberField('signingExtras')}</div>
        <dl className="bill-breakdown"><dt>首期租金</dt><dd>{projection.firstRent === undefined ? '待补月租及首期月数' : money(projection.firstRent)}</dd>
        <dt>其中可退押金</dt><dd>{costs.deposit === undefined ? '待补' : money(costs.deposit)}</dd>
        <dt>签约现金合计</dt><dd>{billLabel(projection.signing)}</dd></dl>
      </details>
      <details className="bill-section"><summary>全租期账单与水电价差</summary>
        <div className="cost-fields">{numberField('termMonths', true)}</div>
        <p>按每月房租、物业、宽带及预计用量累加，再加中介费和签约杂费。可退押金单列。</p>
        <p><strong>住满租期预计支出</strong> · {billLabel(projection.term)}</p>
        <p>将另一套房或当地另一种计价的实报价填入下方，按本房相同用量比较。</p>
        <div className="cost-fields">{numberField('referenceWaterRate')}{numberField('referencePowerRate')}</div>
        <p>本房与对照水电费 · {differenceLabel(projection.difference)}
          {projection.difference.complete && costs.termMonths !== undefined && '，全租期相差 ' + money(Math.abs(projection.difference.total * costs.termMonths))}</p>
        <details className="rent-schedule"><summary>查看分期租金</summary>
          {schedule.length ? <><p>假设后续各期与首期支付月数相同。最后一期按剩余月数计算。</p>
            <ol>{schedule.map(row => <li key={row.firstMonth}>第 {row.firstMonth}{row.lastMonth !== row.firstMonth && '–' + row.lastMonth} 月
              {' · 租金 '}{money(row.rent)}</li>)}</ol></> : <p>填好月租、首期支付月数和合同租期后可查看分期租金。</p>}
        </details>
      </details>
      <details className="bill-section"><summary>按合同试算提前退租</summary>
        <p>按整月模拟。写下本房的实际条款、通知要求和适用条件，再按该次退租填金额。</p>
        <label className="field">提前解约条款或约定<textarea maxLength={1000} value={costs.exitClause ?? ''}
          placeholder="如条款号、通知期、押金能否抵扣违约金" onChange={e => set('exitClause', e.target.value)}/></label>
        <div className="cost-fields">{numberField('exitMonth', true)}
          <label className="field">赔付单位<select value={costs.penaltyUnit ?? '元'} onChange={e => set('penaltyUnit', e.target.value)}>
            {penaltyUnits.map(unit => <option key={unit}>{unit}</option>)}</select></label>
          {numberField('exitPenalty')}{numberField('lostPrepayment')}</div>
        <p>赔付填按约损失的总额，含扣留或抵扣的押金。另填未覆盖在赔付中的不退预付租金，同一笔钱只填一次。</p>
        <p><strong>提前搬离预计支出</strong> · {billLabel(projection.early)}</p>
        {projection.early.complete && projection.term.complete && <p>与住满 {costs.termMonths} 个月相比，住 {costs.exitMonth} 个月搬离
          {projection.early.total === projection.term.total ? '支出相同。' : (projection.early.total > projection.term.total ? '多支出 ' : '少支出 ') +
          money(Math.abs(projection.term.total - projection.early.total)) + '。'}</p>}
      </details>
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

export function Comparison({houses, facts, onClose, fromHome}: {houses: House[]; facts: Record<string, DecisionFacts>; onClose: () => void; fromHome?: boolean}) {
  const [showArchived, setShowArchived] = useState(!!fromHome && houses.filter(h => stageOf(h) !== '已放弃').length < 2);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const selected = houses.filter(h => showArchived || stageOf(h) !== '已放弃');
  const complete = selected.filter(h => monthlyEstimate(h.decisionCosts).complete)
    .sort((a,b) => monthlyEstimate(a.decisionCosts).total - monthlyEstimate(b.decisionCosts).total);
  const lowest = complete.filter(h => monthlyEstimate(h.decisionCosts).total === monthlyEstimate(complete[0]?.decisionCosts).total);
  const revisit = selected.filter(h => stageOf(h) === '待复看').sort((a,b) =>
    (a.revisitAt || '9999').localeCompare(b.revisitAt || '9999'));
  const defaults = fromHome && complete.length >= 2 ? complete : selected;
  const left = selected.find(h => h.id === leftId) ?? defaults[0];
  const right = selected.find(h => h.id === rightId && h.id !== left?.id) ?? defaults.find(h => h.id !== left?.id) ?? selected.find(h => h.id !== left?.id);
  const pair = [left, right].filter((h): h is House => !!h);
  const candidates = complete.filter(h => ['看房中', '待复看'].includes(stageOf(h)) && facts[h.id]?.checked > 0 &&
    !facts[h.id].defects.length && !facts[h.id].priority && !riskBookSummary(h.riskBook).critical);
  const columns = pair.map(house => {
    const record = facts[house.id];
    const risk = riskBookSummary(house.riskBook);
    const costs = house.decisionCosts;
    const projection = leaseProjection(costs);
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
        record?.preview ? record.previewKind + ' · ' + record.preview : '暂无记录',
        [house.guideProfile?.housingType, house.guideProfile?.area].filter(Boolean).join(' · ') || '待补',
        billLabel(projection.signing), costs?.deposit === undefined ? '待补' : money(costs.deposit),
        costs?.prepaidMonths ? '首期 ' + costs.prepaidMonths + ' 个月' : '待补',
        costs?.termMonths ? costs.termMonths + ' 个月' : '待补', billLabel(projection.term),
        costs?.exitClause || '待补实际条款', (costs?.exitMonth === undefined ? '' : '住 ' + costs.exitMonth + ' 个月 · ') + billLabel(projection.early),
        risk.open ? [risk.critical ? risk.critical + ' 项红线待跟进' : '', ...risk.titles].filter(Boolean).join(' · ') : house.riskBook?.events.length ? '暂无标记待跟进项' : '尚无核验记录'],
    };
  });
  const labels = ['租房进度', '月支出', '费用待补', '水费计价', '电费计价', '待书面落实', '重点待核实', '现场硬伤', '原话与待问',
    '房型与区域', '签约当天现金', '其中可退押金', '首期支付', '合同租期', '住满租期支出', '提前解约依据', '提前搬离支出', '避坑核验'];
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
      {left && right && <p className="comparison-tariffs">按{left.name}的预计用量，{right.name}相比这套房的水电费
        {' · '}{differenceLabel(utilityDifference(left.decisionCosts ?? {}, right.decisionCosts ?? {}, left.decisionCosts ?? {}))}。</p>}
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
