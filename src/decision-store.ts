import { openViewingDatabase } from './store.ts';
import { decisionFacts } from './decision-model.ts';

export async function readDecisionFacts(ids: string[]) {
  const db = await openViewingDatabase();
  try {
    const tx = db.transaction(['visits', 'checks', 'findings', 'contracts', 'contractItems']);
    const entries = await Promise.all(ids.map(async id => {
      const versions = tx.objectStore('contracts').index('byNumber');
      const latest = await versions.openKeyCursor(IDBKeyRange.bound([id, 1], [id, Infinity]), 'prev');
      const items = latest ? await tx.objectStore('contractItems').index('byVersion').getAll([id, latest.primaryKey]) : [];
      const visits = await tx.objectStore('visits').index('byHouse').getAll(id);
      const facts = await Promise.all(visits.map(async visit => ({
        visit, checks: await tx.objectStore('checks').index('byVisit').getAll([id, visit.id]),
        findings: await tx.objectStore('findings').index('byVisit').getAll([id, visit.id]),
      })));
      return [id, decisionFacts(facts, items, latest?.primaryKey)] as const;
    }));
    await tx.done;
    return Object.fromEntries(entries);
  } finally { db.close(); }
}
