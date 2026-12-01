import { sameCosts, validCosts, type DecisionCosts } from './decision-model.ts';
import type { AnalysisSources, AnalysisResult, SavedAnalysis } from './analysis-model.ts';
import { openDB, type DBSchema, type IDBPTransaction } from 'idb';
import { databaseName } from './storage-context.ts';
import { handoverSource, isHandoverPromise } from './handover.ts';
import { newId } from './drafts.ts';
import {
  contractBlockReason, isLocalAppointment, isOccupancyPhase, isRentalTask, normalizeHouse,
  pendingContractCount, phaseLabels, phaseOf, phaseStages, stageOf, type HouseStage, type RentalPhase,
} from './rental-journey.ts';
import {
  attentionLevels, comparisons, contractCategories, evidenceKinds,
  type ContractEvidenceContext, type ContractInput, type ContractItem, type ContractItemDraft, type ContractVersion, type Quote, type Verification,
} from './contract-model.ts';
import {
  checklist, decisionStages, type Check, type CheckState, type Decision, type Finding, type FindingInput,
  type FollowUp, type House, type LayoutScheme, type RentalBudget, type RoomLayout, type SelectedSource, type SourceRef, type Visit, type ViewState,
} from './model.ts';

interface Location {
  houseId: string;
  visitId: string;
  checkId: string;
}

interface StoredVisit extends Visit {
  departureSourceKeys?: string[];
  previousVisitId?: string;
}

interface ViewingDatabase extends DBSchema {
  deletedHouses: { key: string; value: string };
  analyses: { key: string; value: SavedAnalysis; indexes: { byHouse: string } };
  houses: { key: string; value: House };
  visits: { key: string; value: StoredVisit; indexes: { byHouse: string } };
  checks: { key: string; value: Check; indexes: { byVisit: [string, string] } };
  findings: { key: string; value: Finding; indexes: { byVisit: [string, string] } };
  locations: { key: string; value: Location };
  todos: { key: string; value: FollowUp; indexes: { byHouse: string; bySource: [string, string, string] } };
  contracts: { key: string; value: ContractVersion; indexes: { byNumber: [string, number] } };
  contractItems: { key: string; value: ContractItem; indexes: { byVersion: [string, string]; byPromise: [string, string, string] } };
}

const houseRecordStores = ['visits', 'checks', 'findings', 'todos', 'contracts', 'contractItems', 'analyses'] as const;
const stores = ['houses', 'locations', 'deletedHouses', ...houseRecordStores] as const;
type Mode = 'readonly' | 'readwrite';
type Transaction<M extends Mode> = IDBPTransaction<ViewingDatabase, typeof stores, M>;
type Write = Transaction<'readwrite'>;

export function openViewingDatabase() {
  return openDB<ViewingDatabase>(databaseName, 6, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        db.createObjectStore('houses', { keyPath: 'id' });
        db.createObjectStore('visits', { keyPath: 'id' });
        db.createObjectStore('checks', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
        db.createObjectStore('findings', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
        db.createObjectStore('locations');
      }
      if (oldVersion < 2) {
        tx.objectStore('visits').createIndex('byHouse', 'houseId');
        const todos = db.createObjectStore('todos', { keyPath: 'id' });
        todos.createIndex('byHouse', 'houseId');
        todos.createIndex('bySource', ['houseId', 'source.kind', 'source.id'], { unique: true });
      }
      if (oldVersion < 4) db.createObjectStore('analyses', { keyPath: 'versionId' }).createIndex('byHouse', 'houseId');
      if (oldVersion < 3) {
        db.createObjectStore('contracts', { keyPath: 'id' }).createIndex('byNumber', ['houseId', 'number'], { unique: true });
        const items = db.createObjectStore('contractItems', { keyPath: 'id' });
        items.createIndex('byVersion', ['houseId', 'versionId']);
        items.createIndex('byPromise', ['houseId', 'versionId', 'promiseId'], { unique: true });
      }
      if (oldVersion < 5) db.createObjectStore('deletedHouses');
      if (oldVersion < 6) {
        try {
          let cursor = await tx.objectStore('houses').openCursor();
          while (cursor) {
            await cursor.update(normalizeHouse(cursor.value));
            cursor = await cursor.continue();
          }
        } catch { try { tx.abort(); } catch { /* The failed request already aborted the upgrade. */ } }
      }
    },
  });
}

async function transact<M extends Mode, T>(mode: M, work: (tx: Transaction<M>) => Promise<T>): Promise<T> {
  const db = await openViewingDatabase();
  try {
    const tx = db.transaction(stores, mode);
    try {
      const value = await work(tx);
      await tx.done;
      return value;
    } catch (error) {
      // A synchronous exception (for example while cloning a Blob) must also undo earlier writes.
      try { tx.abort(); } catch { /* The transaction may already have aborted. */ }
      await tx.done.catch(() => {});
      throw error;
    }
  } finally {
    db.close();
  }
}

function scopeError() {
  return new Error('房屋、到访或检查项已变更，请重新打开这套房。');
}

function changeError(name: 'ConflictError' | 'ReadOnlyError' | 'SourceChangedError', message: string) {
  const error = new Error(message);
  error.name = name;
  return error;
}

function conflictError() {
  return changeError('ConflictError', '另一页面已保存了更新。请查看已存内容，再决定如何修改。');
}

async function readVisit(tx: Write, houseId: string, visitId: string) {
  const house = await tx.objectStore('houses').get(houseId);
  const visit = await tx.objectStore('visits').get(visitId);
  if (!house || !visit || visit.houseId !== houseId) throw scopeError();
  return { house, visit };
}

async function requireOpenVisit(tx: Write, houseId: string, visitId: string) {
  const { house, visit } = await readVisit(tx, houseId, visitId);
  if (house.visitId !== visitId || visit.endedAt !== undefined) throw conflictError();
}

async function readCheck(tx: Write, houseId: string, visitId: string, id: string) {
  const check = await tx.objectStore('checks').get(id);
  if (!check || check.houseId !== houseId || check.visitId !== visitId) throw scopeError();
  return check;
}

async function requireOpenCheck(tx: Write, houseId: string, visitId: string, id: string) {
  await requireOpenVisit(tx, houseId, visitId);
  return readCheck(tx, houseId, visitId, id);
}

async function remember(tx: Write, houseId: string, visitId: string, checkId: string) {
  const location = { houseId, visitId, checkId };
  await tx.objectStore('locations').put(location, 'last');
  await tx.objectStore('locations').put(location, 'house/' + houseId);
}

async function visitChecks<M extends Mode>(tx: Transaction<M>, houseId: string, visitId: string) {
  const checks = await tx.objectStore('checks').index('byVisit').getAll([houseId, visitId]);
  return checks.sort((a, b) => a.order - b.order);
}

async function rememberedCheck<M extends Mode>(tx: Transaction<M>, house: House, checks: Check[]) {
  const last = await tx.objectStore('locations').get('house/' + house.id);
  return checks.find(check => check.id === last?.checkId)?.id ?? checks[0]?.id;
}

export async function loadView(houseId?: string): Promise<ViewState> {
  return transact('readonly', async tx => {
    const houses = (await tx.objectStore('houses').getAll())
      .map(normalizeHouse)
      .sort((a, b) => b.createdAt - a.createdAt);
    const last = await tx.objectStore('locations').get('last');
    const requested = houseId ?? last?.houseId ?? houses[0]?.id;
    const house = houses.find(candidate => candidate.id === requested);
    if (!house) return { houses, checks: [], findings: [], visits: [], todos: [], contracts: [], contractItems: [], analyses: [] };
    const history = await tx.objectStore('visits').index('byHouse').getAll(house.id);
    history.sort((a, b) => a.createdAt - b.createdAt);
    const visits = await Promise.all(history.map(async visit => {
      const checks = await visitChecks(tx, house.id, visit.id);
      const findings = await tx.objectStore('findings').index('byVisit').getAll([house.id, visit.id]);
      findings.sort((a, b) => a.createdAt - b.createdAt);
      return { visit, checks, findings };
    }));
    const current = visits.find(item => item.visit.id === house.visitId);
    if (!current) throw scopeError();
    const { checks, findings } = current;
    const todos = await tx.objectStore('todos').index('byHouse').getAll(house.id);
    todos.sort((a, b) => a.createdAt - b.createdAt);
    const checkId = await rememberedCheck(tx, house, checks);
    const contracts = await tx.objectStore('contracts').index('byNumber').getAll(contractRange(house.id));
    contracts.reverse();
    const byVersion = tx.objectStore('contractItems').index('byVersion');
    const savedItems = (await Promise.all(contracts.map(version => byVersion.getAll([house.id, version.id])))).flat();
    const contractTodos = new Map(todos.filter(t => t.source.kind === 'contract').map(t => [t.source.id, t]));
    const contractItems = savedItems.map(saved => {
      const linked = contractTodos.get(saved.id);
      const item = restoreItem(saved, linked);
      if (linked) linked.contentRevision = item.contentRevision;
      return item;
    });
    const analyses = await tx.objectStore('analyses').index('byHouse').getAll(house.id);
    analyses.sort((a, b) => b.updatedAt - a.updatedAt);
    return { houses, house, checks, findings, checkId, visits, todos, contracts, contractItems, analyses };
  });
}

function contractRange(houseId: string) {
  return IDBKeyRange.bound([houseId, 1], [houseId, Infinity]);
}

export interface HouseDeletionSummary {
  houseId: string;
  snapshot: string;
  visits: number;
  checks: number;
  findings: number;
  photos: number;
  contracts: number;
  segments: number;
  analyses: number;
  contractItems: number;
  todos: number;
  rentalPlans: number;
  layouts: number;
}

async function readDeletionScope<M extends Mode>(tx: Transaction<M>, houseId: string) {
  const house = await tx.objectStore('houses').get(houseId);
  if (!house) throw scopeError();
  // All second components in these compound indexes are strings or numbers, which sort before arrays.
  // Scoping the index itself also finds children left without a parent visit or version.
  const range = IDBKeyRange.bound([houseId], [houseId, []], false, true);
  const [visits, checks, findings, contracts, contractItems, analyses, todos] = await Promise.all([
    tx.objectStore('visits').index('byHouse').getAll(houseId),
    tx.objectStore('checks').index('byVisit').getAll(range),
    tx.objectStore('findings').index('byVisit').getAll(range),
    tx.objectStore('contracts').index('byNumber').getAll(range),
    tx.objectStore('contractItems').index('byVersion').getAll(range),
    tx.objectStore('analyses').index('byHouse').getAll(houseId),
    tx.objectStore('todos').index('byHouse').getAll(houseId),
  ]);
  const keys = {
    visits: visits.map(v => v.id), checks: checks.map(c => c.id), findings: findings.map(f => f.id),
    contracts: contracts.map(v => v.id), contractItems: contractItems.map(item => item.id),
    analyses: analyses.map(a => a.versionId), todos: todos.map(t => t.id),
  };
  // Versions are immutable. Item replies can be appended without changing the question revision.
  const snapshot = JSON.stringify([
    house.visitId, stageOf(house), house.revisitAt, visits.map(v => [v.id, v.endedAt, v.revisitAt]), keys.contracts,
    checks.map(c => [c.id, c.revision]), findings.map(f => [f.id, f.revision]),
    contractItems.map(i => [i.id, i.revision, i.replies?.length ?? 0]), todos.map(t => [t.id, t.revision]),
    analyses.map(a => [a.versionId, a.requestId, a.attemptId, a.status, a.updatedAt, a.accepted.length]),
    house.rentalTasks, house.handoverReceipts, house.rentalBudget, house.decisionCosts, house.roomLayouts, house.lastRoomLayout,
  ]);
  const summary: HouseDeletionSummary = {
    houseId, snapshot, visits: visits.length, checks: checks.length, findings: findings.length,
    photos: findings.filter(f => f.photo).length, contracts: contracts.length,
    segments: contracts.reduce((total, version) => total + version.segments.length, 0),
    analyses: analyses.length, contractItems: contractItems.length, todos: todos.length,
    rentalPlans: isOccupancyPhase(phaseOf(house)) || stageOf(house) === '租房准备' || house.revisitAt ||
      house.rentalBudget || house.handoverReceipts?.length || house.decisionCosts || Object.keys(house.rentalTasks ?? {}).length ? 1 : 0,
    layouts: Object.keys(house.roomLayouts ?? {}).length,
  };
  return { summary, keys };
}

export function getHouseDeletionSummary(houseId: string): Promise<HouseDeletionSummary> {
  return transact('readonly', async tx => (await readDeletionScope(tx, houseId)).summary);
}

export function listDeletedHouseIds(): Promise<string[]> {
  return transact('readonly', tx => tx.objectStore('deletedHouses').getAllKeys());
}

export function deleteHouse(houseId: string, expectedSummary: HouseDeletionSummary): Promise<void> {
  return transact('readwrite', async tx => {
    const changed = () => changeError('SourceChangedError', '房屋资料已有变化，请重新查看删除范围。');
    if (expectedSummary.houseId !== houseId) throw changed();
    const deleted = tx.objectStore('deletedHouses');
    if (await deleted.getKey(houseId) !== undefined) return;
    const { summary, keys } = await readDeletionScope(tx, houseId);
    if ((Object.keys(summary) as (keyof HouseDeletionSummary)[]).some(key => expectedSummary[key] !== summary[key])) {
      throw changed();
    }
    for (const name of houseRecordStores) {
      const store = tx.objectStore(name);
      for (const key of keys[name]) await store.delete(key);
    }
    const locations = tx.objectStore('locations');
    await locations.delete('house/' + houseId);
    if ((await locations.get('last'))?.houseId === houseId) await locations.delete('last');
    await tx.objectStore('houses').delete(houseId);
    await deleted.add(houseId, houseId);
  });
}

export async function createHouse(id: string, visitId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('请填写房源简称。');
  if (!id || !visitId) throw scopeError();
  await transact('readwrite', async tx => {
    if (await tx.objectStore('deletedHouses').getKey(id) !== undefined) throw scopeError();
    const houses = tx.objectStore('houses');
    const existing = await houses.get(id);
    if (existing) {
      if (existing.visitId !== visitId || existing.name !== trimmed) throw scopeError();
      await requireOpenVisit(tx, id, visitId);
      const checkId = await rememberedCheck(tx, existing, await visitChecks(tx, id, visitId));
      if (!checkId) throw scopeError();
      await remember(tx, id, visitId, checkId);
      return;
    }
    if (await tx.objectStore('visits').get(visitId)) throw scopeError();
    const createdAt = Date.now();
    await houses.add({ id, visitId, name: trimmed, createdAt, stage: '看房中' });
    await tx.objectStore('visits').add({ id: visitId, houseId: id, createdAt });
    const checks = checklist.map(([title, hint], order): Check => ({
      id: visitId + '/' + order, houseId: id, visitId, title, hint, order, status: '未查', revision: 1,
    }));
    for (const check of checks) await tx.objectStore('checks').add(check);
    await remember(tx, id, visitId, checks[0].id);
  });
}

export async function selectHouse(houseId: string, checkId?: string): Promise<void> {
  await transact('readwrite', async tx => {
    const house = await tx.objectStore('houses').get(houseId);
    if (!house) throw scopeError();
    const checks = await visitChecks(tx, houseId, house.visitId);
    const id = checkId ?? await rememberedCheck(tx, house, checks);
    if (!checks.some(check => check.id === id) || !id) throw scopeError();
    await remember(tx, houseId, house.visitId, id);
  });
}

export async function loadRoomLayoutHouse(houseId: string): Promise<House> {
  return transact('readonly', async tx => {
    const house = await tx.objectStore('houses').get(houseId);
    if (!house) throw scopeError();
    return normalizeHouse(house);
  });
}

function updateRentalPlan(houseId: string, change: (house: House) => Partial<House> | undefined): Promise<void> {
  return transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(houseId);
    if (!house) throw scopeError();
    const patch = change(house);
    if (patch) await houses.put({ ...house, ...patch });
  });
}

export function setRentalPhase(houseId: string, next: RentalPhase, expected: RentalPhase | HouseStage) {
  return transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(houseId);
    if (!house) throw scopeError();
    if (!Object.hasOwn(phaseLabels, next)) throw new Error('请选择租房阶段。');
    const current = stageOf(house);
    if (current === '已放弃') throw conflictError();
    if (phaseOf(house) === next) return;
    const expectedStage = Object.hasOwn(phaseStages, expected) ? phaseStages[expected as RentalPhase] : expected;
    if (current !== expectedStage) throw conflictError();
    if (isOccupancyPhase(next)) {
      const latest = await latestContract(tx, houseId);
      if (latest) {
        const items = await tx.objectStore('contractItems').index('byVersion').getAll([houseId, latest.primaryKey]);
        const count = pendingContractCount(items, latest.primaryKey);
        if (count) throw new Error(contractBlockReason(count));
      }
    }
    const visit = await tx.objectStore('visits').get(house.visitId);
    if (!visit || visit.houseId !== house.id) throw scopeError();
    const stage = next === 'viewing' && visit.endedAt !== undefined ? '待复看' : phaseStages[next];
    const { revisitAt, ...record } = normalizeHouse(house);
    await houses.put({ ...record, stage });
  });
}

export function setRevisitAppointment(houseId: string, visitId: string, next: string | undefined, expected: string | undefined) {
  return updateRentalPlan(houseId, house => {
    if (house.visitId !== visitId || stageOf(house) !== '待复看') throw conflictError();
    if (next !== undefined && !isLocalAppointment(next)) throw new Error('请填写有效的复看日期和时间。');
    if (house.revisitAt === next) return;
    if (house.revisitAt !== expected) throw conflictError();
    return { revisitAt: next };
  });
}

export function setHandoverAccepted(houseId: string, findingId: string, sourceRevision: number, accepted: boolean, expectedRevision: number) {
  return transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(houseId);
    if (!house || typeof accepted !== 'boolean') throw scopeError();
    if (stageOf(house) !== '刚刚入住') throw conflictError();
    const receipts = house.handoverReceipts ?? [];
    const previous = receipts.find(row => row.findingId === findingId && row.sourceRevision === sourceRevision);
    if (previous?.accepted === accepted && previous.revision === expectedRevision + 1) return;
    if ((previous?.revision ?? 0) !== expectedRevision) throw conflictError();
    const finding = await tx.objectStore('findings').get(findingId);
    if (!finding || finding.houseId !== houseId || finding.revision !== sourceRevision || !isHandoverPromise(finding)) {
      throw changeError('SourceChangedError', '这条承诺已有更新，请重新核对原话。');
    }
    if (accepted === (previous?.accepted ?? false)) return;
    const check = await readCheck(tx, houseId, finding.visitId, finding.checkId);
    const receipt = { ...handoverSource(finding, check), accepted, revision: expectedRevision + 1, updatedAt: Date.now() };
    await houses.put({ ...house, handoverReceipts: [...receipts.filter(row => row !== previous), receipt] });
  });
}

export function setRentalTask(houseId: string, phase: RentalPhase, taskId: string, done: boolean) {
  return updateRentalPlan(houseId, house => {
    if (stageOf(house) === '已放弃' || phaseOf(house) !== phase) throw conflictError();
    if (!isRentalTask(phase, taskId) || typeof done !== 'boolean') throw scopeError();
    const key = phase + '/' + taskId;
    const tasks = { ...house.rentalTasks };
    if (Boolean(tasks[key]) === done) return;
    if (done) tasks[key] = true;
    else delete tasks[key];
    return { rentalTasks: tasks };
  });
}

function sameBudget(a?: RentalBudget, b?: RentalBudget) {
  return a?.rent === b?.rent && a?.deposit === b?.deposit && a?.extras === b?.extras;
}

export function setRentalBudget(houseId: string, budget: RentalBudget, expected: RentalBudget | undefined) {
  return updateRentalPlan(houseId, house => {
    const { rent, deposit, extras } = budget;
    if (phaseOf(house) !== 'prepare') throw conflictError();
    if (![rent, deposit, extras].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 9999999)) throw new Error('请输入有效的预算金额。');
    if (sameBudget(house.rentalBudget, budget)) return;
    if (!sameBudget(house.rentalBudget, expected)) throw conflictError();
    return { rentalBudget: { rent, deposit, extras } };
  });
}

export function saveRoomLayout(houseId: string, scheme: LayoutScheme, record: RoomLayout, expectedTime: number | null) {
  return updateRentalPlan(houseId, house => {
    const ids = ['bed', 'wardrobe', 'desk', 'table'];
    if (!['reading', 'flow'].includes(scheme) || record.version !== 1 || !Number.isSafeInteger(record.time) ||
        !record.positions || Object.keys(record.positions).length !== ids.length || !ids.every(id => {
          const p = record.positions[id];
          return p && Number.isInteger(p.x) && Number.isInteger(p.y) && [0, 90, 180, 270].includes(p.r);
        })) throw new Error('布置方案数据无效。');
    const before = house.roomLayouts?.[scheme];
    if (record.time === before?.time && ids.every(id => {
      const a = before.positions[id], b = record.positions[id];
      return a.x === b.x && a.y === b.y && a.r === b.r;
    })) return;
    if ((before?.time ?? null) !== expectedTime || record.time <= (expectedTime ?? 0)) throw conflictError();
    return { roomLayouts: { ...house.roomLayouts, [scheme]: record }, lastRoomLayout: scheme };
  });
}
export async function addCheck(houseId: string, visitId: string, id: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('请填写检查项名称。');
  if (!id) throw scopeError();
  await transact('readwrite', async tx => {
    await requireOpenVisit(tx, houseId, visitId);
    const checks = tx.objectStore('checks');
    const existing = await checks.get(id);
    if (existing) {
      if (existing.houseId !== houseId || existing.visitId !== visitId || existing.title !== trimmed) throw scopeError();
    } else {
      const sameVisit = await checks.index('byVisit').getAll([houseId, visitId]);
      const order = sameVisit.reduce((next, check) => Math.max(next, check.order + 1), 0);
      await checks.add({ id, houseId, visitId, title: trimmed, hint: '', order, status: '未查', revision: 1 });
    }
    await remember(tx, houseId, visitId, id);
  });
}

export async function saveDecisionCosts(id: string, costs: DecisionCosts, expected?: DecisionCosts) {
  if (!validCosts(costs)) throw new Error('请填写有效的费用和用量。');
  await transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(id);
    if (!house) throw scopeError();
    if (sameCosts(house.decisionCosts, costs)) return;
    if (!sameCosts(house.decisionCosts, expected)) throw conflictError();
    await houses.put({ ...house, decisionCosts: costs });
  });
}

export async function setCheckDefect(check: Check, value: string) {
  if (value.length > 160) throw new Error('硬伤说明最多 160 字。');
  await transact('readwrite', async tx => {
    const current = await requireOpenCheck(tx, check.houseId, check.visitId, check.id);
    if (current.defect === value) return;
    if (current.revision !== check.revision) throw conflictError();
    await tx.objectStore('checks').put({ ...current, defect: value, revision: current.revision + 1 });
  });
}

export async function setStatus(check: Check, status: CheckState): Promise<void> {
  await transact('readwrite', async tx => {
    const current = await requireOpenCheck(tx, check.houseId, check.visitId, check.id);
    if (current.revision !== check.revision) {
      if (current.revision === check.revision + 1 && current.status === status) return;
      throw conflictError();
    }
    if (current.status !== status) {
      await tx.objectStore('checks').put({ ...current, status, revision: current.revision + 1 });
    }
  });
}

async function sameBlob(stored?: Blob, submitted?: Blob) {
  if (!stored || !submitted) return stored === submitted;
  if (stored.type !== submitted.type || stored.size !== submitted.size) return false;
  const [first, second] = await Promise.all([stored.arrayBuffer(), submitted.arrayBuffer()]);
  const other = new Uint8Array(second);
  return new Uint8Array(first).every((value, index) => value === other[index]);
}

export async function saveFinding(input: FindingInput, expectedRevision: number): Promise<void> {
  const body = input.body.trim();
  if (!body) throw new Error('请填写现场记录。');
  if (!input.id) throw scopeError();
  const speaker = input.kind === '对方承诺' ? input.speaker.trim() : '';
  const retry = await transact('readwrite', async tx => {
    await requireOpenCheck(tx, input.houseId, input.visitId, input.checkId);
    const findings = tx.objectStore('findings');
    const stored = await findings.get(input.id);
    if (stored && (stored.houseId !== input.houseId || stored.visitId !== input.visitId || stored.checkId !== input.checkId)) {
      throw scopeError();
    }
    if (expectedRevision !== (stored?.revision ?? 0)) {
      if (stored && expectedRevision + 1 === stored.revision && stored.body === body &&
          stored.kind === input.kind && stored.speaker === speaker) return stored;
      throw conflictError();
    }
    const now = Date.now();
    await findings.put({ ...input, body, speaker, createdAt: stored?.createdAt ?? now, updatedAt: now, revision: expectedRevision + 1 });
  });
  // Blob reads are asynchronous and would let an IndexedDB transaction close.
  // A matching retry is read-only, so compare its immutable snapshot after completion.
  if (retry && !await sameBlob(retry.photo, input.photo)) throw conflictError();
}

async function sourceText(tx: Write, houseId: string, visitId: string, source: SourceRef) {
  if (source.kind === 'check') {
    const check = await readCheck(tx, houseId, visitId, source.id);
    return { label: check.title, context: '检查项 · ' + check.status, revision: check.revision };
  }
  if (source.kind !== 'finding') throw scopeError();
  const finding = await tx.objectStore('findings').get(source.id);
  if (!finding || finding.houseId !== houseId || finding.visitId !== visitId) throw scopeError();
  const check = await readCheck(tx, houseId, visitId, finding.checkId);
  const context = [finding.kind, check.title, finding.speaker].filter(Boolean).join(' · ');
  return { label: finding.body, context, revision: finding.revision };
}

async function ensureFollowUp(tx: Write, houseId: string, visitId: string, source: SourceRef | SelectedSource) {
  const { label, context, revision } = await sourceText(tx, houseId, visitId, source);
  if ('revision' in source && source.revision !== revision) {
    throw changeError('SourceChangedError', '选中的现场记录或检查状态已有更新，请重新查看并勾选。');
  }
  const todos = tx.objectStore('todos');
  const existing = await todos.index('bySource').get([houseId, source.kind, source.id]);
  if (existing) {
    if (existing.visitId !== visitId) throw scopeError();
    return;
  }
  await todos.add({
    id: newId(), houseId, visitId, source: { kind: source.kind, id: source.id }, label, context,
    done: false, revision: 1, replies: [], createdAt: Date.now(),
  });
}

export async function finishVisit(
  houseId: string, visitId: string, decision: Decision, sources: SelectedSource[], revisitAt?: string, expectedStage?: HouseStage,
): Promise<void> {
  if (!Object.hasOwn(decisionStages, decision)) throw new Error('请选择离场决定。');
  if (revisitAt !== undefined && (decision !== '安排复看' || !isLocalAppointment(revisitAt))) {
    throw new Error('请为「安排复看」填写有效的本地日期和时间。');
  }
  const selection = new Map(sources.map(({ kind, id, revision }) =>
    [JSON.stringify([kind, id, revision]), { kind, id, revision }] as const));
  const keys = [...selection.keys()].sort();
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, visitId);
    if (visit.endedAt !== undefined) {
      // Later additions to the checklist must not change which departure request can be retried.
      const saved = visit.departureSourceKeys;
      if (decision === visit.decision && visit.revisitAt === revisitAt &&
          saved?.length === keys.length && saved.every((key, i) => key === keys[i])) return;
      throw conflictError();
    }
    if (house.visitId !== visitId) throw scopeError();
    const current = stageOf(house);
    if (current === '已放弃' || isOccupancyPhase(phaseOf(house)) || (expectedStage && current !== expectedStage)) throw conflictError();
    for (const source of selection.values()) await ensureFollowUp(tx, houseId, visitId, source);
    const endedAt = Math.max(Date.now(), visit.createdAt);
    await tx.objectStore('visits').put({ ...visit, decision, endedAt, revisitAt, departureSourceKeys: keys });
    await tx.objectStore('houses').put({ ...normalizeHouse(house), stage: decisionStages[decision], revisitAt });
  });
}

export async function addFollowUp(houseId: string, visitId: string, source: SourceRef): Promise<void> {
  await transact('readwrite', async tx => {
    const { visit } = await readVisit(tx, houseId, visitId);
    if (visit.endedAt === undefined) throw new Error('请先完成本次看房的离场回顾。');
    await ensureFollowUp(tx, houseId, visitId, { kind: source.kind, id: source.id });
  });
}

export async function startRevisit(houseId: string, previousVisitId: string, nextVisitId: string, expectedStage?: HouseStage): Promise<void> {
  if (!nextVisitId || previousVisitId === nextVisitId) throw scopeError();
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, previousVisitId);
    const visits = tx.objectStore('visits');
    const existing = await visits.get(nextVisitId);
    if (existing) {
      if (existing.houseId === houseId && existing.previousVisitId === previousVisitId) return;
      throw scopeError();
    }
    const stage = stageOf(house);
    if (house.visitId !== previousVisitId || visit.endedAt === undefined || stage === '已放弃' ||
        isOccupancyPhase(phaseOf(house)) || (expectedStage && stage !== expectedStage)) throw conflictError();
    const previous = await visitChecks(tx, houseId, previousVisitId);
    if (!previous.length) throw scopeError();
    // Keep the timeline ordered even when two visits share a clock tick or the device clock moves back.
    const createdAt = Math.max(Date.now(), visit.endedAt + 1);
    await visits.add({ id: nextVisitId, houseId, previousVisitId, createdAt });
    const checks = previous.map((check): Check => ({
      ...check, id: newId(), visitId: nextVisitId, status: '未查', revision: 1,
    }));
    for (const check of checks) await tx.objectStore('checks').add(check);
    const { revisitAt, ...record } = normalizeHouse(house);
    await tx.objectStore('houses').put({ ...record, visitId: nextVisitId, stage: '看房中' });
    await remember(tx, houseId, nextVisitId, checks[0].id);
  });
}

export async function restoreHouse(houseId: string, visitId: string): Promise<void> {
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, visitId);
    if (house.visitId !== visitId || visit.decision !== '放弃此房') throw conflictError();
    if (stageOf(house) === '待复看') return;
    if (stageOf(house) !== '已放弃') throw conflictError();
    await tx.objectStore('houses').put({ ...normalizeHouse(house), stage: '待复看' });
  });
}

async function readTodo(tx: Write, houseId: string, todoId: string) {
  const todo = await tx.objectStore('todos').get(todoId);
  if (!todo || todo.houseId !== houseId) throw scopeError();
  if (todo.source.kind === 'contract') {
    if (!todo.versionId) throw scopeError();
    await requireLatestContract(tx, houseId, todo.versionId);
  }
  return todo;
}

export async function setTodoDone(houseId: string, todoId: string, done: boolean, expectedRevision: number): Promise<void> {
  await transact('readwrite', async tx => {
    const todo = await readTodo(tx, houseId, todoId);
    if (todo.revision !== expectedRevision) {
      if (todo.revision === expectedRevision + 1 && todo.done === done) return;
      throw conflictError();
    }
    if (todo.done !== done) {
      await tx.objectStore('todos').put({ ...todo, done, revision: todo.revision + 1 });
    }
  });
}

export async function appendReply(houseId: string, todoId: string, replyId: string, body: string, expectedContentRevision?: number): Promise<void> {
  const trimmed = body.trim();
  if (!trimmed) throw new Error('请填写对方的答复。');
  if (!replyId) throw scopeError();
  await transact('readwrite', async tx => {
    const todo = await readTodo(tx, houseId, todoId);
    if (todo.versionId) {
      const { item } = await currentItem(tx, houseId, todo.versionId, todo.source.id);
      // Four-argument callers saw the original question. An edited question needs explicit confirmation.
      await appendContractReply(tx, item, todo, replyId, trimmed, expectedContentRevision ?? 1);
      return;
    }
    const existing = todo.replies.find(reply => reply.id === replyId);
    if (existing) {
      if (existing.body !== trimmed) throw conflictError();
      return;
    }
    const reply = { id: replyId, body: trimmed, createdAt: Date.now() };
    await tx.objectStore('todos').put({ ...todo, replies: [...todo.replies, reply], revision: todo.revision + 1 });
  });
}

function validateContract(input: ContractInput) {
  const { source, scope, segments, pageCount, failedPages = [] } = input;
  if (!segments.length || segments.some(s => !s.id || !s.text.trim()) ||
      new Set(segments.map(s => s.id)).size !== segments.length) {
    throw new Error('请提供带有唯一段落位置的可读合同文字。');
  }
  if (source === 'paste') {
    if ((scope !== 'full' && scope !== 'excerpt') || segments.some(s => s.page !== undefined) ||
        pageCount !== undefined || failedPages.length || input.originalFile) {
      throw new Error('请确认粘贴合同的段落和核对范围。');
    }
    return;
  }
  if (source !== 'pdf' || !pageCount || !Number.isSafeInteger(pageCount) || pageCount < 1 ||
      !input.originalFile || !['full', 'excerpt', 'partial'].includes(scope)) {
    throw new Error('请重新选择 PDF 并确认可读取的页码。');
  }
  const pageInRange = (page: number | undefined) => page !== undefined && Number.isInteger(page) && page >= 1 && page <= pageCount;
  const read = new Set(segments.map(s => s.page));
  const failed = new Set(failedPages.map(f => f.page));
  if (segments.some(s => !pageInRange(s.page)) || failedPages.some(f => !pageInRange(f.page) || !f.reason.trim() || read.has(f.page)) ||
      failed.size !== failedPages.length || read.size + failed.size !== pageCount || (scope === 'partial') !== (failed.size > 0)) {
    throw new Error('可读页与未读取页必须覆盖所选 PDF，并与核对范围一致。');
  }
}

// Compare immutable import fields in a fixed order, independent of the caller's object layout.
function sameMaterial(a: ContractInput, b: ContractInput) {
  const failedA = a.failedPages ?? [];
  const failedB = b.failedPages ?? [];
  return a.source === b.source && a.scope === b.scope && a.filename === b.filename && a.pageCount === b.pageCount &&
    a.segments.length === b.segments.length && a.segments.every((seg, i) =>
      seg.id === b.segments[i].id && seg.page === b.segments[i].page && seg.text === b.segments[i].text) &&
    failedA.length === failedB.length && failedA.every((f, i) => f.page === failedB[i].page && f.reason === failedB[i].reason);
}

function latestContract(tx: Write, houseId: string) {
  return tx.objectStore('contracts').index('byNumber').openKeyCursor(contractRange(houseId), 'prev');
}

export async function createContract(houseId: string, versionId: string, input: ContractInput): Promise<void> {
  validateContract(input);
  const retry = await transact('readwrite', async tx => {
    if (!versionId || !await tx.objectStore('houses').getKey(houseId)) throw scopeError();
    const versions = tx.objectStore('contracts');
    const existing = await versions.get(versionId);
    if (existing) {
      if (existing.houseId !== houseId || !sameMaterial(existing, input)) throw conflictError();
      return existing;
    }
    const latest = await latestContract(tx, houseId);
    await versions.add({ ...input, id: versionId, houseId, number: (latest?.key[1] ?? 0) + 1, createdAt: Date.now() });
  });
  // File reads would close the transaction. The already-saved version compared here is immutable.
  if (retry && !await sameBlob(retry.originalFile, input.originalFile)) throw conflictError();
}

async function requireLatestContract(tx: Write, houseId: string, versionId: string) {
  if ((await latestContract(tx, houseId))?.primaryKey !== versionId) {
    throw changeError('ReadOnlyError', '此版本已有新版，旧版仅可查看。');
  }
}

async function currentContract(tx: Write, houseId: string, versionId: string) {
  const version = await tx.objectStore('contracts').get(versionId);
  if (!version || version.houseId !== houseId || !await tx.objectStore('houses').getKey(houseId)) throw new Error('合同版本与房屋不匹配，请重新打开。');
  await requireLatestContract(tx, houseId, versionId);
  return version;
}

function validateQuote(version: ContractVersion, quote: Quote) {
  const segment = version.segments.find(s => s.id === quote.segmentId);
  if (quote.versionId !== version.id || !segment || !Number.isInteger(quote.start) || !Number.isInteger(quote.end) ||
      quote.start < 0 || quote.end <= quote.start || quote.end > segment.text.length ||
      !quote.text.trim() || segment.text.slice(quote.start, quote.end) !== quote.text) {
    throw new Error('所选原句与本版合同文字或位置不符，请重新定位。');
  }
}

function sameQuote(a?: Quote, b?: Quote) {
  if (!a || !b) return a === b;
  return a.versionId === b.versionId && a.segmentId === b.segmentId && a.start === b.start && a.end === b.end && a.text === b.text;
}

function sameItemContent(a: ContractItemDraft, b: ContractItemDraft) {
  return a.question === b.question && a.category === b.category &&
    a.promiseId === b.promiseId && a.promiseRevision === b.promiseRevision &&
    (a.sourceKind ?? '对方承诺') === (b.sourceKind ?? '对方承诺') && a.comparison === b.comparison && sameQuote(a.quote, b.quote);
}

// Early v3 records stored answers only on the linked follow-up, without point-in-time context.
function restoreItem(item: ContractItem, linked?: FollowUp): ContractItem {
  return { ...item, contentRevision: item.contentRevision ?? 1, replies: item.replies ?? linked?.replies ?? [] };
}

function evidenceContext(item: ContractItem): ContractEvidenceContext {
  const { question, contentRevision, category, comparison, promiseText, sourceKind, quote } = item;
  return { question, contentRevision, category, comparison, promiseText, sourceKind, quote };
}

function validateItem(version: ContractVersion, draft: ContractItemDraft) {
  if (!draft.question || !attentionLevels.includes(draft.attention)) throw new Error('请填写待问问题并选择关注程度。');
  if (draft.quote) validateQuote(version, draft.quote);
  if (draft.promiseId) {
    if (draft.category !== undefined || !draft.comparison || !comparisons.includes(draft.comparison) || !draft.promiseRevision) {
      throw new Error('请确认要核对的现场记录及对照结果。');
    }
    if ((draft.comparison === '当前材料未找到') === Boolean(draft.quote)) {
      throw new Error('请选择与对照结果相符的原句或材料范围。');
    }
  } else if (!draft.category || !contractCategories.includes(draft.category) ||
      draft.promiseId !== undefined || draft.promiseRevision !== undefined || draft.sourceKind !== undefined || draft.comparison !== undefined) {
    throw new Error('请选择这条待问问题的类别。');
  }
}

async function promiseSnapshot(tx: Write, houseId: string, draft: ContractItemDraft, stored?: ContractItem) {
  if (!draft.promiseId) return {};
  const kind = draft.sourceKind ?? '对方承诺';
  if (stored?.promiseId === draft.promiseId && stored.promiseRevision === draft.promiseRevision) {
    if ((stored.sourceKind ?? '对方承诺') !== kind) throw scopeError();
    const { promiseText, promiseSpeaker, sourceVisitId, sourceCreatedAt, sourceCheckTitle } = stored;
    return { promiseText, promiseSpeaker, sourceVisitId, sourceCreatedAt, sourceCheckTitle };
  }
  const finding = await tx.objectStore('findings').get(draft.promiseId);
  if (!finding || finding.houseId !== houseId || finding.kind !== kind || finding.revision !== draft.promiseRevision) {
    throw changeError('SourceChangedError', '现场记录已变更或不属于此房，请重新选择。');
  }
  const check = await readCheck(tx, houseId, finding.visitId, finding.checkId);
  return { promiseText: finding.body, promiseSpeaker: finding.speaker, sourceVisitId: finding.visitId,
    sourceCreatedAt: finding.createdAt, sourceCheckTitle: check.title };
}

export async function saveContractItem(houseId: string, versionId: string, itemId: string, input: ContractItemDraft, expectedRevision: number): Promise<void> {
  // Only accept editable fields. Ownership, snapshots and verification history come from storage.
  const { attention, category, promiseId, promiseRevision, sourceKind, comparison, quote } = input;
  const draft = { question: input.question.trim(), attention, category, promiseId, promiseRevision, sourceKind, comparison, quote };
  await transact('readwrite', async tx => {
    const version = await currentContract(tx, houseId, versionId);
    validateItem(version, draft);
    const items = tx.objectStore('contractItems');
    const saved = await items.get(itemId);
    if (!itemId || (saved && (saved.houseId !== houseId || saved.versionId !== versionId))) throw scopeError();
    const todos = tx.objectStore('todos');
    const linked = saved && await todos.index('bySource').get([houseId, 'contract', itemId]);
    const stored = saved && restoreItem(saved, linked);
    if (expectedRevision !== (stored?.revision ?? 0)) {
      if (stored?.revision === expectedRevision + 1 && stored.attention === draft.attention && sameItemContent(stored, draft)) return;
      throw conflictError();
    }
    if (stored?.verified) throw new Error('请先重新打开这条已核实的问题，再修改关联或问法。');
    const snapshot = await promiseSnapshot(tx, houseId, draft, stored);
    if (promiseId) {
      const linked = await items.index('byPromise').getKey([houseId, versionId, promiseId]);
      if (linked && linked !== itemId) throw changeError('ConflictError', '本版本已有这条现场记录的核对项，请打开已有记录。');
    }
    const item: ContractItem = {
      ...draft, ...snapshot, id: itemId, houseId, versionId,
      analysis: stored?.analysis && {
        ...stored.analysis, edited: stored.analysis.edited || !sameItemContent(stored, draft) || stored.attention !== draft.attention,
      },
      verified: false, history: stored?.history ?? [], revision: expectedRevision + 1,
      replies: stored?.replies ?? [],
      contentRevision: stored ? stored.contentRevision + (sameItemContent(stored, draft) ? 0 : 1) : 1,
    };
    await items.put(item);
    if (linked) {
      const context = contractTodoContext(version, item);
      if (linked.contentRevision !== item.contentRevision) {
        await todos.put({ ...linked, label: item.question, context, contentRevision: item.contentRevision, revision: linked.revision + 1 });
      }
    }
  });
}

async function currentItem(tx: Write, houseId: string, versionId: string, itemId: string) {
  const version = await currentContract(tx, houseId, versionId);
  const item = await tx.objectStore('contractItems').get(itemId);
  if (!item || item.houseId !== houseId || item.versionId !== versionId) throw new Error('核对项与当前合同不匹配。');
  const linked = await tx.objectStore('todos').index('bySource').get([houseId, 'contract', itemId]);
  return { version, item: restoreItem(item, linked), linked };
}

export async function recordVerification(
  houseId: string, versionId: string, itemId: string, event: Omit<Verification, 'createdAt'>, expectedRevision: number,
): Promise<void> {
  await transact('readwrite', async tx => {
    const { version, item } = await currentItem(tx, houseId, versionId, itemId);
    const { id, action, basis } = event;
    const note = event.note.trim();
    const existing = item.history.find(entry => entry.id === id);
    let quote = event.quote;
    if (!id) throw new Error('核实记录缺少操作标识。');
    if (action === 'verify') {
      if (!basis || !evidenceKinds.includes(basis)) throw new Error('请选择核实依据。');
      if (basis === '合同原文') {
        quote ??= existing?.quote ?? item.quote;
        if (!quote) throw new Error('请选择用于核实的合同原句。');
        validateQuote(version, quote);
      } else if (quote || !note) {
        throw new Error('请填写本次沟通的具体依据。');
      }
    } else if (action !== 'reopen' || basis || quote) {
      throw new Error('核实记录的动作与依据不符。');
    }
    if (existing) {
      if (existing.action === action && existing.basis === basis && existing.note === note && sameQuote(existing.quote, quote)) return;
      throw conflictError();
    }
    if (item.revision !== expectedRevision || (action === 'reopen' && !item.verified)) throw conflictError();
    const entry: Verification = { id, action, basis, quote, note, createdAt: Date.now(), context: evidenceContext(item) };
    await tx.objectStore('contractItems').put({
      ...item, verified: action === 'verify', history: [...item.history, entry], revision: item.revision + 1,
    });
  });
}

async function appendContractReply(
  tx: Write, item: ContractItem, linked: FollowUp | undefined, replyId: string, body: string, expectedContentRevision: number,
) {
  const existing = item.replies.find(reply => reply.id === replyId);
  if (existing) {
    if (existing.body !== body || (existing.context && existing.context.contentRevision !== expectedContentRevision)) throw conflictError();
    return;
  }
  if (item.contentRevision !== expectedContentRevision) {
    throw changeError('SourceChangedError', '问题或关联原句已有更新，请查看后再记录答复。');
  }
  const reply = { id: replyId, body, createdAt: Date.now(), context: evidenceContext(item) };
  const replies = [...item.replies, reply];
  await tx.objectStore('contractItems').put({ ...item, replies });
  if (linked) await tx.objectStore('todos').put({ ...linked, contentRevision: item.contentRevision, replies, revision: linked.revision + 1 });
}

export async function recordContractReply(
  houseId: string, versionId: string, itemId: string, replyId: string, body: string, expectedContentRevision: number,
): Promise<void> {
  const trimmed = body.trim();
  if (!trimmed) throw new Error('请填写对方的答复。');
  if (!replyId) throw scopeError();
  await transact('readwrite', async tx => {
    const { item, linked } = await currentItem(tx, houseId, versionId, itemId);
    await appendContractReply(tx, item, linked, replyId, trimmed, expectedContentRevision);
  });
}

function contractTodoContext(version: ContractVersion, item: ContractItem) {
  const segments = version.segments;
  const index = item.quote ? segments.findIndex(s => s.id === item.quote?.segmentId) : -1;
  const location = index < 0 ? undefined : version.source === 'pdf' ? '第 ' + segments[index].page + ' 页' : '第 ' + (index + 1) + ' 段';
  return ['合同 V' + version.number, item.comparison ?? item.category, location].filter(Boolean).join(' · ');
}

export async function addContractTodo(houseId: string, versionId: string, itemId: string, expectedRevision: number): Promise<void> {
  await transact('readwrite', async tx => {
    const { version, item, linked } = await currentItem(tx, houseId, versionId, itemId);
    const todos = tx.objectStore('todos');
    if (linked) return;
    if (item.revision !== expectedRevision) throw conflictError();
    await todos.add({
      id: newId(), houseId, versionId, source: { kind: 'contract', id: itemId }, label: item.question,
      context: contractTodoContext(version, item), contentRevision: item.contentRevision,
      done: false, revision: 1, replies: item.replies, createdAt: Date.now(),
    });
  });
}

async function checkAnalysisSources(tx: Write, sources: AnalysisSources) {
  const version = await currentContract(tx, sources.houseId, sources.versionId);
  const selected = new Set(sources.segmentIds);
  const included = version.segments.filter(s => selected.has(s.id));
  const expectedScope = version.scope === 'full' && included.length < version.segments.length ? 'excerpt' : version.scope;
  if (!included.length || included.length !== sources.segmentIds.length || expectedScope !== sources.scope ||
      included.some((s, index) => s.id !== sources.segmentIds[index]) ||
      new Set(sources.promises.map(p => p.id)).size !== sources.promises.length) throw scopeError();
  for (const { id, revision } of sources.promises) {
    const finding = await tx.objectStore('findings').get(id);
    if (!finding || finding.houseId !== sources.houseId || finding.kind !== '对方承诺' || finding.revision !== revision) {
      throw changeError('SourceChangedError', '所选的现场承诺已有变更，请重新核对发送预览。');
    }
  }
  return version;
}

export function beginAnalysis(sources: AnalysisSources, fingerprint: string, attemptId: string, maskTerms: string[] = []): Promise<string> {
  return transact('readwrite', async tx => {
    await checkAnalysisSources(tx, sources);
    if (!fingerprint || !attemptId) throw scopeError();
    const analyses = tx.objectStore('analyses');
    const previous = await analyses.get(sources.versionId);
    const requestId = previous?.fingerprint === fingerprint ? previous.requestId : newId();
    await analyses.put({
      ...sources, maskTerms, requestId, fingerprint, attemptId, status: 'pending', updatedAt: Date.now(),
      accepted: previous?.accepted ?? [], candidates: [], rejected: 0,
    });
    return requestId;
  });
}

export function finishAnalysis(sources: AnalysisSources, requestId: string, attemptId: string, result: AnalysisResult | null): Promise<void> {
  return transact('readwrite', async tx => {
    const analyses = tx.objectStore('analyses');
    const saved = await analyses.get(sources.versionId);
    if (!saved || saved.houseId !== sources.houseId || saved.requestId !== requestId || saved.attemptId !== attemptId) throw conflictError();
    if (saved.status !== 'pending') {
      if (saved.status === (result ? 'ready' : 'failed')) return;
      throw conflictError();
    }
    if (result) {
      const version = await checkAnalysisSources(tx, saved);
      for (const { draft } of result.candidates) {
        validateItem(version, draft);
        if ((draft.category && !draft.quote) || (draft.quote && !saved.segmentIds.includes(draft.quote.segmentId)) ||
            (draft.promiseId && !saved.promises.some(p => p.id === draft.promiseId && p.revision === draft.promiseRevision))) throw scopeError();
      }
    }
    await analyses.put({ ...saved, ...result, status: result ? 'ready' : 'failed', updatedAt: Date.now() });
  });
}

export function acceptAnalysisCandidate(houseId: string, versionId: string, requestId: string, key: string): Promise<string> {
  return transact('readwrite', async tx => {
    const version = await currentContract(tx, houseId, versionId);
    const analyses = tx.objectStore('analyses');
    const saved = await analyses.get(versionId);
    const candidate = saved?.candidates.find(c => c.key === key);
    if (!saved || saved.houseId !== houseId || saved.requestId !== requestId || saved.status !== 'ready' || !candidate) throw conflictError();
    const accepted = saved.accepted.find(entry => entry.key === key);
    if (accepted) return accepted.itemId;
    const { draft, reason } = candidate;
    validateItem(version, draft);
    const snapshot = await promiseSnapshot(tx, houseId, draft);
    const items = tx.objectStore('contractItems');
    const existing = draft.promiseId && await items.index('byPromise').getKey([houseId, versionId, draft.promiseId]);
    const id = existing || newId();
    if (!existing) {
      await items.add({
        ...draft, ...snapshot, id, houseId, versionId, history: [], replies: [], verified: false, revision: 1, contentRevision: 1,
        analysis: { requestId, candidateKey: key, scope: saved.scope, segmentIds: saved.segmentIds, reason },
      });
    }
    await analyses.put({ ...saved, accepted: [...saved.accepted, { key, itemId: id }] });
    return id;
  });
}
