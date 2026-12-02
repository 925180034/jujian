import type {ArchiveData} from './archive-schema.ts';
import type {ReportSections} from './evidence-report.ts';
import {activeLedgerEvents, type LedgerProof} from './core/rental-ledger.ts';

type Link = {target: string; label: string};
export interface MaterialRow {title: string; notes: string[]; links: Link[]}
const unselected = '本次未选择对应资料。';

export function moveoutMaterials(data: ArchiveData, selected: ReportSections): MaterialRow[] {
  const rows: MaterialRow[] = [];
  function row(title: string, enabled: boolean, notes: string[], links: Link[] = []) {
    rows.push({title, notes: enabled ? notes : [unselected], links: enabled ? links : []});
  }
  const contracts = selected.contracts ? data.contracts : [];
  const originals = contracts.filter(c => c.originalFile);
  row('合同原件', selected.contracts, [originals.length ?
    (selected.contractOriginals ? '已附 ' : '已登记 ') + originals.length + ' 份合同原文件' +
      (selected.contractOriginals ? '，可按版本下载并核对签名。' : '，本次仅列版本。') : '待补合同原文件。'],
    originals.map(c => ({target:'contract-v'+c.number,label:'合同 V'+c.number})));

  const entries = selected.visits ? data.tenancyEvidence : [];
  const ledger = selected.ledger ? activeLedgerEvents(data.house.rentalLedger) : [];
  const findingRevisions = new Map(data.findings.map(f => [f.id, f.revision]));
  const pictureIds = {
    finding: new Set(data.findings.filter(f=>f.photo).map(f=>f.id)),
    handover: new Set(entries.filter(e=>e.photo).map(e=>e.id)),
  };
  const contractIds = new Set(selected.contractOriginals ? originals.map(c=>c.id) : []);
  function staleFinding(proof?: LedgerProof) {
    return selected.visits && proof?.kind === 'finding' &&
      (proof.revision === undefined || proof.revision !== findingRevisions.get(proof.id));
  }
  function hasFile(proof?: LedgerProof) {
    if (!proof) return false;
    if (proof.kind === 'contract') return contractIds.has(proof.id);
    return selected.visits && selected.photos && !staleFinding(proof) && pictureIds[proof.kind].has(proof.id);
  }
  const extraFiles = new Set<string>();
  const staleTargets = new Set<string>();
  for (const e of ledger) {
    if (staleFinding(e.proof)) staleTargets.add(e.kind === 'attach' ? e.target : e.id);
    if (e.kind === 'attach' && hasFile(e.proof)) extraFiles.add(e.target);
  }
  const revisionWarning = '所引现场记录已更新或缺少当时版本，附件修订待核。';
  const flows = ledger.filter(e=>e.kind==='depositPaid'||e.kind==='refund');
  const legacyFlows = entries.filter(e=>e.deposit !== undefined);
  const ledgerLink = {target:'ledger', label:'报价与押金账目'};
  const handoverLink = {target:'handovers', label:'交接留档'};
  const flowProof = flows.filter(e=>hasFile(e.proof)||extraFiles.has(e.id)).length;
  const flowNotes = flows.length ? [flows.length+' 笔押金流水，其中 '+flowProof+' 笔已关联本报告内的附件。'] : [];
  if (flows.some(e=>staleTargets.has(e.id))) flowNotes.push(revisionWarning);
  if (legacyFlows.length) flowNotes.push('另有 '+legacyFlows.length+' 条交接押金记录，请按流水核对。');
  if (!flows.length || flowProof < flows.length) flowNotes.push('待补付款或退款凭证。');
  row('押金流水', !!selected.ledger || selected.visits, flowNotes,
    [...(flows.length?[ledgerLink]:[]), ...(legacyFlows.length?[handoverLink]:[])]);

  const movein = entries.filter(e=>e.phase==='movein').length;
  const leaving = entries.length - movein;
  const accepted = selected.visits ? (data.house.handoverReceipts ?? []).filter(r=>r.accepted).length : 0;
  row('入住及退租交接', selected.visits,
    [movein?'已有 '+movein+' 条入住留档。':'待补入住交接记录。',
      leaving?'已有 '+leaving+' 条退租留档。':'待补退租交接记录。', ...(accepted ? ['另有 '+accepted+' 条承诺已验收。'] : [])],
    [...(entries.length?[handoverLink]:[]), ...(accepted?[{target:'accepted',label:'交接验收'}]:[])]);
  const repairs = selected.risks ? data.house.riskBook?.events.filter(e=>e.ruleId==='LIVE-02' && e.status!=='未检查' && e.status!=='不适用') ?? [] : [];
  const repairFiles = repairs.filter(e=>hasFile(e.proof)).length;
  row('报修材料', !!selected.risks,
    [...(repairs.length ? ['已有 '+repairs.length+' 条报修核验进展，'+repairFiles+' 条关联了本报告内的现场附件。'] : []),
      ...(repairs.some(e=>staleFinding(e.proof)) ? [revisionWarning] : []),
      ...(!repairs.length || repairFiles < repairs.length ? ['如发生维修，待补工单、收据或现场材料。'] : [])],
    repairs.length?[{target:'risk-history',label:'报修核验出处'}]:[]);

  const deductions = ledger.filter(e=>e.kind==='deduction');
  const deductionProof = deductions.filter(e=>hasFile(e.proof)||extraFiles.has(e.id)).length;
  row('扣款明细', !!selected.ledger, deductions.length ?
    ['已有 '+deductions.length+' 笔有效扣款明细，'+deductionProof+' 笔已关联本报告内的附件。',
      ...(deductions.some(e=>staleTargets.has(e.id)) ? [revisionWarning] : []),
      ...(deductionProof < deductions.length ? ['待补扣款计算依据或凭证。'] : [])] :
    ['暂无有效扣款明细。如被扣款，逐笔补记金额和依据。'], deductions.length?[ledgerLink]:[]);

  const answers = new Set<string>();
  const linked = new Map(data.todos.filter(t=>t.source.kind==='contract').map(t=>[t.source.id,t]));
  const answerLinks: Link[] = [];
  if (selected.contracts) {
    for (const item of data.contractItems) for (const r of item.replies ?? linked.get(item.id)?.replies ?? []) answers.add(item.id+'/'+r.id);
    if (answers.size) answerLinks.push({target:'contract-review',label:'合同沟通答复'});
  }
  if (selected.todos) {
    let hasTodoReply = false;
    for (const t of data.todos) {
      if (t.versionId && selected.contracts) continue;
      for (const r of t.replies) { answers.add(t.id+'/'+r.id); hasTodoReply = true; }
    }
    if (hasTodoReply) answerLinks.push({target:'followups',label:'待办答复'});
  }
  row('沟通答复', selected.todos || selected.contracts, [answers.size ? '已有 '+answers.size+' 条已保存答复。' : '待补已经收到的沟通答复及日期。'],answerLinks);
  return rows;
}
