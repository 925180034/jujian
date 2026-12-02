import type {PhotoAttachments} from './core/photo-original.ts';
import type { IDBPDatabase, IDBPTransaction } from 'idb';
import { openViewingDatabase } from './store.ts';
import { decodeFile, encodeFile, originalKind, maxBackupBytes, type PackedFile } from './archive-files.ts';
import { equalValue } from './core/equal-value.ts';
import { validateData, type ArchiveData } from './archive-schema.ts';
import { normalizeHouse } from './rental-journey.ts';

const tables = ['visits', 'checks', 'findings', 'contracts', 'contractItems', 'todos', 'analyses', 'tenancyEvidence'] as const;
const stores = ['houses', ...tables, 'locations', 'deletedHouses'] as const;
type Database = Awaited<ReturnType<typeof openViewingDatabase>>;
type Schema = Database extends IDBPDatabase<infer S> ? S : never;
type Transaction = IDBPTransaction<Schema, typeof stores, 'readonly' | 'readwrite'>;
const format = 'jujian.house';
const sizeMessage = '这套房的备份超过 64 MiB 文件上限。';

async function readScope(tx: Transaction, houseId: string) {
  const range = IDBKeyRange.bound([houseId], [houseId, []], false, true);
  const [house, visits, checks, findings, contracts, contractItems, todos, analyses, tenancyEvidence, location] = await Promise.all([
    tx.objectStore('houses').get(houseId),
    tx.objectStore('visits').index('byHouse').getAll(houseId),
    tx.objectStore('checks').index('byVisit').getAll(range),
    tx.objectStore('findings').index('byVisit').getAll(range),
    tx.objectStore('contracts').index('byNumber').getAll(range),
    tx.objectStore('contractItems').index('byVersion').getAll(range),
    tx.objectStore('todos').index('byHouse').getAll(houseId),
    tx.objectStore('analyses').index('byHouse').getAll(houseId),
    tx.objectStore('tenancyEvidence').index('byHouse').getAll(houseId),
    tx.objectStore('locations').get('house/' + houseId),
  ]);
  return { house, visits, checks, findings, contracts, contractItems, todos, analyses, tenancyEvidence, location };
}

type Scope = Awaited<ReturnType<typeof readScope>>;
function snapshot({ location, house, ...rows }: Scope): ArchiveData {
  if (!house) throw new Error('这套房屋已不存在，请重新打开档案。');
  // A stale UI preference may name an earlier visit; the first current check is the app's fallback.
  const checkId = location?.houseId === house.id && location.visitId === house.visitId &&
    rows.checks.some(c => c.id === location.checkId && c.visitId === house.visitId) ? location.checkId : undefined;
  return { house: normalizeHouse(house), ...rows, checkId };
}

export async function readHouseArchive(houseId: string) {
  const db = await openViewingDatabase();
  try {
    const tx = db.transaction(stores, 'readonly');
    const scope = await readScope(tx, houseId);
    await tx.done;
    return snapshot(scope);
  } finally { db.close(); }
}

function photoBytes(row: PhotoAttachments) {
  return (row.photo?.size ?? 0) + (row.photoOriginal?.file.size ?? 0);
}

async function packPhotos<T extends PhotoAttachments>({photo, photoOriginal, ...record}: T) {
  return {...record, photo: photo && (await encodeFile(photo, 'photo')).packed,
    photoOriginal: photoOriginal && {...photoOriginal, file: (await encodeFile(photoOriginal.file, 'photo-original')).packed}};
}

function unpackPhotos<T extends PhotoAttachments<PackedFile>>({photo, photoOriginal, ...record}: T) {
  return {...record, photo: photo && decodeFile(photo, 'photo'),
    photoOriginal: photoOriginal && {...photoOriginal, file: decodeFile(photoOriginal.file, 'photo-original')}};
}

async function pack(data: ArchiveData): Promise<ArchiveData<PackedFile>> {
  const bytes = [...data.tenancyEvidence, ...data.findings].reduce((n, row) => n + photoBytes(row), 0) +
    data.contracts.reduce((n, c) => n + (c.originalFile?.size ?? 0), 0);
  if (bytes * 4 / 3 > maxBackupBytes) throw new Error(sizeMessage);
  const findings = [];
  for (const row of data.findings) findings.push(await packPhotos(row));
  const contracts = [];
  for (const { originalFile, ...record } of data.contracts) contracts.push({ ...record, originalFile: originalFile && (await encodeFile(originalFile, originalKind(record.source))).packed });
  const tenancyEvidence = [];
  for (const row of data.tenancyEvidence) tenancyEvidence.push(await packPhotos(row));
  return { ...data, findings, contracts, tenancyEvidence };
}

export async function exportHouseBackup(houseId: string) {
  const data = await pack(await readHouseArchive(houseId));
  validateData(data);
  const file = new Blob([JSON.stringify({ format, version: 1, exportedAt: Date.now(), data })], { type: 'application/json' });
  if (file.size > maxBackupBytes) throw new Error(sizeMessage);
  return file;
}

async function parse(file: Blob) {
  if (!file.size || file.size > maxBackupBytes) throw new Error('请选择 64 MiB 以内的完整 .jujian 备份文件。');
  let root;
  try { root = JSON.parse(await file.text()); }
  catch { throw new Error('文件无法读取，请使用从居间导出的 .jujian 备份。'); }
  if (root?.format !== format || root.version !== 1) throw new Error('无法识别此备份格式或版本。');
  if (root.data && typeof root.data === 'object' && !Object.hasOwn(root.data, 'tenancyEvidence')) root.data.tenancyEvidence = [];
  const data: unknown = root.data;
  validateData(data);
  data.house = normalizeHouse(data.house);
  return data;
}

export async function inspectHouseBackup(file: Blob) {
  const data = await parse(file);
  return { name: data.house.name, visits: data.visits.length, findings: data.findings.length,
    photos: data.findings.filter(f => f.photo).length + data.tenancyEvidence.filter(row => row.photo).length, contracts: data.contracts.length };
}

function sameRecords(local: ArchiveData<PackedFile>, incoming: ArchiveData<PackedFile>) {
  if (!equalValue(local.house, incoming.house)) return false;
  for (const name of tables) {
    const current = new Map<string, unknown>();
    for (const row of local[name]) current.set('id' in row ? row.id : row.versionId, row);
    if (current.size !== incoming[name].length || !incoming[name].every(row => equalValue(row, current.get('id' in row ? row.id : row.versionId)))) return false;
  }
  return true;
}

export async function importHouseBackup(file: Blob): Promise<{ houseId: string; status: 'existing' | 'restored' }> {
  const incoming = await parse(file);
  const houseId = incoming.house.id;
  // All parsing and file reads happen before opening the write transaction.
  const data: ArchiveData = { ...incoming,
    tenancyEvidence: incoming.tenancyEvidence.map(row => unpackPhotos(row)),
    findings: incoming.findings.map(row => unpackPhotos(row)),
    contracts: incoming.contracts.map(({ originalFile, ...record }) => ({ ...record, originalFile: originalFile && decodeFile(originalFile, originalKind(record.source)) })),
  };
  const db = await openViewingDatabase();
  try {
    const tx = db.transaction(stores, 'readwrite');
    let existing: ArchiveData | undefined;
    try {
      if (await tx.objectStore('deletedHouses').getKey(houseId) !== undefined) throw new Error('本机已删除这套房屋，恢复时会保留删除记录。可在另一台设备或新的浏览器档案中恢复。');
      const current = await readScope(tx, houseId);
      if (current.house) existing = snapshot(current);
      else {
        if (current.location || tables.some(name => current[name].length)) throw new Error('本机已有相同归属的记录，无法安全恢复。');
        await tx.objectStore('houses').add(data.house);
        for (const table of tables) {
          const store = tx.objectStore(table);
          for (const row of data[table]) await store.add(row);
        }
        if (data.checkId) await tx.objectStore('locations').add({ houseId, visitId: data.house.visitId, checkId: data.checkId }, 'house/' + houseId);
      }
      await tx.done;
    } catch (cause) {
      try { tx.abort(); } catch { /* The failed request may already have aborted the transaction. */ }
      await tx.done.catch(() => {});
      if (cause instanceof Error && cause.name === 'ConstraintError') throw new Error('备份的记录标识已被本机其他资料使用，恢复已取消。');
      if (cause instanceof Error && cause.name === 'QuotaExceededError') throw new Error('本机存储空间不足，整次恢复已撤销。');
      throw cause;
    }
    if (existing && !sameRecords(await pack(existing), incoming)) throw new Error('本机已有同一套房的不同记录。当前资料已保留，请在新的浏览器档案或另一台设备恢复这份备份。');
    return { houseId, status: existing ? 'existing' : 'restored' };
  } finally { db.close(); }
}
