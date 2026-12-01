import { openViewingDatabase } from './store';
import type { DecisionCosts } from './decision-model';
import type { GuideProfile } from './playbook';
import { isDemo } from './storage-context';
import archive from '../experiments/tenant-trials/demo-archive.json';

// Synthetic quotes for comparing the two similarly named listings in a fresh demo.
const exampleCosts: Record<string, DecisionCosts> = {
  '桂花里 302': { rent: 2500, property: 100, broadband: 0, waterUnits: 4, waterRate: 3, powerUnits: 90, powerRate: 0.6, waterTariff: '居民', powerTariff: '居民',
    deposit: 2500, prepaidMonths: 3, agencyFee: 1250, signingExtras: 0, termMonths: 12, referenceWaterRate: 5, referencePowerRate: 1.2,
    exitMonth: 6, exitClause: '试算示例：提前一个月通知，赔一个月租金，余下租金退回。', exitPenalty: 1, penaltyUnit: '个月月租', lostPrepayment: 0 },
  '桂花里 320': { rent: 2400, property: 180, broadband: 60, waterUnits: 4, waterRate: 5, powerUnits: 90, powerRate: 1.2, waterTariff: '商业', powerTariff: '商业',
    deposit: 4800, prepaidMonths: 1, agencyFee: 0, signingExtras: 300, termMonths: 12, referenceWaterRate: 3, referencePowerRate: 0.6,
    exitMonth: 6, exitClause: '试算示例：提前搬离按约付 800 元，余下租金退回。', exitPenalty: 800, penaltyUnit: '元', lostPrepayment: 0 },
};
const exampleProfiles: Record<string, GuideProfile> = {
  '桂花里 302': { housingType: '整租', area: '北京朝阳' },
  '桂花里 320': { housingType: '长租公寓', area: '北京朝阳' },
};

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
            const costs = table === 'houses' && 'name' in row ? exampleCosts[row.name] : undefined;
            const example = costs && 'name' in row ? { ...row, decisionCosts: costs, guideProfile: exampleProfiles[row.name] } : row;
            await store.add(example as Parameters<typeof store.add>[0]);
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
