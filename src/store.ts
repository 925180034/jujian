import { openDB, type DBSchema, type IDBPTransaction } from 'idb';
import { checklist, type Check, type CheckState, type Finding, type FindingInput, type House, type ViewState } from './model.ts';

interface Location {
  houseId: string;
  visitId: string;
  checkId: string;
}

interface ViewingDatabase extends DBSchema {
  houses: { key: string; value: House };
  visits: { key: string; value: { id: string; houseId: string; createdAt: number } };
  checks: { key: string; value: Check; indexes: { byVisit: [string, string] } };
  findings: { key: string; value: Finding; indexes: { byVisit: [string, string] } };
  locations: { key: string; value: Location };
}

const stores = ['houses', 'visits', 'checks', 'findings', 'locations'] as const;
type Mode = 'readonly' | 'readwrite';
type Transaction<M extends Mode> = IDBPTransaction<ViewingDatabase, typeof stores, M>;
type Write = Transaction<'readwrite'>;

async function transact<M extends Mode, T>(mode: M, work: (tx: Transaction<M>) => Promise<T>): Promise<T> {
  const db = await openDB<ViewingDatabase>('jujian-viewing', 1, {
    upgrade(db) {
      db.createObjectStore('houses', { keyPath: 'id' });
      db.createObjectStore('visits', { keyPath: 'id' });
      db.createObjectStore('checks', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('findings', { keyPath: 'id' }).createIndex('byVisit', ['houseId', 'visitId']);
      db.createObjectStore('locations');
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

async function requireVisit(tx: Write, houseId: string, visitId: string) {
  const house = await tx.objectStore('houses').get(houseId);
  const visit = await tx.objectStore('visits').get(visitId);
  if (!house || house.visitId !== visitId || visit?.houseId !== houseId) throw scopeError();
}

async function requireCheck(tx: Write, houseId: string, visitId: string, id: string) {
  await requireVisit(tx, houseId, visitId);
  const check = await tx.objectStore('checks').get(id);
  if (!check || check.houseId !== houseId || check.visitId !== visitId) throw scopeError();
  return check;
}

async function remember(tx: Write, houseId: string, visitId: string, checkId: string) {
  const location = { houseId, visitId, checkId };
  await tx.objectStore('locations').put(location, 'last');
  await tx.objectStore('locations').put(location, 'house/' + houseId);
}

async function visitChecks<M extends Mode>(tx: Transaction<M>, house: House) {
  const checks = await tx.objectStore('checks').index('byVisit').getAll([house.id, house.visitId]);
  return checks.sort((a, b) => a.order - b.order);
}

async function rememberedCheck<M extends Mode>(tx: Transaction<M>, house: House, checks: Check[]) {
  const last = await tx.objectStore('locations').get('house/' + house.id);
  return checks.find(check => check.id === last?.checkId)?.id ?? checks[0]?.id;
}

export async function loadView(houseId?: string): Promise<ViewState> {
  return transact('readonly', async tx => {
    const houses = (await tx.objectStore('houses').getAll()).sort((a, b) => b.createdAt - a.createdAt);
    const last = await tx.objectStore('locations').get('last');
    const requested = houseId ?? last?.houseId ?? houses[0]?.id;
    const house = houses.find(candidate => candidate.id === requested);
    if (!house) return { houses, checks: [], findings: [] };
    const checks = await visitChecks(tx, house);
    const findings = await tx.objectStore('findings').index('byVisit').getAll([house.id, house.visitId]);
    findings.sort((a, b) => a.createdAt - b.createdAt);
    const checkId = await rememberedCheck(tx, house, checks);
    return { houses, house, checks, findings, checkId };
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
      await requireVisit(tx, id, visitId);
      const checkId = await rememberedCheck(tx, existing, await visitChecks(tx, existing));
      if (!checkId) throw scopeError();
      await remember(tx, id, visitId, checkId);
      return;
    }
    if (await tx.objectStore('visits').get(visitId)) throw scopeError();
    const createdAt = Date.now();
    await houses.add({ id, visitId, name: trimmed, createdAt });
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
    const checks = await visitChecks(tx, house);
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
    await requireVisit(tx, houseId, visitId);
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
    const current = await requireCheck(tx, check.houseId, check.visitId, check.id);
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
    await requireCheck(tx, input.houseId, input.visitId, input.checkId);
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
