import type { House, ViewState } from './model.ts';

export const phaseLabels = {
  prepare: '租房准备',
  viewing: '正在看房',
  signing: '即将签约',
  movein: '刚刚入住',
  living: '正在居住',
  leaving: '即将退租',
} as const;

export type RentalPhase = keyof typeof phaseLabels;

export const stageLabels = ['租房准备', '看房中', '待复看', '谈判签约', '刚刚入住', '正在居住', '即将退租', '已放弃'] as const;
export type HouseStage = typeof stageLabels[number];
export const phaseStages: Record<RentalPhase, HouseStage> = {
  prepare: '租房准备', viewing: '看房中', signing: '谈判签约', movein: '刚刚入住', living: '正在居住', leaving: '即将退租',
};
const stagePhases: Record<HouseStage, RentalPhase> = {
  租房准备: 'prepare', 看房中: 'viewing', 待复看: 'viewing', 谈判签约: 'signing',
  刚刚入住: 'movein', 正在居住: 'living', 即将退租: 'leaving', 已放弃: 'viewing',
};
type StageRecord = Pick<House, 'stage' | 'rentalPhase'>;

// Before v6 a departure and the phase picker independently wrote these fields.
// Keep an abandoned house archived and keep a concrete departure decision over generic viewing.
export function stageOf({ stage, rentalPhase }: StageRecord): HouseStage {
  if (stage === '已放弃') return stage;
  if (rentalPhase && Object.hasOwn(phaseStages, rentalPhase) && rentalPhase !== 'viewing') return phaseStages[rentalPhase];
  return stage && Object.hasOwn(stagePhases, stage) ? stage : '看房中';
}

export function normalizeHouse(house: House): House {
  const { rentalPhase, ...record } = house;
  return { ...record, stage: stageOf(house) };
}

export function phaseOf(house: StageRecord): RentalPhase {
  return stagePhases[stageOf(house)];
}

export function isOccupancyPhase(phase: RentalPhase) {
  return phase === 'movein' || phase === 'living' || phase === 'leaving';
}

export function pendingContractCount(items: ViewState['contractItems'], latestId?: string) {
  return items.filter(item => item.versionId === latestId && !item.verified && item.attention !== '信息提示').length;
}

export function pendingReview(items: ViewState['contractItems'], versionId?: string) {
  if (!versionId) return undefined;
  const questions = items.filter(item => item.versionId === versionId && !item.verified && item.attention !== '信息提示')
    .map(({ id, revision, question }) => ({ id, revision, question }))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return questions.length ? { versionId, questions } : undefined;
}
export type PendingReview = NonNullable<ReturnType<typeof pendingReview>>;

export function contractBlockReason(count: number) {
  return `最新合同还有 ${count} 项待核实。可先核对合同，也可登记实际租住阶段并保留待核实事项。`;
}

export function isLocalAppointment(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] && hour <= 23 && minute <= 59;
}

export function appointmentLabel(value: string) {
  const [date, time] = value.split('T');
  const [year, month, day] = date.split('-').map(Number);
  return `${year}年${month}月${day}日 ${time}`;
}

interface PhaseDetails {
  lead: string;
  detail: string;
  action: string;
  tasks: readonly (readonly [id: string, label: string])[];
}

export const phaseDetails: Record<RentalPhase, PhaseDetails> = {
  prepare: {
    lead: '先算一笔入住账', detail: '明确月租上限与首月费用', action: '制定租房预算',
    tasks: [
      ['monthly-rent', '写下可接受的月租上限'],
      ['move-costs', '预留押金、搬家与首月杂费'],
      ['fees-to-ask', '列出看房前要核实的费用'],
    ],
  },
  viewing: { lead: '现场逐项核对', detail: '记录房屋情况与对方承诺', action: '继续看房', tasks: [] },
  signing: { lead: '签约前核对', detail: '维修责任与押金条款', action: '核对合同条款', tasks: [] },
  movein: {
    lead: '入住交接', detail: '与出租人当面核对并留档', action: '打开交接清单',
    tasks: [
      ['condition-photos', '拍照记录房间现状'],
      ['meter-readings', '核对水电表读数'],
      ['keys-inventory', '清点钥匙、家具与家电'],
    ],
  },
  living: { lead: '调整家具位置', detail: '先试放，再添置', action: '继续空间布置', tasks: [] },
  leaving: {
    lead: '退租交接', detail: '对照入住记录，核对押金', action: '打开退租清单',
    tasks: [
      ['compare-condition', '对照入住照片核对房屋现状'],
      ['final-meter', '结清水电并记录最后读数'],
      ['deposit-return', '核对押金结算明细与退款时间'],
    ],
  },
};

export function journeyAction(house: House, data: Pick<ViewState, 'contracts' | 'contractItems' | 'todos'>) {
  const stage = stageOf(house);
  const phase = phaseOf(house);
  const latest = data.contracts[0];
  const pending = pendingContractCount(data.contractItems, latest?.id);
  if (stage === '已放弃') return { destination: 'todos', lead: '查看已保存的资料', detail: '这套房已放弃', action: '查看房屋记录' };
  if (stage === '待复看') {
    const count = data.todos.filter(todo => !todo.done && (!todo.versionId || todo.versionId === latest?.id)).length;
    return { destination: 'todos', lead: '带着待办去复看',
      detail: house.revisitAt ? '复看预约 · ' + appointmentLabel(house.revisitAt) : (count ? `还有 ${count} 项复看待办` : '回顾现场记录与待问事项'),
      action: '打开复看待办' };
  }
  if (stage === '谈判签约' && latest) {
    return { destination: 'contracts', action: phaseDetails.signing.action, lead: phaseDetails.signing.lead,
      detail: pending ? `合同 V${latest.number} · 还有 ${pending} 项待核实` : `继续核对合同 V${latest.number} 的原文与约定` };
  }
  const destination = phase === 'viewing' ? 'visit' : phase === 'signing' ? 'contracts' : phase === 'living' ? 'space' : 'tasks';
  return { ...phaseDetails[phase], destination };
}

export function isRentalTask(phase: RentalPhase, taskId: string): boolean {
  return Object.hasOwn(phaseDetails, phase) && phaseDetails[phase].tasks.some(([id]) => id === taskId);
}
