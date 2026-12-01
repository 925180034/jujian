import { openDB, type DBSchema, type IDBPTransaction } from 'idb';
import { newId } from './drafts.ts';
import {
  checklist, decisionStages, type Check, type CheckState, type Decision, type Finding, type FindingInput,
  type FollowUp, type House, type SelectedSource, type SourceRef, type Visit, type ViewState,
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
  houses: { key: string; value: House };
  visits: { key: string; value: StoredVisit; indexes: { byHouse: string } };
  checks: { key: string; value: Check; indexes: { byVisit: [string, string] } };
  findings: { key: string; value: Finding; indexes: { byVisit: [string, string] } };
  locations: { key: string; value: Location };
  todos: { key: string; value: FollowUp; indexes: { byHouse: string; bySource: [string, string, string] } };
}

const stores = ['houses', 'visits', 'checks', 'findings', 'locations', 'todos'] as const;
type Mode = 'readonly' | 'readwrite';
type Transaction<M extends Mode> = IDBPTransaction<ViewingDatabase, typeof stores, M>;
type Write = Transaction<'readwrite'>;

async function transact<M extends Mode, T>(mode: M, work: (tx: Transaction<M>) => Promise<T>): Promise<T> {
  const db = await openDB<ViewingDatabase>('jujian-viewing', 2, {
    upgrade(db, oldVersion, _newVersion, tx) {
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
    },
  });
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

function conflictError() {
  const error = new Error('另一页面已保存了更新。请查看已存内容，再决定如何修改。');
  error.name = 'ConflictError';
  return error;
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
      .map((house): House => ({ ...house, stage: house.stage ?? '看房中' }))
      .sort((a, b) => b.createdAt - a.createdAt);
    const last = await tx.objectStore('locations').get('last');
    const requested = houseId ?? last?.houseId ?? houses[0]?.id;
    const house = houses.find(candidate => candidate.id === requested);
    if (!house) return { houses, checks: [], findings: [], visits: [], todos: [] };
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
    return { houses, house, checks, findings, checkId, visits, todos };
  });
}

export async function createHouse(id: string, visitId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('请填写房源简称。');
  if (!id || !visitId) throw scopeError();
  await transact('readwrite', async tx => {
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

async function samePhoto(stored?: Blob, submitted?: Blob) {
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
  if (retry && !await samePhoto(retry.photo, input.photo)) throw conflictError();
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
    const error = new Error('选中的现场记录或检查状态已有更新，请重新查看并勾选。');
    error.name = 'SourceChangedError';
    throw error;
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

export async function finishVisit(houseId: string, visitId: string, decision: Decision, sources: SelectedSource[]): Promise<void> {
  if (!Object.hasOwn(decisionStages, decision)) throw new Error('请选择离场决定。');
  const selection = new Map(sources.map(({ kind, id, revision }) =>
    [JSON.stringify([kind, id, revision]), { kind, id, revision }] as const));
  const keys = [...selection.keys()].sort();
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, visitId);
    if (visit.endedAt !== undefined) {
      // Later additions to the checklist must not change which departure request can be retried.
      const saved = visit.departureSourceKeys;
      if (decision === visit.decision && saved?.length === keys.length && saved.every((key, i) => key === keys[i])) return;
      throw conflictError();
    }
    if (house.visitId !== visitId) throw scopeError();
    for (const source of selection.values()) await ensureFollowUp(tx, houseId, visitId, source);
    const endedAt = Math.max(Date.now(), visit.createdAt);
    await tx.objectStore('visits').put({ ...visit, decision, endedAt, departureSourceKeys: keys });
    await tx.objectStore('houses').put({ ...house, stage: decisionStages[decision] });
  });
}

export async function addFollowUp(houseId: string, visitId: string, source: SourceRef): Promise<void> {
  await transact('readwrite', async tx => {
    const { visit } = await readVisit(tx, houseId, visitId);
    if (visit.endedAt === undefined) throw new Error('请先完成本次看房的离场回顾。');
    await ensureFollowUp(tx, houseId, visitId, { kind: source.kind, id: source.id });
  });
}

export async function startRevisit(houseId: string, previousVisitId: string, nextVisitId: string): Promise<void> {
  if (!nextVisitId || previousVisitId === nextVisitId) throw scopeError();
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, previousVisitId);
    const visits = tx.objectStore('visits');
    const existing = await visits.get(nextVisitId);
    if (existing) {
      if (existing.houseId === houseId && existing.previousVisitId === previousVisitId) return;
      throw scopeError();
    }
    if (house.visitId !== previousVisitId || visit.endedAt === undefined || house.stage === '已放弃') throw conflictError();
    const previous = await visitChecks(tx, houseId, previousVisitId);
    if (!previous.length) throw scopeError();
    // Keep the timeline ordered even when two visits share a clock tick or the device clock moves back.
    const createdAt = Math.max(Date.now(), visit.endedAt + 1);
    await visits.add({ id: nextVisitId, houseId, previousVisitId, createdAt });
    const checks = previous.map((check): Check => ({
      ...check, id: newId(), visitId: nextVisitId, status: '未查', revision: 1,
    }));
    for (const check of checks) await tx.objectStore('checks').add(check);
    await tx.objectStore('houses').put({ ...house, visitId: nextVisitId, stage: '看房中' });
    await remember(tx, houseId, nextVisitId, checks[0].id);
  });
}

export async function restoreHouse(houseId: string, visitId: string): Promise<void> {
  await transact('readwrite', async tx => {
    const { house, visit } = await readVisit(tx, houseId, visitId);
    if (house.visitId !== visitId || visit.decision !== '放弃此房') throw conflictError();
    if (house.stage === '待复看') return;
    if (house.stage !== '已放弃') throw conflictError();
    await tx.objectStore('houses').put({ ...house, stage: '待复看' });
  });
}

async function readTodo(tx: Write, houseId: string, todoId: string) {
  const todo = await tx.objectStore('todos').get(todoId);
  if (!todo || todo.houseId !== houseId) throw scopeError();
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

export async function appendReply(houseId: string, todoId: string, replyId: string, body: string): Promise<void> {
  const trimmed = body.trim();
  if (!trimmed) throw new Error('请填写对方的答复。');
  if (!replyId) throw scopeError();
  await transact('readwrite', async tx => {
    const todo = await readTodo(tx, houseId, todoId);
    const existing = todo.replies.find(reply => reply.id === replyId);
    if (existing) {
      if (existing.body !== trimmed) throw conflictError();
      return;
    }
    const reply = { id: replyId, body: trimmed, createdAt: Date.now() };
    await tx.objectStore('todos').put({ ...todo, replies: [...todo.replies, reply], revision: todo.revision + 1 });
  });
}
