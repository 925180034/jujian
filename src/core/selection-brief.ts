import { assessCandidate, priorityLabels, type Priority, type SearchPreferences } from './selection.ts';
import type { House } from '../model.ts';

const states = ['unknown','observed-negative','observed-neutral','observed-positive','value'] as const;
type State = typeof states[number];
interface Fact { topic:Priority; state:State; value?:number }
export interface SelectionBrief {priorities:string[]; homes:{id:string;facts:Fact[]}[]}

export function selectionBrief(houses:House[], prefs:SearchPreferences) {
  const topics = prefs.priorities.length ? prefs.priorities : ['quiet','light','cost','commute'];
  const references = houses.map(h => assessCandidate(h,{...prefs,priorities:topics}).preferences);
  const homes = references.map((rows,i) => ({
    id:'H'+(i+1),
    facts:rows.map(({key,score}):Fact => {
      if (score === undefined) return {topic:key,state:'unknown'};
      if (key === 'cost' || key === 'commute') return {topic:key,state:'value',value:Math.abs(score)};
      return {topic:key,state:score < 0 ? 'observed-negative' : score > 0 ? 'observed-positive' : 'observed-neutral'};
    }),
  }));
  return {summary:{priorities:prefs.priorities,homes}, references};
}

function only(v:unknown,keys:string[]):v is Record<string,unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(key=>keys.includes(key));
}
const isTopic = (v:unknown):v is Priority => typeof v === 'string' && Object.hasOwn(priorityLabels,v);
export function validSelectionBrief(v:unknown):v is SelectionBrief {
  if (!only(v,['priorities','homes']) || !Array.isArray(v.priorities) || v.priorities.length>9 ||
    !v.priorities.every(isTopic) || new Set(v.priorities).size!==v.priorities.length ||
    !Array.isArray(v.homes) || v.homes.length<2 || v.homes.length>30) return false;
  return v.homes.every((h,i) => only(h,['id','facts']) && h.id==='H'+(i+1) &&
    Array.isArray(h.facts) && h.facts.length>0 && h.facts.length<=9 && h.facts.every(f =>
      only(f,['topic','state','value']) && isTopic(f.topic) && states.includes(f.state as State) &&
      (f.state==='value' ? (f.topic==='commute' || f.topic==='cost') && typeof f.value === 'number' && Number.isFinite(f.value) && f.value>=0 :
        f.value===undefined && (f.state==='unknown' || (f.topic!=='commute' && f.topic!=='cost')))) &&
    new Set(h.facts.map(f=>f.topic)).size===h.facts.length);
}
export function validBriefTopics(topics:unknown, summary:SelectionBrief):topics is Priority[] {
  return Array.isArray(topics) && topics.length>0 && topics.length<=3 && new Set(topics).size===topics.length &&
    topics.every(t=>isTopic(t) && summary.homes.every(h=>h.facts.some(f=>f.topic===t)));
}
