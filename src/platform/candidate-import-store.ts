import { candidateMatches, candidateQuoteSource, validCandidateSources, type CandidateSource } from '../core/candidate-import.ts';
import { equalValue } from '../core/equal-value.ts';
import { appendLedgerEvent } from '../core/rental-ledger.ts';
import { createHouseInTransaction } from '../store.ts';
import { transact } from './viewing-database.ts';

type Target = {kind:'existing';houseId:string} | {kind:'new';houseId:string;visitId:string;reviewedIds:readonly string[]};

function sameAd(a: CandidateSource, b: CandidateSource) {
  // A repeated upload can have a new local filename and timestamp. Distinct channels,
  // rooms, confirmed terms and amounts still represent separate advertisements.
  return a.channel === b.channel && a.name === b.name && a.address === b.address && a.room === b.room &&
    a.transcript === b.transcript && a.imageHash === b.imageHash &&
    (a.imageHash || a.fileName === b.fileName) && equalValue(a.offers,b.offers);
}

export async function confirmListing(source: CandidateSource, target: Target) {
  if (!validCandidateSources([source])) throw new Error('请核对房源简称、渠道、原文与报价。');
  return transact('readwrite', async tx => {
    const store = tx.objectStore('houses');
    const houses = await store.getAll();
    const duplicate = houses.find(h=>h.candidateSources?.some(s=>s.id===source.id));
    if (duplicate) {
      const original = duplicate.candidateSources!.find(s=>s.id===source.id);
      if (duplicate.id !== target.houseId || !equalValue(source, original)) throw new Error('这次导入已有保存结果，请重新打开核对归属。');
      return duplicate;
    }
    let house = houses.find(h=>h.id===target.houseId);
    if (target.kind === 'new') {
      if (house) throw new Error('这个房屋编号已使用，请重新开始导入。');
      const changed = candidateMatches(source,houses).some(({house:h})=>!target.reviewedIds.includes(h.id));
      if (changed) throw new Error('有新的疑似重复房源，请重新核对后决定是否单独建档。');
      await createHouseInTransaction(tx,target.houseId,target.visitId,source.name);
      house = await store.get(target.houseId);
    }
    if (!house) throw new Error('这套房屋已删除，请重新选择。');
    if (house.candidateSources?.some(old=>sameAd(old,source))) return house;
    const sources = [...house.candidateSources ?? [],source];
    if (!validCandidateSources(sources)) throw new Error('此房源已达到可保存来源数上限。');
    let ledger = house.rentalLedger;
    const date = new Date(source.recordedAt);
    const on = [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
    for (const [index,offer] of source.offers.entries()) {
      ledger = appendLedgerEvent(ledger,{...offer,stage:'advert',kind:'quote',id:'advert/'+source.id+'/'+index,
        enteredAt:source.recordedAt,on,source:candidateQuoteSource(source)});
    }
    // Only a single non-promotional monthly rent from a newly created house
    // can seed its comparison. Existing choices and competing offers stay separate.
    const rents = source.offers.filter(offer=>offer.field==='rent');
    const rent = rents[0];
    const seed = target.kind === 'new' && rents.length === 1 && rent.unit === '元/月' && ['未说明','整租期'].includes(rent.period) &&
      rent.amount !== null && rent.amount <= 1_000_000;
    const next = {...house,candidateSources:sources,...(ledger && {rentalLedger:ledger}),...(seed && {decisionCosts:{rent:rent.amount!}})};
    await store.put(next);
    return next;
  });
}
