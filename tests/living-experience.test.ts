import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addObservation, buildLivingDay, buildRevisitPlan, completeRevisit, isLivingExperience,
  isLivingExperienceExtension, saveRevisitPlan, type LivingExperience, type LivingObservation,
} from '../src/core/living-experience.ts';

const empty: LivingExperience = {revision: 0, observations: []};
const note: LivingObservation = {id: 'day', dimension: 'quiet', room: '次卧', period: 'noon',
  source: 'observed', effect: 'positive', note: '关窗没有听见车声', window: 'closed', observedAt: '2026-12-02T04:05:00Z'};
const hearsay: LivingObservation = {...note, id: 'said', period: 'night', source: 'reported', note: '中介说晚上也安静'};

test('different times and sources survive, appending the same ID is idempotent and conflicting IDs fail', () => {
  const two = addObservation(addObservation(empty, note), hearsay);
  assert.deepEqual(two.observations, [note, hearsay]);
  assert.equal(addObservation(two, note), two);
  assert.throws(() => addObservation(two, {...note, room: '主卧'}));
  assert.equal(isLivingExperience(two), true);
  assert.equal(isLivingExperienceExtension(two, {...two, observations: [hearsay]}), false);
  assert.equal(isLivingExperience({...two, observations: [note, note]}), false);
});

test('a daytime visit and a reported nighttime impression leave a targeted nighttime check', () => {
  const two = addObservation(addObservation(empty, note), hearsay);
  const plan = buildRevisitPlan(two, ['quiet'], 'night');
  assert.equal(plan.items[0].dimension, 'quiet');
  assert.equal(plan.items[0].room, '次卧');
  assert.ok(plan.items.every(task => task.period === 'night'));
  assert.ok(plan.minutes > 0 && plan.minutes <= 30);
  assert.match(plan.items[0].reason, /转述/);
  assert.equal(plan.items[0].sourceObservationId, 'said');
  const saved = saveRevisitPlan(two, plan);
  assert.equal(saveRevisitPlan(saved, plan), saved);
  const task = plan.items[0];
  const result = {...note, id: 'revisit', period: task.period, room: task.room, checkId: task.checkId};
  assert.throws(() => completeRevisit(saved, task.id, {...result, source: 'reported'}));
  assert.throws(() => completeRevisit(saved, task.id, {...result, period: 'morning'}));
  const done = completeRevisit(saved, task.id, result);
  assert.equal(done.revisitTasks?.find(t => t.id === task.id)?.resultObservationId, 'revisit');
  assert.equal(done.observations.length, 3);
  assert.equal(completeRevisit(done, task.id, result), done);
  assert.equal(isLivingExperience(done), true);
  assert.equal(isLivingExperienceExtension(saved, done), true);
  assert.equal(isLivingExperienceExtension(done, saved), false);
  assert.equal(isLivingExperience({...done, observations: [note, hearsay]}), false);
  assert.ok(!buildRevisitPlan(done, ['quiet'], 'night').items.some(t => t.id === task.id));
});

test('a day keeps evidence in its observed period and distinguishes missing firsthand checks from reports', () => {
  const experience = {...empty, observations: [note, hearsay], commuteMinutes: 0};
  const day = buildLivingDay(experience, {wakeTime: '07:35', sleepTime: '23:40', workDays: 0});
  assert.equal(day.find(s => s.id === 'wake')?.time, '07:35');
  const sleep = day.find(s => s.id === 'sleep')!;
  assert.equal(sleep.time, '23:40');
  assert.deepEqual(sleep.evidence.map(n => n.id), ['said']);
  assert.ok(sleep.missing.includes('quiet'));
  const shifted = buildLivingDay(experience, {sleepTime: '12:00'}).find(s => s.id === 'sleep')!;
  assert.deepEqual(shifted.evidence.map(n => n.id), ['day']);
  assert.ok(!shifted.missing.includes('quiet'));
  assert.match(day.find(s => s.id === 'commute')!.fact ?? '', /0 分钟/);
  assert.equal(buildLivingDay(empty).find(s => s.id === 'commute')?.fact, undefined);
});

test('backup validation rejects invalid conditions, fact values and malformed evidence references', () => {
  for (const override of [{petsAllowed: 'false'}, {commuteMinutes: -1}, {privateBathroom: null},
    {revision: 0}, {observations: [{...note, period: 'day'}]}, {observations: [{...note, note: '  '}]},
    {observations: [{...note, observedAt: 'yesterday'}]}, {observations: [{...note, improvementBudget: -9}]}]) {
    assert.equal(isLivingExperience({revision: 1, observations: [note], ...override}), false);
  }
  const valid = {...empty, revision: 1, petsAllowed: false, privateBathroom: false, commuteMinutes: 0};
  assert.equal(isLivingExperience(valid), true);
});

test('strict backup validation checks calendar dates, task schema and unrecognised nested fields', () => {
  const one = addObservation(empty, note);
  const plan = saveRevisitPlan(one, buildRevisitPlan(one));
  assert.equal(isLivingExperience({...one, latitude: 3}), false);
  assert.equal(isLivingExperience({...one, observations: [{...note,extra:true}]}), false);
  assert.equal(isLivingExperience({...plan, revisitTasks: plan.revisitTasks!.map(t=>({...t,score:25}))}), false);
  assert.equal(isLivingExperience({...one, observations: [{...note,observedAt:'2026-02-30T12:00:00Z'}]}), false);
  assert.equal(isLivingExperience({...one, observations: [{...note,observedAt:'2026-03-14T24:00:00Z'}]}), false);
});

test('a new negative nighttime record reopens a completed check; an existing result alone never reopens it', () => {
  const first = addObservation(empty, note);
  const plan = buildRevisitPlan(first, ['quiet'], 'night');
  const task = plan.items[0];
  const saved = saveRevisitPlan(first, plan);
  const result = {...note, id:'result', checkId:task.checkId, period:task.period, observedAt:'2026-12-02T14:12:00Z'};
  const completed = completeRevisit(saved, task.id, result);
  const fresh = addObservation(completed,{...result,id:'new-night',effect:'negative',note:'床头有水声',observedAt:'2026-12-03T14:15:00Z'});
  const next = buildRevisitPlan(fresh, ['quiet'], 'night');
  assert.notEqual(next.items[0].id, task.id);
  assert.equal(next.items[0].sourceObservationId, 'new-night');
  const nextSaved = saveRevisitPlan(fresh, next);
  assert.equal(isLivingExperience(nextSaved), true);
  assert.ok(nextSaved.revisitTasks?.some(t => t.id === task.id && t.resultObservationId === 'result'));
  const day = buildLivingDay(fresh).find(s => s.id==='sleep')!;
  assert.ok(day.mixed.includes('quiet'));
});

test('multiple destinations preserve revision history, unknown inputs and actual or estimated time sources', async () => {
  const {addDestination, activeDestinations, travelBurden} = await import('../src/core/living-destinations.ts');
  const company = {id:'place1', kind:'work' as const, name:'公司', weeklyTrips:5, oneWayMinutes:30, timeSource:'measured' as const,
    oneWayFare:3, recordedAt:'2026-12-02T04:05:00Z', notes:'从东门出发'};
  const added = addDestination(empty, company);
  const shop = {...company, id:'place2', kind:'parcel' as const, name:'驿站', weeklyTrips:1, timeSource:'estimated' as const, oneWayMinutes:10, oneWayFare:0};
  const changed = addDestination(addDestination(added, shop), {...company, id:'place3', replacesId:company.id, oneWayMinutes:40});
  const withUnknown = addDestination(changed, {id:'place4',kind:'school',name:'夜校',weeklyTrips:2,recordedAt:company.recordedAt});
  assert.equal(activeDestinations(withUnknown).length, 3);
  assert.equal(withUnknown.destinations?.length, 4);
  assert.equal(addDestination(added,company),added);
  assert.throws(()=>addDestination(changed,{...company,id:'stale',replacesId:company.id}));
  assert.equal(isLivingExperienceExtension(changed,{...changed,destinations:[shop]}),false);
  const result = travelBurden(withUnknown);
  assert.equal(result.weeklyMinutes,420);
  assert.equal(result.monthlyMinutes,1820);
  assert.equal(result.weeklyFare,30);
  assert.deepEqual(result.timeMissing,['夜校']);
  assert.deepEqual(result.fareMissing,['夜校']);
  assert.equal(result.estimatedRoutes,1);
  assert.ok(buildLivingDay(withUnknown).find(s=>s.id==='commute')!.destinations.some(d=>d.name==='公司'));
  assert.equal(isLivingExperience(withUnknown),true);
  assert.equal(isLivingExperience({...added,destinations:[{...company,longitude:1}]}),false);
  assert.equal(isLivingExperience({...added,destinations:[{...company,replacesId:'missing'}]}),false);
});
