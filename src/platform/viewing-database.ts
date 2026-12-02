import {openDB,type DBSchema,type IDBPTransaction} from 'idb';
import type {SavedAnalysis} from '../analysis-model.ts';
import type {Check, Finding, FollowUp, House, Visit} from '../model.ts';
import type {ContractItem, ContractVersion} from '../contract-model.ts';
import {databaseName} from '../storage-context.ts';
import {normalizeHouse} from '../rental-journey.ts';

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
  tenancyEvidence: { key: string; value: import('../core/tenancy-evidence.ts').TenancyEvidence; indexes: { byHouse: string } };
  deletedHouses: { key: string; value: string };
  analyses: { key: string; value: SavedAnalysis; indexes: { byHouse: string } };
  houses: { key: string; value: House };
  visits: { key: string; value: StoredVisit; indexes: { byHouse: string } };
  checks: { key: string; value: Check; indexes: { byVisit: [string, string] } };
  findings: { key: string; value: Finding; indexes: { byVisit: [string, string] } };
  preferences: { key: string; value: import('../core/selection.ts').SearchPreferences };
  locations: { key: string; value: Location };
  todos: { key: string; value: FollowUp; indexes: { byHouse: string; bySource: [string, string, string] } };
  contracts: { key: string; value: ContractVersion; indexes: { byNumber: [string, number] } };
  contractItems: { key: string; value: ContractItem; indexes: { byVersion: [string, string]; byPromise: [string, string, string] } };
}

export const houseRecordStores = ['visits', 'checks', 'findings', 'todos', 'contracts', 'contractItems', 'analyses', 'tenancyEvidence'] as const;
const stores = ['houses', 'locations', 'preferences', 'deletedHouses', ...houseRecordStores] as const;
export type Mode = 'readonly' | 'readwrite';
export type Transaction<M extends Mode> = IDBPTransaction<ViewingDatabase, typeof stores, M>;
export type Write = Transaction<'readwrite'>;

export function openViewingDatabase() {
  return openDB<ViewingDatabase>(databaseName, 9, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 9) db.createObjectStore('preferences');
      if (oldVersion < 7) db.createObjectStore('tenancyEvidence', { keyPath: 'id' }).createIndex('byHouse', 'houseId');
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

export async function transact<M extends Mode, T>(mode: M, work: (tx: Transaction<M>) => Promise<T>): Promise<T> {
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
