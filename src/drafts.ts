import { storagePrefix } from './storage-context.ts';
import { draftHouseId, isHouseDeleted } from './house-cleanup.ts';
import type { Check, Finding, NoteKind } from './model';

export function newId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export type Draft = {
  id: string; revision: number; kind: NoteKind; body: string; speaker: string;
  photoChange: 'keep' | 'remove' | 'replace';
};

export type Snapshot = {
  key: string; parents: string[]; time: number; draft: Draft; sessionOnly?: boolean;
};

export function draftScope(check: Check, finding?: Finding): string {
  return [storagePrefix + 'draft.v1', check.houseId, check.visitId, check.id, finding?.id || 'new'].map(encodeURIComponent).join('/') + '/';
}

function decode(raw: string | null, scope: string): Snapshot | undefined {
  if (!raw) return;
  try {
    const value = JSON.parse(raw) as Snapshot;
    const draft = value?.draft;
    if (typeof value?.key === 'string' && value.key.startsWith(scope) && Number.isFinite(value.time) &&
      Array.isArray(value.parents) && value.parents.every(key => typeof key === 'string' && key.startsWith(scope)) &&
      draft && typeof draft.id === 'string' && Number.isInteger(draft.revision) &&
      ['现场观察', '对方承诺'].includes(draft.kind) && typeof draft.body === 'string' &&
      typeof draft.speaker === 'string' && ['keep', 'remove', 'replace'].includes(draft.photoChange)) return value;
  } catch { /* Ignore malformed or unsupported draft formats. */ }
}

export function readDrafts(scope: string, known: Finding[], finding?: Finding) {
  const id = draftHouseId(scope);
  if (id && isHouseDeleted(id)) return { own: undefined, others: [] as Snapshot[] };
  let mine: Snapshot | undefined;
  try { mine = decode(sessionStorage.getItem(scope), scope); } catch { /* Durable drafts can still be reopened. */ }
  const snapshots = new Map<string, Snapshot>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(scope)) continue;
      const saved = decode(localStorage.getItem(key), scope);
      if (saved?.key === key) snapshots.set(key, saved);
    }
    if (mine && !mine.sessionOnly && !snapshots.has(mine.key)) mine = undefined;
  } catch { /* The tab retains its copy when durable draft storage is unavailable. */ }
  if (mine) snapshots.set(mine.key, mine);
  const eligible = [...snapshots.values()].filter(({ draft }) => finding ? draft.id === finding.id : !known.some(record => record.id === draft.id));
  const parents = new Set(eligible.flatMap(snapshot => snapshot.parents));
  const candidates = eligible.filter(snapshot => snapshot.key === mine?.key || !parents.has(snapshot.key)).sort((a, b) => b.time - a.time);
  const own = candidates.find(snapshot => snapshot.key === mine?.key && snapshot.draft.revision === (finding?.revision || 0));
  return { own, others: candidates.filter(snapshot => snapshot !== own) };
}

// Each published snapshot has a unique, immutable key. Removing an older
// snapshot can never erase a newer write in another tab or a duplicated tab.
export function writeDraft(scope: string, draft: Draft, parent?: Snapshot, previous?: Snapshot) {
  const next: Snapshot = { key: scope + newId(), parents: parent ? [...parent.parents, parent.key] : [], time: Date.now(), draft };
  const id = draftHouseId(scope);
  if (id && isHouseDeleted(id)) return { next, durable: false, inTab: false };
  let durable = false;
  let inTab = false;
  try {
    localStorage.setItem(next.key, JSON.stringify(next));
    durable = true;
    if (previous) localStorage.removeItem(previous.key);
  } catch { next.sessionOnly = true; }
  try {
    sessionStorage.setItem(scope, JSON.stringify(next));
    inTab = true;
  } catch { /* A durable copy can be recovered explicitly from any tab. */ }
  if (id && isHouseDeleted(id)) {
    clearDraft(scope, next);
    return { next, durable: false, inTab: false };
  }
  return { next, durable, inTab };
}

export function clearDraft(scope: string, snapshot?: Snapshot) {
  if (!snapshot) return;
  const keys = [snapshot.key, ...snapshot.parents];
  try { keys.forEach(key => localStorage.removeItem(key)); } catch { /* Draft storage is best effort. */ }
  try {
    const own = decode(sessionStorage.getItem(scope), scope);
    if (own && keys.includes(own.key)) sessionStorage.removeItem(scope);
  } catch { /* The committed record is authoritative. */ }
}
