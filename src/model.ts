import type { RiskBook } from './core/risk-book.ts';
import type { RentalLedger } from './core/rental-ledger.ts';
import type {PhotoAttachments} from './core/photo-original.ts';
import { playbook, type GuideProfile } from './playbook.ts';
import type { DecisionCosts } from './decision-model.ts';
import type { MeasuredRoom } from './core/measured-room.ts';
import type { SavedAnalysis } from './analysis-model.ts';
import type { ContractItem, ContractReply, ContractVersion } from './contract-model.ts';
import type { HouseStage, PendingReview, RentalPhase } from './rental-journey.ts';
export type { HouseStage } from './rental-journey.ts';

export const checklist = playbook.map(({ title, hint }) => [title, hint] as const);

export type CheckState = '未查' | '已检查' | '待复看';
export type NoteKind = '现场观察' | '对方承诺';
export type Decision = '安排复看' | '继续谈' | '放弃此房';
export const decisionStages: Record<Decision, HouseStage> = {
  安排复看: '待复看', 继续谈: '谈判签约', 放弃此房: '已放弃',
};
export type LayoutScheme = 'reading' | 'flow';
export interface RoomLayout {
  version: 1;
  time: number;
  positions: Record<string, { x: number; y: number; r: number }>;
}
export interface RentalBudget { rent: number; deposit: number; extras: number }
export interface HandoverReceipt {
  findingId: string;
  visitId: string;
  checkId: string;
  sourceRevision: number;
  body: string;
  speaker: string;
  checkTitle: string;
  sourceCreatedAt: number;
  accepted: boolean;
  revision: number;
  updatedAt: number;
}
export interface House {
  id: string;
  name: string;
  visitId: string;
  createdAt: number;
  stage?: HouseStage;
  /** Legacy v5 field. New writes use stage. */
  rentalPhase?: RentalPhase;
  revisitAt?: string;
  phaseAcknowledgements?: { at: number; phase: RentalPhase; review: PendingReview }[];
  rentalTasks?: Record<string, boolean>;
  handoverReceipts?: HandoverReceipt[];
  rentalBudget?: RentalBudget;
  decisionCosts?: DecisionCosts;
  guideProfile?: GuideProfile;
  windowStudy?: import('./core/daylight-study.ts').WindowStudy;
  spatialSketch?: import('./core/home-sketch.ts').HomeSketchData;
  livingExperience?: import('./core/living-experience.ts').LivingExperience;
  candidateSources?: import('./core/candidate-import.ts').CandidateSource[];
  riskBook?: RiskBook;
  rentalLedger?: RentalLedger;
  measuredRooms?: MeasuredRoom[];
  roomLayouts?: Partial<Record<LayoutScheme, RoomLayout>>;
  lastRoomLayout?: LayoutScheme;
}
export interface Check {
  id: string;
  houseId: string;
  visitId: string;
  title: string;
  hint: string;
  order: number;
  status: CheckState;
  defect?: string;
  revision: number;
}
export interface Finding extends PhotoAttachments {
  id: string;
  houseId: string;
  visitId: string;
  checkId: string;
  kind: NoteKind;
  body: string;
  speaker: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
}
export interface ViewState {
  houses: House[];
  house?: House;
  checks: Check[];
  findings: Finding[];
  checkId?: string;
  visits: VisitSummary[];
  todos: FollowUp[];
  contracts: ContractVersion[];
  contractItems: ContractItem[];
  analyses: SavedAnalysis[];
}
export type FindingInput = Omit<Finding, 'revision' | 'createdAt' | 'updatedAt'>;

export interface Visit {
  id: string;
  houseId: string;
  createdAt: number;
  endedAt?: number;
  decision?: Decision;
  revisitAt?: string;
}
export interface SourceRef {
  kind: 'check' | 'finding';
  id: string;
}
export interface SelectedSource extends SourceRef {
  revision: number;
}
type FollowUpOrigin =
  | { source: SourceRef; visitId: string; versionId?: never }
  | { source: { kind: 'contract'; id: string }; versionId: string; visitId?: never };

export type FollowUp = FollowUpOrigin & {
  id: string;
  houseId: string;
  label: string;
  context: string;
  done: boolean;
  revision: number;
  contentRevision?: number;
  replies: ContractReply[];
  createdAt: number;
};
export interface VisitSummary {
  visit: Visit;
  checks: Check[];
  findings: Finding[];
}
