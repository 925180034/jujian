import type {PhotoAttachments} from './photo-original.ts';

export type HandoverPhase = 'movein' | 'leaving';

export interface TenancyEvidence<Attachment = Blob> extends PhotoAttachments<Attachment> {
  id: string;
  houseId: string;
  phase: HandoverPhase;
  place: string;
  note: string;
  at: number;
  water?: number;
  power?: number;
  deposit?: number;
}

export function validEvidence(row: TenancyEvidence<unknown>) {
  const amounts = [row.water, row.power, row.deposit];
  return row.place.trim().length > 0 && row.place.length <= 80 && row.note.length <= 2000 &&
    amounts.every(value => value === undefined || (Number.isFinite(value) && value >= 0 && value <= 99999999)) &&
    Boolean(row.note.trim() || row.photo || amounts.some(value => value !== undefined));
}

export function evidenceSummary(row: TenancyEvidence<unknown>) {
  const lines = [row.note];
  if (row.water !== undefined) lines.push('水表 ' + row.water + ' m³');
  if (row.power !== undefined) lines.push('电表 ' + row.power + ' kWh');
  if (row.deposit !== undefined) lines.push((row.phase === 'movein' ? '实付押金 ' : '实退押金 ') + row.deposit + ' 元');
  return lines.filter(Boolean).join(' · ');
}

export function changesAtPlace(rows: TenancyEvidence[], place: string) {
  const entries = rows.filter(row => row.place === place).sort((a,b) => b.at - a.at);
  const labels = {water:'水表变化', power:'电表变化', deposit:'押金实付减实退'};
  const units = {water:'m³', power:'kWh', deposit:'元'};
  const differences: string[] = [];
  for (const key of ['water','power','deposit'] as const) {
    const before = entries.find(row => row.phase === 'movein' && row[key] !== undefined)?.[key];
    const after = entries.find(row => row.phase === 'leaving' && row[key] !== undefined)?.[key];
    if (before === undefined || after === undefined) continue;
    const difference = key === 'deposit' ? before - after : after - before;
    differences.push(labels[key] + ' ' + Number(difference.toFixed(3)) + ' ' + units[key]);
  }
  return differences.join(' · ');
}
