import type { ContractItemDraft, ContractVersion } from './contract-model.ts';

export interface ServiceInfo {
  available: boolean;
  provider: string;
  model: string;
  retention: string;
  policyUrl: string;
  policyVersion: string;
}

export interface AnalysisMaterial {
  scope: ContractVersion['scope'];
  segments: { id: string; text: string }[];
  promises: { id: string; text: string }[];
}

export interface AnalysisRequest extends AnalysisMaterial {
  requestId: string;
  confirmed: true;
  policyVersion: string;
}

export interface Candidate {
  key: string;
  draft: ContractItemDraft;
  reason: string;
}

export interface AnalysisSources {
  houseId: string;
  versionId: string;
  segmentIds: string[];
  scope: ContractVersion['scope'];
  promises: { id: string; revision: number }[];
}

export interface AnalysisResult {
  candidates: Candidate[];
  rejected: number;
}

export interface SavedAnalysis extends AnalysisSources, AnalysisResult {
  maskTerms?: string[];
  requestId: string;
  fingerprint: string;
  attemptId: string;
  status: 'pending' | 'failed' | 'ready';
  updatedAt: number;
  accepted: { key: string; itemId: string }[];
}

export async function analysisFingerprint(material: AnalysisMaterial, sources: AnalysisSources, policyVersion: string) {
  const snapshot = [policyVersion, sources.houseId, sources.versionId, material.scope, sources.segmentIds,
    sources.promises.map(p => [p.id, p.revision]), material.segments.map(s => [s.id, s.text]),
    material.promises.map(p => [p.id, p.text])];
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(snapshot)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
