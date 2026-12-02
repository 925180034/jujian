import type { ContractVersion } from '../contract-model.ts';
import { equalValue } from '../core/equal-value.ts';
import { validRiskBook, validRiskProofs, riskBookReferencesValid, type RiskBook } from '../core/risk-book.ts';
import { isLedgerExtension, isRentalLedger, validLedgerReferences, type RentalLedger } from '../core/rental-ledger.ts';
import { transact, type Write } from './viewing-database.ts';
import type { House } from '../model.ts';

async function proofReferences(tx: Write, houseId: string) {
  const range = IDBKeyRange.bound([houseId], [houseId, []], false, true);
  const [findings, contracts, handovers] = await Promise.all([
    tx.objectStore('findings').index('byVisit').getAll(range),
    tx.objectStore('contracts').index('byNumber').getAllKeys(range),
    tx.objectStore('tenancyEvidence').index('byHouse').getAll(houseId),
  ]);
  const rows = (ids: string[]) => ids.map(id => ({id}));
  return { findings, contracts: rows(contracts), tenancyEvidence: handovers };
}

function checkNewProofs(events: readonly {proof?: {id:string;revision?:number}}[], findings: readonly {id:string;revision:number}[]) {
  const revisions = new Map(findings.map(row => [row.id,row.revision]));
  if (events.some(({proof}) => proof?.revision !== undefined && revisions.get(proof.id) !== proof.revision)) {
    throw new Error('所选现场凭据已有更新，请重新查看材料后再关联。');
  }
}

function updateHouseField<K extends 'riskBook' | 'rentalLedger'>(houseId: string, key: K,
  next: NonNullable<House[K]>, expected: House[K], validate: (tx: Write) => Promise<void>) {
  return transact('readwrite', async tx => {
    const houses = tx.objectStore('houses');
    const house = await houses.get(houseId);
    if (!house) throw new Error('这套房屋已删除，请返回档案。');
    if (equalValue(house[key], next)) return;
    if (!equalValue(house[key], expected)) {
      const error = new Error('另一页面已更新本房记录，请核对最新历史后重试。');
      error.name = 'ConflictError';
      throw error;
    }
    await validate(tx);
    await houses.put({ ...house, [key]: next });
  });
}

export function saveHouseRiskBook(houseId: string, next: RiskBook, expected?: RiskBook) {
  return updateHouseField(houseId, 'riskBook', next, expected, async tx => {
    if (!validRiskBook(next) || (expected && !expected.events.every((e, i) => equalValue(next.events[i], e)))) {
      throw new Error('核验记录无效，已保存的核验历史须保留。');
    }
    if (next.events.some(event => event.proof)) {
      const refs = await proofReferences(tx, houseId);
      if (!validRiskProofs(next, refs)) throw new Error('现场或交接凭证不属于这套房，请重新选择。');
      checkNewProofs(next.events.slice(expected?.events.length ?? 0), refs.findings);
    }
    const versionIds = new Set(next.events.flatMap(e => e.quote ? [e.quote.versionId] : []));
    const versions = await Promise.all([...versionIds].map(id => tx.objectStore('contracts').get(id)));
    if (!riskBookReferencesValid(next, versions.filter((v): v is ContractVersion => v?.houseId === houseId))) {
      throw new Error('合同引文与这套房保存的版本不一致。');
    }
  });
}

export function saveHouseLedger(houseId: string, next: RentalLedger, expected?: RentalLedger) {
  return updateHouseField(houseId, 'rentalLedger', next, expected, async tx => {
    if (!isRentalLedger(next) || !isLedgerExtension(expected, next)) throw new Error('账目记录无效，已保存的明细须保留。');
    const refs = await proofReferences(tx, houseId);
    checkNewProofs(next.events.slice(expected?.events.length ?? 0), refs.findings);
    if (!validLedgerReferences(next, refs)) {
      throw new Error('所选凭证已失效，请从本房资料中重新选择。');
    }
  });
}
