import { scopeLabel, segmentLabel, selectedRange } from './contract-scope.ts';
import { hasWrittenBasis } from './decision-model.ts';
import type { ContractItem, ContractVersion } from './contract-model.ts';
import type { ViewState } from './model.ts';

const priority = { 重点关注: 0, 需要确认: 1, 信息提示: 2 };
export function byAttention(a: ContractItem, b: ContractItem) { return priority[a.attention] - priority[b.attention]; }

function contractQuestion(version: ContractVersion, item: ContractItem) {
  const quote = item.quote;
  const index = quote ? version.segments.findIndex(part => part.id === quote.segmentId) : -1;
  const valid = quote && quote.versionId === version.id && index >= 0 && version.segments[index].text.slice(quote.start, quote.end) === quote.text;
  const source = valid ? `合同 V${version.number} ${segmentLabel(version, index)}写着「${quote.text}」。` :
    `我看了合同 V${version.number}（${item.analysis ? selectedRange(version, item.analysis.segmentIds, item.analysis.scope) : scopeLabel(version)}），想再确认一下。`;
  const finding = item.promiseText ? `看房时我记下${item.sourceKind === '现场观察' ? '的情况' : '的约定'}是「${item.promiseText}」。` : '';
  return finding + source + item.question;
}

export function landlordQuestions(data: ViewState): string[] {
  const house = data.house;
  if (!house) return [];
  const version = data.contracts.filter(v => v.houseId === house.id).sort((a,b) => b.number - a.number)[0];
  const items = data.contractItems.filter(item => item.houseId === house.id && item.versionId === version?.id);
  const questions = version ? items.filter(item => !item.verified).sort(byAttention).map(item => contractQuestion(version, item)) : [];
  const linkedFindings = new Map(items.flatMap(item => item.promiseId ? [[item.promiseId, item] as const] : []));
  const todos = data.todos.filter(todo => todo.houseId === house.id && todo.source.kind !== 'contract');
  const bySource = new Map(todos.map(todo => [`${todo.visitId}/${todo.source.kind}/${todo.source.id}`, todo]));
  const visits = data.visits.filter(entry => entry.visit.houseId === house.id);
  visits.forEach(({ visit, findings, checks }, index) => {
    const visitLabel = index ? `第 ${index + 1} 次到访` : '首次到访';
    for (const finding of findings) {
      if (finding.houseId !== house.id || finding.visitId !== visit.id) continue;
      const item = linkedFindings.get(finding.id);
      if (item?.promiseRevision === finding.revision && (finding.kind === '现场观察' || !item.verified || hasWrittenBasis(item))) continue;
      const todo = bySource.get(`${visit.id}/finding/${finding.id}`);
      if (finding.kind !== '对方承诺' && (!todo || todo.done)) continue;
      const check = checks.find(c => c.id === finding.checkId && c.houseId === house.id);
      const origin = check ? `${visitLabel}看${check.title}时` : `${visitLabel}时`;
      const body = finding.body.trim();
      questions.push(finding.kind === '对方承诺'
        ? `${origin}，我记下的约定是「${body}」。方便确认一下，并把这条写进合同或补充约定吗？`
        : `${origin}，我记下「${body}」。这部分方便再说明一下吗？`);
    }
    for (const check of checks) {
      if (check.houseId !== house.id || check.visitId !== visit.id) continue;
      const todo = bySource.get(`${visit.id}/check/${check.id}`);
      if (todo?.done || (!todo && check.status !== '待复看')) continue;
      questions.push(`${visitLabel}时，我把「${todo?.label ?? check.title}」记成了待确认项。方便约个时间一起看一下吗？`);
    }
  });
  return questions;
}
