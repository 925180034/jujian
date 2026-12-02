import {equalValue} from './equal-value.ts';
import {hasFields, validLivingTimestamp} from './living-fields.ts';
import type {LivingExperience, VisitPeriod} from './living-experience.ts';

export const destinationKinds = {work:'工作', school:'学校', transit:'车站', parcel:'快递', grocery:'采购',
  food:'餐饮', exercise:'运动或休闲', health:'就医', visit:'探访', other:'其他'} as const;
export const travelSources = {measured:'亲自计时', estimated:'估计'} as const;
export type LivingDestination = {
  id:string; replacesId?:string; kind:keyof typeof destinationKinds; name:string; weeklyTrips?:number; oneWayMinutes?:number;
  timeSource?:keyof typeof travelSources; oneWayFare?:number; period?:VisitPeriod; notes?:string; recordedAt:string;
};
const bounded = (v:unknown,max:number) => typeof v==='number' && Number.isFinite(v) && v>=0 && v<=max;
const text = (v:unknown,max:number) => typeof v==='string' && v.trim().length>0 && v.length<=max;
const routeFields = ['id','replacesId','kind','name','weeklyTrips','oneWayMinutes','timeSource','oneWayFare','period','notes','recordedAt'];
function validDestination(v:unknown):v is LivingDestination {
  return hasFields(v, routeFields) && text(v.id,150) && text(v.name,80) && typeof v.kind==='string' && Object.hasOwn(destinationKinds,v.kind) &&
    validLivingTimestamp(v.recordedAt) && (v.replacesId===undefined || text(v.replacesId,150)) &&
    (v.weeklyTrips===undefined || (bounded(v.weeklyTrips,140) && Number.isInteger(v.weeklyTrips))) &&
    (v.oneWayMinutes===undefined ? v.timeSource===undefined : bounded(v.oneWayMinutes,1440) && Number.isInteger(v.oneWayMinutes) &&
      typeof v.timeSource==='string' && Object.hasOwn(travelSources,v.timeSource)) &&
    (v.oneWayFare===undefined || bounded(v.oneWayFare,100_000)) &&
    (v.period===undefined || ['morning','noon','evening','night'].includes(String(v.period))) &&
    (v.notes===undefined || text(v.notes,500));
}
export function validDestinations(v:unknown):v is LivingDestination[] {
  if (!Array.isArray(v)) return false;
  const all = new Set<string>();
  const heads = new Set<string>();
  for (const row of v) {
    if (!validDestination(row) || all.has(row.id) || (row.replacesId && !heads.delete(row.replacesId))) return false;
    all.add(row.id);heads.add(row.id);
  }
  return true;
}
export function activeDestinations(experience:LivingExperience):LivingDestination[] {
  const history = experience.destinations ?? [];
  const replaced = new Set(history.map(row=>row.replacesId));
  return history.filter(row=>!replaced.has(row.id));
}
export function addDestination(current:LivingExperience, entry:LivingDestination):LivingExperience {
  const history = current.destinations ?? [];
  const duplicate = history.find(d=>d.id===entry.id);
  if (duplicate && equalValue(duplicate,entry)) return current;
  if (!validDestination(entry) || duplicate) throw new Error('请检查目的地、往返次数、单程时间及来源。');
  if (entry.replacesId && !activeDestinations(current).some(d=>d.id===entry.replacesId)) {
    throw new Error('这条路线已有新版，请核对最新路线后再修改。');
  }
  return {...current,revision:current.revision+1,destinations:[...history,entry]};
}
export function travelBurden(experience:LivingExperience) {
  const routes = activeDestinations(experience);
  let weeklyMinutes = 0, weeklyCents = 0, knownTimes = 0, knownFares = 0, estimatedRoutes = 0;
  const timeMissing:string[] = [], fareMissing:string[] = [];
  for (const row of routes) {
    if (row.weeklyTrips === 0) {knownTimes++;knownFares++;continue;}
    if (row.weeklyTrips === undefined || row.oneWayMinutes === undefined) timeMissing.push(row.name);
    else {
      weeklyMinutes += row.weeklyTrips*2*row.oneWayMinutes;
      knownTimes++;
      if (row.timeSource==='estimated') estimatedRoutes++;
    }
    if (row.weeklyTrips === undefined || row.oneWayFare === undefined) fareMissing.push(row.name);
    else {weeklyCents+=row.weeklyTrips*2*Math.round(row.oneWayFare*100);knownFares++;}
  }
  return {weeklyMinutes,monthlyMinutes:weeklyMinutes*52/12,weeklyFare:weeklyCents/100,monthlyFare:Math.round(weeklyCents*52/12)/100,
    knownTimes, knownFares, estimatedRoutes, timeMissing, fareMissing};
}
