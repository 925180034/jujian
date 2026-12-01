import {evidenceSummary} from './core/tenancy-evidence.ts';
import { wordWarningLabels } from './contract-model.ts';
import type { ContractEvidenceContext, ContractItem, ContractReply, ContractVersion, Quote } from './contract-model.ts';
import { readHouseArchive } from './archive-transfer.ts';
import { encodeFile, maxBackupBytes } from './archive-files.ts';
import { segmentLabel as source, selectedRange } from './contract-scope.ts';
import { stageOf } from './rental-journey.ts';

export interface ReportSections { visits: boolean; photos: boolean; contracts: boolean; fullText: boolean; todos: boolean }
export const defaultReportSections: ReportSections = { visits: true, photos: true, contracts: true, fullText: false, todos: true };
const escaped: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function html(s: string) { return s.replace(/[&<>"']/g, char => escaped[char]); }
function time(ms: number) {
  const date = new Date(ms);
  return '<time datetime="' + date.toISOString() + '">' + html(date.toLocaleString('zh-CN', { hour12: false, timeZoneName: 'short' })) + '</time>';
}
const scopeNames = { full: '全文', partial: '部分可读', excerpt: '节选' };
function citation(version: ContractVersion, q?: Quote) {
  if (!q) return '';
  const index = version.segments.findIndex(s => s.id === q.segmentId);
  return '<blockquote>' + html(q.text) + '<footer>合同 V' + version.number + ' · ' + source(version, index) +
    ' · 字符区间 [' + q.start + ', ' + q.end + ')</footer></blockquote>';
}
function context(v: ContractVersion, ctx?: ContractEvidenceContext) {
  if (!ctx) return '<p class="meta">旧记录未保存当时的问法。</p>';
  return '<p>当时的问题　' + html(ctx.question) + '</p>' +
    (ctx.promiseText ? '<p>' + html(ctx.sourceKind ?? '对方承诺') + '　' + html(ctx.promiseText) + '</p>' : '') + citation(v, ctx.quote);
}
function replies(rows: ContractReply[], version?: ContractVersion) {
  return rows.map(r => '<div class="event"><strong>沟通答复</strong>　' + time(r.createdAt) +
    '<p>' + html(r.body) + '</p>' + (version ? context(version, r.context) : '') + '</div>').join('');
}
function itemReport(item: ContractItem, version: ContractVersion, answers: ContractReply[]) {
  const range = item.analysis && selectedRange(version, item.analysis.segmentIds, item.analysis.scope);
  return '<article><h4>' + html(item.question) + '</h4><p class="meta">' +
    html([item.attention, item.category ?? item.comparison, item.verified ? '已核实' : '待核实'].filter(Boolean).join(' · ')) + '</p>' +
    (item.promiseText ? '<p>' + html(item.sourceKind ?? '对方承诺') + (item.promiseSpeaker ? ' · ' + html(item.promiseSpeaker) : '') + '　' + html(item.promiseText) + '</p>' : '') +
    (item.sourceCreatedAt !== undefined ? '<p class="meta">现场出处　' + time(item.sourceCreatedAt) + '　' + html(item.sourceCheckTitle ?? '') + '</p>' : '') +
    (item.analysis ? '<p class="meta">已采纳的自动核对 · ' + html(range ?? '') + '</p>' : '') +
    (item.quote ? citation(version, item.quote) : '<p>当时未选原句 · 已查' + html(scopeNames[item.analysis?.scope ?? version.scope]) + '</p>') +
    replies(answers, version) + item.history.map(e => '<div class="event"><strong>' +
      (e.action === 'reopen' ? '重新打开' : '已核实 · ' + html(e.basis ?? '')) + '</strong>　' + time(e.createdAt) +
      (e.note ? '<p>' + html(e.note) + '</p>' : '') + citation(version, e.quote) + context(version, e.context) + '</div>').join('') + '</article>';
}
function groupBy<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

export async function exportEvidenceReport(houseId: string, selected: ReportSections = defaultReportSections) {
  if (!selected.visits && !selected.contracts && !selected.todos) throw new Error('请至少选择一组报告内容。');
  const data = await readHouseArchive(houseId);
  const content: string[] = [];
  if (selected.visits) {
    const photoBytes = data.tenancyEvidence.reduce((sum, row) => sum + (row.photo?.size ?? 0), 0) + data.findings.reduce((sum, f) => sum + (f.photo?.size ?? 0), 0);
    if (selected.photos && photoBytes * 4 / 3 > maxBackupBytes) throw new Error('照片总量过大，请取消照片后导出报告。');
    const checks = groupBy(data.checks, c => c.visitId);
    const findings = groupBy(data.findings, f => f.checkId);
    content.push('<section><h2>现场记录</h2>');
    for (const [index, visit] of data.visits.sort((a, b) => a.createdAt - b.createdAt).entries()) {
      content.push('<h3>第 ' + (index + 1) + ' 次到访</h3><p class="meta">开始　' + time(visit.createdAt) +
        (visit.endedAt !== undefined ? '　离场　' + time(visit.endedAt) + ' · ' + html(visit.decision ?? '') : '') +
        (visit.revisitAt ? '　约定复看　' + html(visit.revisitAt.replace('T', ' ')) : '') + '</p>');
      for (const check of (checks.get(visit.id) ?? []).sort((a, b) => a.order - b.order)) {
        content.push('<article><h4>' + html(check.title) + ' <small>' + html(check.status) + '</small></h4>');
        if (check.defect) content.push('<p>已标注缺陷　' + html(check.defect) + '</p>');
        for (const f of (findings.get(check.id) ?? []).sort((a, b) => a.createdAt - b.createdAt)) {
          content.push('<div class="event"><strong>' + html(f.kind) + (f.speaker ? ' · ' + html(f.speaker) : '') + '</strong>　' +
            time(f.createdAt) + (f.updatedAt !== f.createdAt ? '　更新　' + time(f.updatedAt) : '') + '<p>' + html(f.body) + '</p>');
          if (selected.photos && f.photo) {
            const { packed, detected } = await encodeFile(f.photo, 'photo');
            content.push('<img alt="' + html(check.title + ' · 现场照片') + '" src="data:' + detected + ';base64,' + packed.base64 + '">');
          }
          content.push('</div>');
        }
        content.push('</article>');
      }
    }
    if (data.tenancyEvidence.length) {
      content.push('<h3>入住与退租对照</h3>');
      for (const [place, entries] of groupBy(data.tenancyEvidence, row => row.place)) {
        content.push('<h4>' + html(place) + '</h4>');
        for (const row of entries.sort((a, b) => a.at - b.at)) {
          content.push('<article><strong>' + (row.phase === 'movein' ? '入住' : '退租') + '</strong>　' + time(row.at) + '<p>' + html(evidenceSummary(row)) + '</p>');
          if (selected.photos && row.photo) {
            const {packed, detected} = await encodeFile(row.photo, 'photo');
            content.push('<img alt="交接照片" src="data:' + detected + ';base64,' + packed.base64 + '">');
          }
          content.push('</article>');
        }
      }
    }
    if (data.house.handoverReceipts?.length) {
      content.push('<h3>入住交接验收</h3>');
      for (const r of data.house.handoverReceipts) {
        content.push('<article><h4>' + html(r.checkTitle) + ' · ' + (r.accepted ? '已验收' : '待验收') +
          '</h4><p>交付承诺　' + html(r.body) + (r.speaker ? ' · ' + html(r.speaker) : '') + '</p><p class="meta">现场记录　' +
          time(r.sourceCreatedAt) + '　验收更新　' + time(r.updatedAt) + '</p></article>');
      }
    }
    content.push('</section>');
  }
  if (selected.contracts) {
    const items = groupBy(data.contractItems, i => i.versionId);
    const linked = new Map(data.todos.filter(t => t.source.kind === 'contract').map(t => [t.source.id, t]));
    content.push('<section><h2>合同核对</h2>');
    if (!data.contracts.length) content.push('<p>尚未保存合同。</p>');
    for (const v of data.contracts.sort((a, b) => b.number - a.number)) {
      content.push('<h3>合同 V' + v.number + '</h3><p class="meta">导入　' + time(v.createdAt) + ' · ' + html(scopeNames[v.scope]) + ' · ' +
        (v.source === 'paste' ? '粘贴文本' : html(({ pdf: 'PDF', docx: 'Word', image: '纸质合同图片' })[v.source] + ' · ' + (v.filename ?? '原件'))) +
        (v.pageCount ? ' · 共 ' + v.pageCount + ' 页' : ' · ' + v.segments.length + ' 段') + '</p>');
      for (const warning of v.wordWarnings ?? []) content.push('<p>' + html(wordWarningLabels[warning]) + '</p>');
      for (const [index, s] of v.segments.entries()) if (s.transcription) content.push('<p>' + source(v, index) + '</p>');
      if (v.pageCount) content.push('<p>可读页　' + [...new Set(v.segments.map(s => s.page))].join('、') + '</p>');
      for (const failed of v.failedPages ?? []) content.push('<p>第 ' + failed.page + ' 页未读　' + html(failed.reason) + '</p>');
      if (selected.fullText) {
        for (const [index, s] of v.segments.entries()) content.push('<blockquote><strong>' + source(v, index) + '</strong><p>' + html(s.text) + '</p></blockquote>');
      }
      for (const i of items.get(v.id) ?? []) content.push(itemReport(i, v, i.replies ?? linked.get(i.id)?.replies ?? []));
    }
    content.push('</section>');
  }
  if (selected.todos) {
    content.push('<section><h2>复看待办</h2>');
    if (!data.todos.length) content.push('<p>尚无复看待办。</p>');
    for (const t of data.todos.sort((a, b) => a.createdAt - b.createdAt)) {
      content.push('<article><h4>' + html(t.label) + '</h4><p class="meta">' + (t.done ? '已完成' : '待处理') + ' · ' + html(t.context) +
        ' · ' + time(t.createdAt) + '</p>' + (t.versionId && selected.contracts && t.replies.length ? '<p>答复见相应合同版本的核对项。</p>' :
        replies(t.replies)) + '</article>');
    }
    content.push('</section>');
  }
  const fragments = ['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;">' +
    '<title>' + html(data.house.name) + ' · 居间证据报告</title><style>' +
    'body{margin:auto;max-width:760px;padding:24px 18px 60px;background:#fffefc;color:#252c28;font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}h1,h2{font-family:serif;color:#344b40}h2{border-bottom:2px solid #344b40;padding-bottom:6px;margin-top:2em}h3{margin:1.6em 0 .3em}h4,p{margin:.5em 0;white-space:pre-wrap}h4{font-size:1.08em}article{border-top:1px solid #d6d9d0;padding:12px 0}small,.meta,time,footer{font-size:.875em;color:#526056}.event{border-left:2px solid #d6d9d0;margin:12px 0;padding:0 14px}blockquote{margin:12px 0;padding:12px 16px;background:#f4f5ee;white-space:pre-wrap}img{display:block;max-width:100%;max-height:400px;object-fit:contain;margin:.5em 0}@media print{body{max-width:none}h2,h3,h4{break-after:avoid}img,blockquote{break-inside:avoid}}' +
    '</style><main><header><p>居间 · 只读证据报告</p><h1>' + html(data.house.name) + '</h1><p class="meta">' +
    html(stageOf(data.house)) + ' · 建档　' + time(data.house.createdAt) + ' · 导出　' + time(Date.now()) + '</p></header>', ...content, '</main></html>'];
  return new Blob(fragments, { type: 'text/html;charset=utf-8' });
}
