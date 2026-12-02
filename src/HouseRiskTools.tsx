import { evidenceSummary, type TenancyEvidence } from './core/tenancy-evidence';
import { useEffect, useState } from 'react';
import { RiskBookPanel } from './RiskBook';
import { RentalLedgerPanel } from './RentalLedger';
import type { LedgerProof } from './core/rental-ledger';
import type { RiskStage } from './core/risk-book';
import { saveHouseLedger, saveHouseRiskBook } from './platform/house-records';
import { listEvidence } from './platform/tenancy-evidence';
import { phaseOf, type RentalPhase } from './rental-journey';
import type { House, ViewState } from './model';

const titles = {
  payment: '付款前核对', risks: '分阶段避坑清单', riskFollow: '跨阶段跟进',
  contractRisks: '签约核验', ledger: '报价与实付对照', deposit: '押金结算',
};
export type RiskPage = keyof typeof titles;
export function isRiskPage(page: string): page is RiskPage { return Object.hasOwn(titles, page); }
const stages: Record<RentalPhase, RiskStage> = {
  prepare: 'FIND', viewing: 'VIEW', signing: 'SIGN', movein: 'MOVE', living: 'LIVE', leaving: 'EXIT',
};

function useProofs(house: House, data: ViewState) {
  const [records, setRecords] = useState<TenancyEvidence[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    listEvidence(house.id).then(rows => {
      if (active) {
        setRecords(rows);
        setError(false);
      }
    }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [house.id, attempt]);
  const proofs: LedgerProof[] = [
    ...data.contracts.map(v => ({ kind: 'contract' as const, id:v.id, label:'合同 V' + v.number + (v.filename ? ' · ' + v.filename : '') })),
    ...data.visits.flatMap(v => v.findings.map(f => ({kind:'finding' as const, id:f.id, revision:f.revision, label:f.kind + ' · 第 ' + f.revision + ' 版 · ' + (f.body.length > 400 ? f.body.slice(0,400) + '…' : f.body)}))),
    ...records.map(r => ({kind:'handover' as const, id:r.id, label: (r.phase === 'movein' ? '入住' : '退租') + ' · ' + r.place + ' · ' + new Date(r.at).toLocaleDateString('zh-CN') + ' · ' + evidenceSummary(r).slice(0, 160)})),
  ];
  const legacyDeposits = records.flatMap(({id, phase, deposit, at, place}) => deposit === undefined ? [] : [{id, phase, deposit, at, place}]);
  return {proofs, legacyDeposits, error, retry: () => setAttempt(v => v + 1)};
}

export function HouseRiskTools({page, data, house, onRefresh, onReturn, onReport, onOpen}: {
  page: RiskPage; data: ViewState; house: House; onRefresh: () => Promise<void>; onReturn: () => void; onReport: () => void; onOpen: (page: RiskPage) => void;
}) {
  const {proofs, legacyDeposits, error, retry} = useProofs(house, data);
  const [committed, setCommitted] = useState<{base:House; patch:Partial<House>}>();
  const [reloadFailed, setReloadFailed] = useState(false);
  const current = committed?.base === house ? {...house, ...committed.patch} : house;
  async function readAfterSave() {
    try {
      await onRefresh();
      setReloadFailed(false);
    } catch { setReloadFailed(true); }
  }
  async function save(write: Promise<void>, patch: Partial<House>) {
    try { await write; } catch (error) {
      if (error instanceof Error && error.name === 'ConflictError') await onRefresh();
      throw error;
    }
    setCommitted({base:house, patch});
    await readAfterSave();
  }
  const ledger = page === 'ledger' || page === 'deposit';
  return <>
    <header className="page-heading"><div><p className="eyebrow">{house.name}</p><h1>{titles[page]}</h1></div>
      <button className="text-button" type="button" onClick={onReturn}>返回房屋档案</button></header>
    {error && <p role="alert">读取交接凭证失败。<button className="text-button" onClick={retry}>重读凭证</button></p>}
    {reloadFailed && <p role="status">记录已保存到本机。<button className="text-button" onClick={() => void readAfterSave()}>重读档案</button></p>}
    {ledger ? <RentalLedgerPanel legacyDeposits={legacyDeposits} ledger={current.rentalLedger} proofs={proofs} initialSection={page === 'deposit' ? 'deposit' : 'offers'}
      onSave={next => save(saveHouseLedger(house.id, next, current.rentalLedger), {rentalLedger: next})}/> :
      <RiskBookPanel proofs={proofs} house={current} contracts={data.contracts}
        initialTab={page === 'payment' ? 'payment' : page === 'riskFollow' ? 'follow' : 'tasks'}
        initialStage={page === 'contractRisks' ? 'SIGN' : stages[phaseOf(house)]}
        onSave={next => save(saveHouseRiskBook(house.id, next, current.riskBook), {riskBook: next})}/>}
    {ledger && <button className="text-button" onClick={onReport}>退租材料目录</button>}
    {page === 'payment' && <button className="text-button" onClick={() => onOpen('ledger')}>查看这套房的报价与实付</button>}
  </>;
}
