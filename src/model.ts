export const checklist = [
  ['用水与渗漏', '打开水龙头，看看水槽下方和墙角。'],
  ['噪声与采光', '在卧室关窗听一会儿，记下看房时段。'],
  ['家电与维修', '试开空调，问清维修联系人和费用。'],
  ['租金与额外费用', '分别记下月租、押金和另收的费用。'],
] as const;

export type CheckState = '未查' | '已检查' | '待复看';
export type NoteKind = '现场观察' | '对方承诺';
export interface House {
  id: string;
  name: string;
  visitId: string;
  createdAt: number;
}
export interface Check {
  id: string;
  houseId: string;
  visitId: string;
  title: string;
  hint: string;
  order: number;
  status: CheckState;
  revision: number;
}
export interface Finding {
  id: string;
  houseId: string;
  visitId: string;
  checkId: string;
  kind: NoteKind;
  body: string;
  speaker: string;
  photo?: Blob;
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
}
export type FindingInput = Omit<Finding, 'revision' | 'createdAt' | 'updatedAt'>;
