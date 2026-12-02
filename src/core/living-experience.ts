import {equalValue} from './equal-value.ts';
import {hasFields, validLivingTimestamp} from './living-fields.ts';
import {activeDestinations, validDestinations, type LivingDestination} from './living-destinations.ts';

export const dimensionLabels = {
  quiet: '隔音', light: '采光', privacy: '遮光与隐私', commute: '通勤',
  safety: '夜归与公共区域', convenience: '生活便利', comfort: '通风与舒适', space: '空间动线',
} as const;
export const periodLabels = {morning: '早晨', noon: '午间', evening: '傍晚', night: '夜间', unknown: '时段未记'} as const;
export const sourceLabels = {observed: '亲自观察', reported: '他人转述'} as const;
export const effectLabels = {positive: '符合期待', negative: '有困扰', neutral: '暂不判断'} as const;
export const remedyLabels = {self: '可自行改善', agreement: '需要协商', fixed: '难以改变', unknown: '改善条件待查'} as const;
export type LivingDimension = keyof typeof dimensionLabels;
export type LivingPeriod = keyof typeof periodLabels;
export type VisitPeriod = Exclude<LivingPeriod, 'unknown'>;
export const visitPeriods: VisitPeriod[] = ['morning', 'noon', 'evening', 'night'];

export type LivingObservation = {
  id: string;
  dimension: LivingDimension;
  room: string;
  period: LivingPeriod;
  source: keyof typeof sourceLabels;
  effect: keyof typeof effectLabels;
  note: string;
  observedAt: string;
  timeBasis?: 'entry';
  window?: 'open' | 'closed';
  conditions?: string;
  reportedBy?: string;
  checkId?: string;
  remedy?: keyof typeof remedyLabels;
  improvementBudget?: number;
};

export type LivingRevisitTask = {
  id: string;
  checkId: string;
  title: string;
  room: string;
  dimension: LivingDimension;
  period: VisitPeriod;
  minutes: number;
  reason: string;
  sourceObservationId?: string;
  resultObservationId?: string;
};

export type LivingExperience = {
  revision: number;
  observations: LivingObservation[];
  commuteMinutes?: number;
  petsAllowed?: boolean;
  privateBathroom?: boolean;
  revisitTasks?: LivingRevisitTask[];
  destinations?: LivingDestination[];
};

interface MicroCheck {
  id: string; dimension: LivingDimension; periods: VisitPeriod[]; place: string;
  title: string; instruction: string; minutes: number; priority: number;
}
export const livingChecks: MicroCheck[] = [
  {id:'bed-wall', dimension:'quiet', periods:['night'], place:'卧室', title:'在床头听共墙和立管',
    instruction:'在准备放床的位置静听，分别记录开窗、关窗时听到的车声、邻居用水声或外机振动。', minutes:7, priority:8},
  {id:'return-route', dimension:'safety', periods:['night','evening'], place:'夜归路线', title:'走一段回家的路',
    instruction:'从常用入口走到楼门，留意路灯、盲角、楼道堆物和门禁，记下具体位置。', minutes:9, priority:9},
  {id:'curtain', dimension:'privacy', periods:['night','morning'], place:'卧室', title:'拉上窗帘看看遮光与对视',
    instruction:'在床边和书桌旁观察窗帘缝隙、对面住户视线、路灯或招牌光。', minutes:4, priority:5},
  {id:'daylight', dimension:'light', periods:['morning','noon','evening'], place:'主要活动房间', title:'关灯看实际采光与遮挡',
    instruction:'走到平时读书或办公的位置，记窗向、楼栋遮挡、天气，以及这个时段有没有直晒。', minutes:6, priority:7},
  {id:'station-walk', dimension:'commute', periods:['morning','evening'], place:'通勤路线', title:'从房门实走到车站',
    instruction:'计一下等电梯、过街、绕路和走到站台的时间。到工作地点的全程可另填单程实测。', minutes:12, priority:7},
  {id:'pickup', dimension:'convenience', periods:['morning','noon','evening','night'], place:'小区周边', title:'走到常用取件或投放点',
    instruction:'选一个日常目的地，记下从楼门步行多久、开放时间和大件能否送上楼。', minutes:5, priority:3},
  {id:'ventilation', dimension:'comfort', periods:['morning','noon','evening','night'], place:'厨房或卫生间', title:'检查排烟、排水与通风',
    instruction:'在担心的位置闻一闻，记录开窗、开排风或用水前后的变化，也可补充潮湿和外机热风。', minutes:5, priority:4},
  {id:'laundry', dimension:'space', periods:['morning','noon','evening','night'], place:'洗衣与晾晒区', title:'走一遍洗衣到晾晒的动线',
    instruction:'从洗衣机走到晾衣位置，查看门洞、插座、转角和衣物展开后占用的通道。', minutes:5, priority:3},
  {id:'morning-sound', dimension:'quiet', periods:['morning','noon','evening'], place:'卧室', title:'听一听当时的环境声',
    instruction:'留意窗外施工、车流、垃圾清运或学校广播，记下窗户状态及声源方向。', minutes:5, priority:4},
];

const checksById = new Map(livingChecks.map(check => [check.id, check]));
const observationFields = ['id','dimension','room','period','source','effect','note','observedAt','timeBasis','window','conditions','reportedBy','checkId','remedy','improvementBudget'];
const taskFields = ['id','checkId','title','room','dimension','period','minutes','reason','sourceObservationId','resultObservationId'];
const experienceFields = ['revision','commuteMinutes','petsAllowed','privateBathroom','observations','revisitTasks','destinations'];
const allowed = (v: unknown, labels: object): v is string => typeof v === 'string' && Object.hasOwn(labels, v);
const textField = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const optText = (v: unknown, max: number) => v === undefined || textField(v, max);
const integer = (v: unknown, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max;
function isObservation(v: unknown): v is LivingObservation {
  return hasFields(v, observationFields) && textField(v.id, 150) && textField(v.room, 80) && textField(v.note, 2000) &&
    allowed(v.dimension, dimensionLabels) && allowed(v.period, periodLabels) && allowed(v.source, sourceLabels) &&
    allowed(v.effect, effectLabels) && validLivingTimestamp(v.observedAt) && (v.timeBasis===undefined || v.timeBasis==='entry') &&
    (v.window === undefined || v.window === 'open' || v.window === 'closed') && optText(v.conditions, 300) &&
    (v.reportedBy === undefined || (v.source === 'reported' && textField(v.reportedBy, 80))) &&
    (v.checkId === undefined || (typeof v.checkId === 'string' && checksById.get(v.checkId)?.dimension === v.dimension)) &&
    (v.remedy === undefined || allowed(v.remedy, remedyLabels)) &&
    (v.improvementBudget === undefined || (typeof v.improvementBudget === 'number' && Number.isFinite(v.improvementBudget) &&
      v.improvementBudget >= 0 && v.improvementBudget <= 1_000_000));
}

function matchesResult(task: LivingRevisitTask, obs?: LivingObservation) {
  return !!obs && obs.checkId === task.checkId && obs.dimension === task.dimension && obs.room === task.room &&
    obs.period === task.period && obs.source === 'observed';
}
function taskId(checkId: string, period: VisitPeriod, room: string, newConcern?: string) {
  return JSON.stringify(newConcern ? [checkId, period, room, newConcern] : [checkId, period, room]);
}
function isTask(v: unknown, observations: Map<string, LivingObservation>): v is LivingRevisitTask {
  if (!hasFields(v, taskFields) || typeof v.checkId !== 'string' || !textField(v.room, 80) ||
    !visitPeriods.includes(v.period as VisitPeriod) || !textField(v.title, 140) || !textField(v.reason, 500) ||
    !integer(v.minutes, 30) || v.minutes === 0) return false;
  const check = checksById.get(v.checkId);
  if (!check || v.dimension !== check.dimension || !check.periods.includes(v.period as VisitPeriod) ||
    typeof v.id !== 'string') return false;
  const original = taskId(v.checkId, v.period as VisitPeriod, v.room as string);
  const followUp = typeof v.sourceObservationId === 'string' &&
    observations.get(v.sourceObservationId)?.effect === 'negative' && taskId(v.checkId, v.period as VisitPeriod, v.room as string, v.sourceObservationId);
  if (v.id !== original && v.id !== followUp) return false;
  if (v.sourceObservationId !== undefined) {
    const origin = observations.get(v.sourceObservationId as string);
    if (!origin || origin.dimension !== v.dimension || origin.room !== v.room) return false;
  }
  return v.resultObservationId === undefined ||
    (v.resultObservationId !== v.sourceObservationId && matchesResult(v as LivingRevisitTask, observations.get(v.resultObservationId as string)));
}

export function isLivingExperience(v: unknown): v is LivingExperience {
  if (!hasFields(v, experienceFields) || !integer(v.revision, Number.MAX_SAFE_INTEGER) || v.revision === 0 ||
    (v.commuteMinutes !== undefined && !integer(v.commuteMinutes, 1440)) ||
    (v.petsAllowed !== undefined && typeof v.petsAllowed !== 'boolean') ||
    (v.privateBathroom !== undefined && typeof v.privateBathroom !== 'boolean') ||
    !Array.isArray(v.observations) || !v.observations.every(isObservation)) return false;
  const observations = new Map(v.observations.map(o => [o.id, o]));
  if (observations.size !== v.observations.length || (v.destinations !== undefined && !validDestinations(v.destinations))) return false;
  return v.revisitTasks === undefined || (Array.isArray(v.revisitTasks) &&
    v.revisitTasks.every(t => isTask(t, observations)) && new Set(v.revisitTasks.map(t => t.id)).size === v.revisitTasks.length);
}

export function isLivingExperienceExtension(previous: LivingExperience | undefined, next: LivingExperience) {
  if (!previous) return true;
  if (!previous.observations.every((old, index) => equalValue(old, next.observations[index]))) return false;
  if (!(previous.destinations ?? []).every((d,i)=>equalValue(d, next.destinations?.[i]))) return false;
  return (previous.revisitTasks ?? []).every((old, index) => {
    const current = next.revisitTasks?.[index];
    return !!current && equalValue(old, {...current, resultObservationId: old.resultObservationId}) &&
      (!old.resultObservationId || current.resultObservationId === old.resultObservationId);
  });
}

export function addObservation(current: LivingExperience, observation: LivingObservation): LivingExperience {
  if (!isObservation(observation)) throw new Error('请检查观察文字、位置、时间和条件。');
  const previous = current.observations.find(o => o.id === observation.id);
  if (previous && !equalValue(previous, observation)) throw new Error('这条观察已有不同内容，请另记一条。');
  if (previous) return current;
  return {...current, revision: current.revision + 1, observations: [...current.observations, observation]};
}

export function periodAtHour(hour: number): VisitPeriod {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 16) return 'noon';
  return hour >= 16 && hour < 20 ? 'evening' : 'night';
}

type DayPreference = {wakeTime?: string; sleepTime?: string; workDays?: number};
type Scene = {id: string; title: string; period: VisitPeriod; time?: string; dimensions: LivingDimension[]; fact?: string};
export function buildLivingDay(experience: LivingExperience, preferences: DayPreference = {}) {
  const wake = preferences.wakeTime;
  const sleep = preferences.sleepTime;
  const scenes: Scene[] = [
    {id:'wake', title:'起床与拉开窗帘', period: wake ? periodAtHour(Number(wake.slice(0,2))) : 'morning', time:wake, dimensions:['light','privacy','quiet']},
    {id:'commute', title:'出门通勤', period:'morning', dimensions:['commute'],
      fact: experience.commuteMinutes === undefined ? undefined : '已填单程实测 ' + experience.commuteMinutes + ' 分钟'},
    {id:'midday', title:'在家用餐或工作', period:'noon', dimensions:['light','quiet','comfort','space']},
    {id:'errands', title:'吃饭与取件', period:'evening', dimensions:['convenience','comfort']},
    {id:'return', title:'晚间回家', period:'night', dimensions:['safety','commute','convenience']},
    {id:'wash', title:'洗澡与晾衣', period:'night', dimensions:['comfort','space']},
    {id:'sleep', title:'准备睡觉', period:sleep ? periodAtHour(Number(sleep.slice(0,2))) : 'night', time:sleep, dimensions:['quiet','privacy']},
  ];
  const destinations = activeDestinations(experience).filter(d=>d.weeklyTrips!==0);
  function routeScene(route:LivingDestination) {
    if (route.period === 'night') return 'return';
    if (route.period === 'evening') return 'errands';
    if (route.period === 'noon') return 'midday';
    if (route.period === 'morning' || ['work','school','transit'].includes(route.kind)) return 'commute';
    return 'errands';
  }
  return scenes.map(scene => {
    const evidence = experience.observations.filter(o => o.period === scene.period && scene.dimensions.includes(o.dimension) &&
      (!['wake','sleep'].includes(scene.id) || /卧|床|睡/.test(o.room)));
    const atScene = evidence.filter(o => o.source === 'observed');
    const missing = scene.dimensions.filter(d => !atScene.some(o => o.dimension === d));
    const mixed = scene.dimensions.filter(d => atScene.some(o=>o.dimension===d && o.effect==='positive') &&
      atScene.some(o=>o.dimension===d && o.effect==='negative'));
    return {...scene, evidence, missing, mixed, destinations:destinations.filter(d=>routeScene(d)===scene.id)};
  });
}

type Candidate = {task: LivingRevisitTask; score: number};
function candidatesForPeriod(experience: LivingExperience, priorities: readonly string[], period: VisitPeriod) {
  const candidates: Candidate[] = [];
  for (const check of livingChecks.filter(check => check.periods.includes(period))) {
    const rooms = new Map<string,LivingObservation[]>();
    for (const o of experience.observations) {
      if (o.dimension !== check.dimension || o.room==='位置未记') continue;
      if (check.id==='bed-wall' && !/卧|床|睡/.test(o.room)) continue;
      const notes = rooms.get(o.room) ?? [];
      notes.push(o);
      rooms.set(o.room, notes);
    }
    if (!rooms.size) rooms.set(check.place, []);
    for (const [room, notes] of rooms) {
      // With minute-level timestamps, later entries break ties.
      const here = notes.reverse().sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
      const samePeriod = here.filter(o => o.period === period);
      const relatedTasks = (experience.revisitTasks ?? []).filter(t => t.period === period && t.checkId === check.id && t.room === room);
      const opened = relatedTasks.find(t=>!t.resultObservationId);
      const resultIds = new Set(relatedTasks.map(t=>t.resultObservationId));
      const resultIndex = here.findIndex(o=>resultIds.has(o.id));
      const lastResult = here[resultIndex];
      const moreRecent = lastResult ? here.slice(0,resultIndex) : here;
      const concern = moreRecent.find(o=>o.period===period && o.effect==='negative' && (!o.checkId || o.checkId===check.id));
      if (lastResult && !concern) continue;
      const relevant = samePeriod.find(o => o.checkId === check.id && o.source === 'observed');
      if (!concern && relevant && relevant.effect !== 'negative') continue;
      const crossPeriodConcern = here.find(o=>o.effect==='negative' && o.period!==period && !o.checkId);
      const source = concern ?? relevant ?? samePeriod[0] ?? crossPeriodConcern ?? here[0];
      const id = taskId(check.id, period, room, lastResult ? concern?.id : undefined);
      const score = check.priority + (priorities.includes(check.dimension) ? 12 : 0) +
        (source?.effect === 'negative' ? 9 : 0) + (source?.source === 'reported' ? 4 : 0);
      let reason = periodLabels[period] + '还没有此项实地记录。';
      if (source?.source === 'reported') reason = '已有' + periodLabels[source.period] + '转述，需亲自到场确认。';
      else if (source?.effect === 'negative') reason = periodLabels[source.period] + '曾记下困扰，复看时再查具体原因。';
      else if (source && source.period !== period) reason = '已有' + periodLabels[source.period] + '记录，' + periodLabels[period] + '仍需实地确认。';
      else if (source) reason = '同一位置已有观察，还可以针对这项细节检查。';
      candidates.push({score, task:opened ?? {id, checkId:check.id, dimension:check.dimension, title:check.title, period, room,
        minutes:check.minutes, reason, ...(source && {sourceObservationId:source.id})}});
    }
  }
  return candidates.sort((a,b) => b.score - a.score);
}

export type LivingRevisitPlan = {period: VisitPeriod; minutes: number; items: LivingRevisitTask[]};
export function buildRevisitPlan(experience: LivingExperience, priorities: readonly string[] = [], selectedPeriod?: VisitPeriod): LivingRevisitPlan {
  const periods = selectedPeriod ? [selectedPeriod] : (['night','morning','evening','noon'] as const);
  const plans = periods.map(period => {
    const items: LivingRevisitTask[] = [];
    let minutes = 0;
    let firstScore = -1;
    for (const {task, score} of candidatesForPeriod(experience, priorities, period)) {
      if (task.minutes + minutes > 30 || items.some(item => item.checkId === task.checkId)) continue;
      if (!items.length) firstScore = score;
      items.push(task);
      minutes += task.minutes;
    }
    return {plan:{period, items, minutes}, firstScore};
  });
  return plans.sort((a,b) => b.firstScore - a.firstScore)[0].plan;
}
export function saveRevisitPlan(current: LivingExperience, plan: LivingRevisitPlan): LivingExperience {
  const saved = current.revisitTasks ?? [];
  const additions = plan.items.filter(task => !saved.some(row => row.id === task.id));
  if (!additions.length) return current;
  const next = {...current, revision: current.revision + 1, revisitTasks: [...saved, ...additions]};
  if (!isLivingExperience(next)) throw new Error('复看建议已变化，请重新查看。');
  return next;
}
export function completeRevisit(current: LivingExperience, taskId: string, observed: LivingObservation): LivingExperience {
  const task = current.revisitTasks?.find(t => t.id === taskId);
  if (!task || !matchesResult(task, observed)) throw new Error('请在计划时段和位置，记录这项检查的亲身观察。');
  if (task.resultObservationId && task.resultObservationId !== observed.id) throw new Error('这项复看已有结果，可另记一条观察。');
  const updated = addObservation(current, observed);
  if (task.resultObservationId) return updated;
  return {...updated, revision: current.revision + 1,
    revisitTasks: current.revisitTasks!.map(t => t.id === taskId ? {...t, resultObservationId: observed.id} : t)};
}
