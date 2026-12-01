import { openViewingDatabase } from './store';
import { isDemo } from './storage-context';
import archive from '../experiments/tenant-trials/demo-archive.json';

// Captured from the five scripted trials with synthetic houses and contract excerpts.
export async function prepareDemo() {
  if (!isDemo) throw new Error('模拟资料只可写入演示档案。');
  const db = await openViewingDatabase();
  const tables = ['houses', 'visits', 'checks', 'findings', 'todos', 'contracts', 'contractItems'] as const;
  try {
    const tx = db.transaction([...tables, 'deletedHouses'], 'readwrite');
    try {
      const existing = await tx.objectStore('houses').count();
      const deleted = await tx.objectStore('deletedHouses').count();
      if (existing === 0 && deleted === 0) {
        for (const table of tables) {
          const store = tx.objectStore(table);
          for (const row of archive[table]) {
            // The checked-in JSON snapshot uses these stores' persisted enum strings.
            await store.add(row as Parameters<typeof store.add>[0]);
          }
        }
      }
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* The failed request can already have aborted it. */ }
      await tx.done.catch(() => {});
      throw error;
    }
  } finally {
    db.close();
  }
}
