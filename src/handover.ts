import type { Check, Finding, HandoverReceipt, House, VisitSummary } from './model.ts';

// Only suggest an on-site inspection for a concrete delivery or a repair promised for handover.
// Responsibility for a future breakdown remains a contract question.
export function isHandoverPromise(finding: Finding) {
  if (finding.kind !== '对方承诺') return false;
  return finding.body.split(/[。！？；\n]/).some(sentence => {
    if (/不负责|不会|不提供|不答应|入住后|如果|万一|自然损坏|出现故障/.test(sentence)) return false;
    const moveIn = /(?:入住|交房|交付|交接|交钥匙|搬入|签约)(?:之?前|时|当天)|入住房东/.test(sentence);
    const work = /修|换|安装|装好|配齐|配备|增配|添置|保洁|清洁|打扫|清理|清洗|刷墙/.test(sentence);
    const furniture = /(?:补齐|补上|补|添置|配齐|增配|加配).{0,8}(?:桌|椅|床|柜|家具)/.test(sentence);
    return (moveIn && work) || furniture;
  });
}

export function handoverSource(finding: Finding, check: Check) {
  return { findingId: finding.id, visitId: finding.visitId, checkId: check.id, sourceRevision: finding.revision,
    body: finding.body, speaker: finding.speaker, checkTitle: check.title, sourceCreatedAt: finding.createdAt };
}

type HandoverRow = ReturnType<typeof handoverSource> & Pick<HandoverReceipt, 'accepted' | 'revision'> & { historical: boolean };

export function handoverRows(house: House, visits: VisitSummary[]): HandoverRow[] {
  const rows: HandoverRow[] = [];
  const receipts = house.handoverReceipts ?? [];
  const historical = new Set(receipts);
  for (const { visit, findings, checks } of visits) {
    if (visit.houseId !== house.id) continue;
    for (const finding of findings) {
      if (finding.houseId !== house.id || finding.visitId !== visit.id || !isHandoverPromise(finding)) continue;
      const check = checks.find(row => row.id === finding.checkId);
      if (!check) continue;
      const saved = receipts.find(row => row.findingId === finding.id && row.sourceRevision === finding.revision);
      if (saved) historical.delete(saved);
      rows.push({ ...handoverSource(finding, check), accepted: false, revision: 0, ...saved, historical: false });
    }
  }
  for (const saved of historical) rows.push({ ...saved, historical: true });
  return rows;
}
