import type { House } from './model.ts';

export const phaseLabels = {
  prepare: '租房准备',
  viewing: '正在看房',
  signing: '即将签约',
  movein: '刚刚入住',
  living: '正在居住',
  leaving: '即将退租',
} as const;

export type RentalPhase = keyof typeof phaseLabels;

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

export function phaseOf(house: Pick<House, 'stage' | 'rentalPhase'>): RentalPhase {
  if (house.rentalPhase && Object.hasOwn(phaseLabels, house.rentalPhase)) return house.rentalPhase;
  return house.stage === '谈判签约' ? 'signing' : 'viewing';
}

export function isRentalTask(phase: RentalPhase, taskId: string): boolean {
  return Object.hasOwn(phaseDetails, phase) && phaseDetails[phase].tasks.some(([id]) => id === taskId);
}
