import {validWindowStudy} from './core/daylight-study.ts';
import {isHomeSketch, validSketchObservations, validSketchReferences} from './core/home-sketch.ts';
import {isLivingExperience} from './core/living-experience.ts';
import {validCandidateSources, validCandidateQuotes} from './core/candidate-import.ts';
import { equalValue } from './core/equal-value.ts';
import { validRiskBook, validRiskProofs, riskBookReferencesValid } from './core/risk-book.ts';
import { isRentalLedger, validLedgerReferences } from './core/rental-ledger.ts';
import {validPhotoName, type PhotoAttachments} from './core/photo-original.ts';
import {validEvidence, type TenancyEvidence} from './core/tenancy-evidence.ts';
import { validateContract } from './contract-input.ts';
import { wordWarningLabels, attentionLevels, comparisons, contractCategories, evidenceKinds, type ContractItem, type ContractItemDraft, type ContractVersion, type Quote } from './contract-model.ts';
import type { Check, Finding, FollowUp, House, Visit } from './model.ts';
import type { SavedAnalysis } from './analysis-model.ts';
import { validCosts } from './decision-model.ts';
import { validGuideProfile } from './playbook.ts';
import { validMeasuredRooms } from './core/measured-room.ts';
import type { PackedFile } from './archive-files.ts';
import { isLocalAppointment, isRentalTask, phaseLabels, stageLabels, stageOf, type RentalPhase } from './rental-journey.ts';

export interface ArchiveData<Attachment = Blob> {
  house: House;
  tenancyEvidence: TenancyEvidence<Attachment>[];
  visits: (Visit & { previousVisitId?: string; departureSourceKeys?: string[] })[];
  checks: Check[];
  findings: (Omit<Finding, keyof PhotoAttachments> & PhotoAttachments<Attachment>)[];
  contracts: (Omit<ContractVersion, 'originalFile'> & { originalFile?: Attachment })[];
  contractItems: ContractItem[];
  todos: FollowUp[];
  analyses: SavedAnalysis[];
  checkId?: string;
}

type Rule = (value: unknown) => boolean;
const text: Rule = v => typeof v === 'string';
const nonempty: Rule = v => typeof v === 'string' && !!v.trim();
const id: Rule = v => typeof v === 'string' && !!v.trim() && v.length <= 512 && !/[\u0000-\u001f\uD800-\uDFFF]/u.test(v);
const bool: Rule = v => typeof v === 'boolean';
const natural: Rule = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const positive: Rule = v => natural(v) && v !== 0;
const timestamp: Rule = v => natural(v) && Number(v) <= 8640000000000000;
const budget: Rule = v => natural(v) && Number(v) <= 9999999;
const appointment: Rule = v => typeof v === 'string' && isLocalAppointment(v);
const oneOf = (...values: readonly unknown[]): Rule => v => values.includes(v);
const optional = (rule: Rule): Rule => v => v === undefined || rule(v);
const array = (rule: Rule): Rule => v => Array.isArray(v) && v.length <= 20000 && v.every(rule);
function object(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
function shape(fields: Record<string, Rule>): Rule {
  return v => object(v) && Object.keys(v).every(k => Object.hasOwn(fields, k)) &&
    Object.entries(fields).every(([k, rule]) => rule(Object.hasOwn(v, k) ? v[k] : undefined));
}
const packedFile = shape({ type: text, size: positive, base64: nonempty, crc32: v => typeof v === 'string' && /^[a-f0-9]{8}$/.test(v) });
const photoOriginal = shape({ name: validPhotoName, importedAt: timestamp, lastModified: optional(timestamp), file: packedFile });
const noteKind = oneOf('现场观察', '对方承诺');
const scope = oneOf('full', 'excerpt', 'partial');
const quote = shape({ versionId: id, segmentId: id, start: natural, end: positive, text: nonempty });
const evidenceContext = shape({ question: nonempty, contentRevision: positive, category: optional(oneOf(...contractCategories)),
  comparison: optional(oneOf(...comparisons)), promiseText: optional(text), sourceKind: optional(noteKind), quote: optional(quote) });
const reply = shape({ id, body: nonempty, createdAt: timestamp, context: optional(evidenceContext) });
const draftFields = {
  question: nonempty, attention: oneOf(...attentionLevels), category: optional(oneOf(...contractCategories)),
  promiseId: optional(id), promiseRevision: optional(positive), sourceKind: optional(noteKind),
  comparison: optional(oneOf(...comparisons)), quote: optional(quote),
};
const xy: Rule = v => typeof v === 'number' && Number.isSafeInteger(v);
const pos = shape({ x: xy, y: xy, r: oneOf(0, 90, 180, 270) });
const layout = shape({ version: oneOf(1), time: timestamp, positions: shape({ bed: pos, wardrobe: pos, desk: pos, table: pos }) });
const tasks: Rule = v => object(v) && Object.entries(v).every(([key, value]) => {
  const [phase, task, extra] = key.split('/');
  return extra === undefined && isRentalTask(phase as RentalPhase, task) && bool(value);
});
const receipt = shape({ findingId: id, visitId: id, checkId: id, sourceRevision: positive, body: nonempty, speaker: text,
  checkTitle: nonempty, sourceCreatedAt: timestamp, accepted: bool, revision: positive, updatedAt: timestamp });
const house = shape({
  windowStudy: optional(validWindowStudy),
  spatialSketch: optional(isHomeSketch),
  livingExperience: optional(isLivingExperience), candidateSources: optional(validCandidateSources),
  riskBook: optional(validRiskBook), rentalLedger: optional(isRentalLedger),
  phaseAcknowledgements: optional(array(shape({ at: timestamp, phase: oneOf('movein', 'living', 'leaving'),
    review: shape({ versionId: id, questions: array(shape({ id, revision: positive, question: nonempty })) }) }))),
  id, name: nonempty, visitId: id, createdAt: timestamp, stage: optional(oneOf(...stageLabels)), rentalPhase: optional(oneOf(...Object.keys(phaseLabels))),
  revisitAt: optional(appointment), rentalTasks: optional(tasks), rentalBudget: optional(shape({ rent: budget, deposit: budget, extras: budget })),
  handoverReceipts: optional(array(receipt)), decisionCosts: optional(validCosts), guideProfile: optional(validGuideProfile), measuredRooms: optional(validMeasuredRooms),
  roomLayouts: optional(shape({ reading: optional(layout), flow: optional(layout) })),
  lastRoomLayout: optional(oneOf('reading', 'flow')),
});
const reading: Rule = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 99999999;
const fields = {
  tenancyEvidence: shape({id, houseId: id, phase: oneOf('movein','leaving'), place: nonempty, note: text, at: timestamp,
    water: optional(reading), power: optional(reading), deposit: optional(reading), photo: optional(packedFile), photoOriginal: optional(photoOriginal)}),
  visits: shape({ id, houseId: id, createdAt: timestamp, endedAt: optional(timestamp), decision: optional(oneOf('安排复看', '继续谈', '放弃此房')),
    previousVisitId: optional(id), departureSourceKeys: optional(array(text)), revisitAt: optional(appointment) }),
  checks: shape({ id, houseId: id, visitId: id, title: nonempty, hint: text, order: natural,
    status: oneOf('未查', '已检查', '待复看'), revision: positive, defect: optional(v => typeof v === 'string' && v.length <= 160) }),
  findings: shape({ id, houseId: id, visitId: id, checkId: id, kind: noteKind, body: nonempty, speaker: text,
    photo: optional(packedFile), photoOriginal: optional(photoOriginal), revision: positive, createdAt: timestamp, updatedAt: timestamp }),
  contracts: shape({ id, houseId: id, number: positive, createdAt: timestamp, source: oneOf('paste', 'pdf', 'docx', 'image'), scope, wordWarnings: optional(array(oneOf(...Object.keys(wordWarningLabels)))),
    segments: array(shape({ id, text: nonempty, page: optional(positive), transcription: optional(oneOf('ocr', 'manual')), reviewed: optional(bool) })), filename: optional(text), originalFile: optional(packedFile),
    pageCount: optional(positive), failedPages: optional(array(shape({ page: positive, reason: nonempty }))) }),
  contractItems: shape({ ...draftFields, id, houseId: id, versionId: id, revision: positive, contentRevision: optional(positive),
    promiseText: optional(text), promiseSpeaker: optional(text), sourceVisitId: optional(id), sourceCreatedAt: optional(timestamp), sourceCheckTitle: optional(text),
    analysis: optional(shape({ requestId: id, candidateKey: nonempty, scope, segmentIds: array(id), reason: text, edited: optional(bool) })),
    verified: bool, replies: optional(array(reply)), history: array(shape({ id, createdAt: timestamp, action: oneOf('verify', 'reopen'),
      basis: optional(oneOf(...evidenceKinds)), note: text, quote: optional(quote), context: optional(evidenceContext) })) }),
  todos: shape({ id, houseId: id, visitId: optional(id), versionId: optional(id), source: shape({ kind: oneOf('contract', 'finding', 'check'), id }),
    label: nonempty, context: text, done: bool, revision: positive, contentRevision: optional(positive), replies: array(reply), createdAt: timestamp }),
  analyses: shape({ houseId: id, versionId: id, segmentIds: array(id), scope, promises: array(shape({ id, revision: positive })),
    maskTerms: optional(array(text)), requestId: id, fingerprint: nonempty, attemptId: id, status: oneOf('pending', 'failed', 'ready'), updatedAt: timestamp,
    candidates: array(shape({ key: nonempty, draft: shape(draftFields), reason: text })), rejected: natural, accepted: array(shape({ key: nonempty, itemId: id })) }),
};

function requireValid(value: unknown, subject: string): asserts value {
  if (!value) throw new Error('备份中的' + subject + '无效或与原始记录不符。');
}
function keyed<T>(rows: T[], getKey: (row: T) => string, subject: string) {
  const map = new Map(rows.map(row => [getKey(row), row]));
  requireValid(map.size === rows.length, subject + '标识');
  return map;
}

export function validateData(value: unknown): asserts value is ArchiveData<PackedFile> {
  requireValid(object(value) && Object.keys(value).every(k => Object.hasOwn(fields, k) || k === 'house' || k === 'checkId'), '档案结构');
  requireValid(house(value.house) && optional(id)(value.checkId), '房屋资料');
  for (const [table, rule] of Object.entries(fields)) requireValid(array(rule)(value[table]), '记录字段（' + table + '）');
  const data = value as unknown as ArchiveData<PackedFile>;
  const { house: h } = data;
  requireValid(!h.spatialSketch || validSketchReferences(h.spatialSketch, data.findings), '户型标注的现场记录归属');
  requireValid(validCandidateQuotes(h), '广告来源与报价');
  requireValid(!h.spatialSketch || validSketchObservations(h.spatialSketch, h.livingExperience?.observations ?? []), '户型标注的观察出处');
  for (const rows of Object.keys(fields) as (keyof typeof fields)[]) {
    requireValid(data[rows].every(row => row.houseId === h.id), '房屋归属');
  }
  requireValid([...data.tenancyEvidence, ...data.findings].every(row => !row.photoOriginal || row.photo), '原文件对应的照片预览');
  keyed(data.tenancyEvidence, row => row.id, '交接记录');
  requireValid(data.tenancyEvidence.every(validEvidence), '交接记录内容');
  const visits = keyed(data.visits, v => v.id, '到访');
  const checks = keyed(data.checks, c => c.id, '检查项');
  const findings = keyed(data.findings, f => f.id, '现场记录');
  const contracts = keyed(data.contracts, c => c.id, '合同版本');
  const items = keyed(data.contractItems, i => i.id, '核对项');
  if (h.riskBook) requireValid(riskBookReferencesValid(h.riskBook, data.contracts), '避坑记录的合同出处');
  if (h.riskBook) requireValid(validRiskProofs(h.riskBook, data), '避坑记录的现场或交接凭证');
  if (h.rentalLedger) requireValid(validLedgerReferences(h.rentalLedger, data), '账目凭证的房屋归属');
  for (const entry of h.phaseAcknowledgements ?? []) {
    const {versionId, questions} = entry.review;
    requireValid(contracts.has(versionId) && questions.length > 0, '阶段登记合同版本');
    keyed(questions, q => q.id, '阶段登记问题');
    for (const q of questions) {
      const item = items.get(q.id);
      requireValid(item?.versionId === versionId && q.revision <= item.revision &&
        (q.revision < item.revision || q.question === item.question), '阶段登记问题出处');
    }
  }
  keyed(data.contracts, c => String(c.number), '版本序号');
  keyed(data.todos, t => t.id, '待办');
  keyed(data.todos, t => JSON.stringify([t.source.kind, t.source.id]), '待办来源');
  keyed(data.analyses, a => a.versionId, '分析版本');
  keyed(data.contractItems.filter(i => i.promiseId), i => JSON.stringify([i.versionId, i.promiseId]), '核对项来源');
  requireValid(visits.has(h.visitId) && (!data.checkId || checks.get(data.checkId)?.visitId === h.visitId), '当前到访位置');
  requireValid(!h.revisitAt || stageOf(h) === '待复看', '房屋预约');
  requireValid(!h.lastRoomLayout || h.roomLayouts?.[h.lastRoomLayout], '布置方案');
  for (const visit of visits.values()) {
    const previous = visit.previousVisitId && visits.get(visit.previousVisitId);
    requireValid(!visit.previousVisitId || (previous && previous.endedAt !== undefined && previous.endedAt < visit.createdAt), '上次到访');
    requireValid((visit.endedAt === undefined) === (visit.decision === undefined) && (visit.endedAt ?? visit.createdAt) >= visit.createdAt, '离场记录');
    requireValid(!visit.revisitAt || visit.decision === '安排复看', '复看预约');
    for (const key of visit.departureSourceKeys ?? []) {
      let ref;
      try { ref = JSON.parse(key); } catch { throw new Error('备份中的离场来源无效。'); }
      requireValid(Array.isArray(ref) && ref.length === 3 && (ref[0] === 'check' || ref[0] === 'finding') && positive(ref[2]), '离场来源');
      const row = ref[0] === 'check' ? checks.get(ref[1]) : findings.get(ref[1]);
      requireValid(row && row.visitId === visit.id && row.revision >= ref[2], '离场来源');
    }
  }
  const checkVisits = new Set(data.checks.map(c => c.visitId));
  requireValid(data.visits.every(v => checkVisits.has(v.id)) && data.checks.every(c => visits.has(c.visitId)), '到访检查项');
  requireValid(data.findings.every(f => checks.get(f.checkId)?.visitId === f.visitId), '现场记录来源');
  const receipts = keyed(h.handoverReceipts ?? [], r => JSON.stringify([r.findingId, r.sourceRevision]), '交接验收');
  for (const r of receipts.values()) {
    const f = findings.get(r.findingId);
    requireValid(f && r.visitId === f.visitId && r.checkId === f.checkId && r.sourceCreatedAt === f.createdAt &&
      r.sourceRevision <= f.revision && r.checkTitle === checks.get(f.checkId)?.title, '交接验收来源');
    if (r.sourceRevision === f.revision) requireValid(f.kind === '对方承诺' && r.body === f.body && r.speaker === f.speaker, '交接承诺原话');
  }
  const segments = new Map(data.contracts.map(v => [v.id, keyed(v.segments, s => s.id, '合同段落')]));
  for (const version of contracts.values()) validateContract(version);

  function checkQuote(versionId: string, q?: Quote) {
    if (!q) return;
    const segment = segments.get(versionId)?.get(q.segmentId);
    requireValid(q.versionId === versionId && segment && q.start < q.end && q.end <= segment.text.length &&
      segment.text.slice(q.start, q.end) === q.text, '原句出处');
  }
  function checkDraft(versionId: string, d: ContractItemDraft) {
    requireValid(contracts.has(versionId), '核对项版本');
    checkQuote(versionId, d.quote);
    if (d.promiseId) {
      const finding = findings.get(d.promiseId);
      requireValid(finding && d.promiseRevision && d.promiseRevision <= finding.revision && d.comparison && !d.category &&
        (d.comparison === '当前材料未找到') === !d.quote, '现场记录关联');
      if (d.promiseRevision === finding.revision) requireValid((d.sourceKind ?? '对方承诺') === finding.kind, '现场记录分类');
    } else requireValid(d.category && !d.promiseRevision && !d.sourceKind && !d.comparison, '核对项分类');
  }
  function checkRange(versionId: string, ids: string[], range: string) {
    const version = contracts.get(versionId);
    const chosen = new Set(ids);
    requireValid(version && ids.length && ids.length === chosen.size && ids.every(i => segments.get(versionId)?.has(i)), '核对原文范围');
    const expected = version.scope === 'full' && ids.length < version.segments.length ? 'excerpt' : version.scope;
    requireValid(range === expected, '核对范围说明');
  }

  for (const i of items.values()) {
    checkDraft(i.versionId, i);
    requireValid(!i.sourceVisitId || (i.promiseId && findings.get(i.promiseId)?.visitId === i.sourceVisitId), '核对项到访出处');
    if (i.promiseId) {
      const source = findings.get(i.promiseId)!;
      requireValid((i.sourceCreatedAt === undefined || i.sourceCreatedAt === source.createdAt) &&
        (i.sourceCheckTitle === undefined || i.sourceCheckTitle === checks.get(source.checkId)?.title), '现场记录出处');
      if (source.revision === i.promiseRevision) requireValid((i.promiseText === undefined || i.promiseText === source.body) &&
        (i.promiseSpeaker === undefined || i.promiseSpeaker === source.speaker), '现场记录原话');
    } else requireValid(!i.sourceVisitId && i.sourceCreatedAt === undefined && i.sourceCheckTitle === undefined &&
      i.promiseText === undefined && i.promiseSpeaker === undefined, '核对项来源');
    if (i.analysis) checkRange(i.versionId, i.analysis.segmentIds, i.analysis.scope);
    keyed(i.history, e => e.id, '核实事件');
    for (const e of i.history) {
      checkQuote(i.versionId, e.quote);
      checkQuote(i.versionId, e.context?.quote);
      requireValid(!e.context || e.context.contentRevision <= (i.contentRevision ?? 1), '核实历史修订');
      requireValid(e.action === 'verify' ? e.basis && (e.basis === '合同原文' ? e.quote : !e.quote && e.note.trim()) : !e.basis && !e.quote, '人工核实依据');
    }
    requireValid(i.verified === (i.history.at(-1)?.action === 'verify'), '核实状态');
    keyed(i.replies ?? [], r => r.id, '答复');
    for (const reply of i.replies ?? []) {
      checkQuote(i.versionId, reply.context?.quote);
      requireValid(!reply.context || reply.context.contentRevision <= (i.contentRevision ?? 1), '答复历史修订');
    }
  }
  for (const t of data.todos) {
    const s = t.source;
    if (s.kind === 'contract') {
      const item = items.get(s.id);
      requireValid(t.versionId && !t.visitId && item?.versionId === t.versionId, '合同待办来源');
      requireValid(t.contentRevision === undefined || t.contentRevision === (item.contentRevision ?? 1), '合同待办修订');
      // Early v3 items kept replies only on the follow-up. Later writes mirror the same events to both stores.
      requireValid(item.replies === undefined || equalValue(item.replies, t.replies), '合同沟通答复');
    } else requireValid(t.visitId && !t.versionId && (s.kind === 'check' ? checks : findings).get(s.id)?.visitId === t.visitId, '现场待办来源');
    keyed(t.replies, r => r.id, '待办答复');
    for (const r of t.replies) {
      if (t.versionId) checkQuote(t.versionId, r.context?.quote);
      else requireValid(!r.context, '现场答复来源');
    }
  }
  for (const a of data.analyses) {
    checkRange(a.versionId, a.segmentIds, a.scope);
    const promises = keyed(a.promises, p => p.id, '分析承诺');
    const selected = new Set(a.segmentIds);
    for (const p of promises.values()) {
      const f = findings.get(p.id);
      requireValid(f && p.revision <= f.revision && (p.revision < f.revision || f.kind === '对方承诺'), '分析承诺出处');
    }
    keyed(a.candidates, c => c.key, '候选');
    keyed(a.accepted, e => e.key, '已采纳候选');
    for (const { draft } of a.candidates) {
      checkDraft(a.versionId, draft);
      requireValid((!draft.category || draft.quote) && (!draft.quote || selected.has(draft.quote.segmentId)) &&
        (!draft.promiseId || promises.get(draft.promiseId)?.revision === draft.promiseRevision), '分析候选出处');
    }
    requireValid(a.accepted.every(e => items.get(e.itemId)?.versionId === a.versionId), '已采纳核对项');
  }
}
