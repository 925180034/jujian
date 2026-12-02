import {sameOriginal, validateOriginal} from './photo-original.ts';
import { type TenancyEvidence, validEvidence } from '../core/tenancy-evidence.ts';
import { phaseOf, stageOf } from '../rental-journey.ts';
import {sameBlob} from './blob.ts';
import { transact } from './viewing-database.ts';

export function listEvidence(houseId: string) {
  return transact('readonly', tx => tx.objectStore('tenancyEvidence').index('byHouse').getAll(houseId));
}

export async function saveEvidence(row: TenancyEvidence) {
  if (!validEvidence(row)) throw new Error('请填写位置，并添加照片、记录或读数。');
  await validateOriginal(row);
  const previous = await transact('readwrite', async tx => {
    const house = await tx.objectStore('houses').get(row.houseId);
    if (!house || stageOf(house) === '已放弃' || phaseOf(house) !== row.phase) throw new Error('房屋阶段已改变，请重新打开交接清单。');
    const entries = tx.objectStore('tenancyEvidence');
    const existing = await entries.get(row.id);
    if (existing) {
      if (existing.houseId !== row.houseId || existing.at !== row.at || existing.phase !== row.phase ||
        existing.note !== row.note || existing.place !== row.place || existing.water !== row.water ||
        existing.power !== row.power || existing.deposit !== row.deposit || existing.photo?.size !== row.photo?.size)
        throw new Error('这条交接记录已有其他内容，请重新打开。');
      return existing;
    }
    await entries.add(row);
  });
  if (previous && (!await sameBlob(previous.photo,row.photo) || !await sameOriginal(previous.photoOriginal,row.photoOriginal))) throw new Error('这条交接记录的照片已有变化。');
}
