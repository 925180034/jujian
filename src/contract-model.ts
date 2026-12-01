import type { NoteKind } from './model.ts';

export const contractCategories = ['租金押金', '额外费用', '维修责任', '提前退租'] as const;
export const comparisons = ['文字相符', '表述有差异', '当前材料未找到'] as const;
export const attentionLevels = ['需要确认', '重点关注', '信息提示'] as const;
export const evidenceKinds = ['合同原文', '补充约定', '口头答复'] as const;

export type Category = typeof contractCategories[number];
export type Comparison = typeof comparisons[number];
export type Attention = typeof attentionLevels[number];
export type EvidenceKind = typeof evidenceKinds[number];

export function historicalTodo(todo: { versionId?: string }, currentVersionId?: string) {
  return todo.versionId !== undefined && todo.versionId !== currentVersionId;
}

export const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const wordWarningLabels = {
  revisions: '文档含修订。正文采用插入后的文字，省略删除和移出内容，请核对原件中的修订。',
  embedded: '图片、印章、文本框及嵌入附件中的内容未提取。',
  ancillary: '页眉、页脚、批注、脚注或尾注未提取。',
  layout: '编号、域、合并单元格或其他复杂排版可能影响文字含义，请对照原件。',
};
export type WordWarning = keyof typeof wordWarningLabels;

export interface ContractSegment {
  id: string;
  text: string;
  page?: number;
  transcription?: 'ocr' | 'manual';
  reviewed?: boolean;
}

export interface ContractInput {
  source: 'paste' | 'pdf' | 'docx' | 'image';
  scope: 'full' | 'excerpt' | 'partial';
  segments: ContractSegment[];
  filename?: string;
  originalFile?: Blob;
  pageCount?: number;
  wordWarnings?: WordWarning[];
  failedPages?: { page: number; reason: string }[];
}

export interface ContractVersion extends ContractInput {
  id: string;
  houseId: string;
  number: number;
  createdAt: number;
}

export interface Quote {
  versionId: string;
  segmentId: string;
  start: number;
  end: number;
  text: string;
}

export interface ContractItemDraft {
  question: string;
  attention: Attention;
  category?: Category;
  promiseId?: string;
  promiseRevision?: number;
  sourceKind?: NoteKind;
  comparison?: Comparison;
  quote?: Quote;
}

export interface ContractEvidenceContext {
  question: string;
  contentRevision: number;
  category?: Category;
  comparison?: Comparison;
  promiseText?: string;
  sourceKind?: NoteKind;
  quote?: Quote;
}

export interface ContractReply {
  id: string;
  body: string;
  createdAt: number;
  context?: ContractEvidenceContext;
}

export interface Verification {
  id: string;
  createdAt: number;
  action: 'verify' | 'reopen';
  basis?: EvidenceKind;
  note: string;
  quote?: Quote;
  context?: ContractEvidenceContext;
}

export interface ContractItem extends ContractItemDraft {
  id: string;
  houseId: string;
  versionId: string;
  revision: number;
  contentRevision: number;
  promiseText?: string;
  promiseSpeaker?: string;
  sourceVisitId?: string;
  sourceCreatedAt?: number;
  sourceCheckTitle?: string;
  analysis?: {
    requestId: string;
    candidateKey: string;
    scope: ContractVersion['scope'];
    segmentIds: string[];
    reason: string;
    edited?: boolean;
  };
  verified: boolean;
  history: Verification[];
  replies: ContractReply[];
}
