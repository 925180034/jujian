import { storagePrefix } from './storage-context.ts';

// IndexedDB owns the deletion record. The content-free marker also stops synchronous
// Web Storage writes from an older editor before that tab handles its storage event.
const deletionPrefix = storagePrefix + 'deleted.v1/';
const channelName = storagePrefix + 'house-deletion.v1';
const deletedHere = new Set<string>();
export const positionKey = storagePrefix + 'visit.tab.position.v1';
export const editorKey = storagePrefix + 'visit.tab.editor.v1';
export const pendingKey = storagePrefix + 'visit.tab.pending-name.v1';

export function draftHouseId(key: string) {
  if (!key.startsWith(storagePrefix)) return;
  const match = /^(?:draft|reply\.draft|capture\.draft)\.v1\/([^/]+)\//.exec(key.slice(storagePrefix.length));
  if (!match) return;
  try { return decodeURIComponent(match[1]); } catch { return; }
}

export function isHouseDeleted(id: string) {
  if (deletedHere.has(id)) return true;
  try { return localStorage.getItem(deletionPrefix + encodeURIComponent(id)) === '1'; }
  catch { return false; }
}

function purgeDrafts(storage: Storage, ids: Set<string>) {
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    if (!key) continue;
    const id = draftHouseId(key);
    if (id && ids.has(id)) storage.removeItem(key);
  }
}

function purgeTab(ids: Set<string>) {
  purgeDrafts(sessionStorage, ids);
  for (const key of [positionKey, editorKey, pendingKey]) {
    const raw = sessionStorage.getItem(key);
    if (!raw) continue;
    let saved;
    try { saved = JSON.parse(raw); } catch { continue; }
    const id = key === pendingKey ? (saved?.type === 'house' ? saved.id : saved?.house?.id) : saved?.houseId;
    if (!ids.has(id)) continue;
    if (key === positionKey) sessionStorage.setItem(key, JSON.stringify({ page: 'archive' }));
    else sessionStorage.removeItem(key);
  }
}

export function reconcileHouseCleanup(deletedIds: string[]) {
  if (!deletedIds.length) return deletedIds;
  const ids = new Set(deletedIds);
  ids.forEach(id => deletedHere.add(id));
  // Attempt both stores even if one is full or unavailable. A fresh reconciliation
  // uses the durable IDs to repeat any interrupted sweep, including in resumed tabs.
  let failure: unknown;
  try { purgeDrafts(localStorage, ids); } catch (error) { failure = error; }
  try { purgeTab(ids); } catch (error) { failure = error; }
  if (failure) throw failure;
  return deletedIds;
}

export function finishHouseCleanup(id: string) {
  deletedHere.add(id);
  try {
    localStorage.setItem(deletionPrefix + encodeURIComponent(id), '1');
  } catch {
    // A quota-limited browser can still tell other live tabs about the deletion.
    try {
      const channel = new BroadcastChannel(channelName);
      channel.postMessage(id);
      channel.close();
    } catch { /* Resumed tabs reconcile with IndexedDB. */ }
  }
  reconcileHouseCleanup([id]);
}

export function subscribeHouseCleanup(onDeleted: (id: string, error?: unknown) => void) {
  function receive(id: string) {
    try { reconcileHouseCleanup([id]); }
    catch (error) { onDeleted(id, error); return; }
    onDeleted(id);
  }
  function onStorage(event: StorageEvent) {
    if (!event.key || event.newValue === null) return;
    const owner = draftHouseId(event.key);
    if (owner && isHouseDeleted(owner)) {
      // An already-open v4 page can still publish legacy drafts after a v5 delete.
      try { localStorage.removeItem(event.key); } catch (error) { onDeleted(owner, error); }
      return;
    }
    if (event.newValue !== '1' || !event.key.startsWith(deletionPrefix)) return;
    let id;
    try { id = decodeURIComponent(event.key.slice(deletionPrefix.length)); } catch { return; }
    if (id) receive(id);
  }
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = event => { if (typeof event.data === 'string' && event.data) receive(event.data); };
  } catch { /* Storage events also notify tabs. */ }
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    channel?.close();
  };
}
