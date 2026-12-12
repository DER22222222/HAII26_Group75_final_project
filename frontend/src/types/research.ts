// Mirrors backend/app/schemas/research.py (SSD v1.1 sections 4 and 8.4-8.7).

export type SourceType =
  | "OFFICIAL_INSTITUTION"
  | "OFFICIAL_DEPARTMENT"
  | "OFFICIAL_LAB_OR_FACULTY"
  | "GOVERNMENT"
  | "SCHOLARLY"
  | "NEWS_OR_MEDIA"
  | "OTHER"
  | "USER_PROVIDED";
export type EvidenceStatus = "FOUND" | "INSUFFICIENT" | "NOT_FOUND" | "CONFLICT" | "ERROR";
export type EvidenceType = "FACT" | "INTERPRETATION" | "ESTIMATE" | "USER_OPINION";
export type Level = "LOW" | "MEDIUM" | "HIGH";
export type EvidenceReviewStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "NEEDS_CLARIFICATION";
export type DraftReviewStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "UNKNOWN" | "NEEDS_CLARIFICATION";
export type JobStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "RATE_LIMITED";

export interface SourceDocument {
  id: string;
  provider: string;
  provider_reference: string | null;
  title: string | null;
  url: string;
  domain: string | null;
  source_type: SourceType;
  published_at: string | null;
  retrieved_at: string;
  raw_snippet: string | null;
  content_summary: string | null;
}

export interface EvidenceItem {
  id: string;
  alternative_id: string;
  criterion_id: string | null;
  source_ids: string[];
  claim_text: string;
  original_claim_text?: string; // provider's text, kept unchanged when the user edits
  evidence_type: EvidenceType;
  status: EvidenceStatus;
  relevance: Level | null;
  source_quality: Level | null;
  confidence_note: string | null;
  extracted_by: string;
  review_status: EvidenceReviewStatus;
  review_note?: string;
  reviewed_at?: string | null;
  created_at: string;
  job_id?: string;
}

export interface ScoreDraft {
  id: string;
  alternative_id: string;
  criterion_id: string;
  value: number;
  rationale: string;
  evidence_ids: string[];
  limitations: string[];
  basis: "SUBJECTIVE_FIT" | "QUANTITATIVE";
  score_origin: "AI";
  review_status: DraftReviewStatus;
  edited_value?: number | null;
  reviewed_at?: string | null;
  created_at: string;
  job_id?: string;
}

export interface ResearchResult {
  alternative_id: string;
  criterion_id: string;
  status: EvidenceStatus;
  summary: string;
  limitations: string[];
  job_id: string;
  retrieved_at: string | null;
  cached: boolean;
}

export interface ResearchJob {
  id: string;
  alternative_id: string;
  requested_criteria: string[];
  provider: string;
  model: string;
  status: JobStatus;
  error_code: string | null;
  error_message_safe: string | null;
  retry_after_seconds: number | null;
  started_at: string | null;
  completed_at: string | null;
  cached: boolean;
  retrieved_at: string | null;
  attempt?: number;
  next_retry_at?: string | null;
}

export interface ResearchResponse {
  job: ResearchJob;
  alternative_id: string;
  results: {
    criterion_id: string;
    status: EvidenceStatus;
    summary: string;
    limitations: string[];
    evidence: EvidenceItem[];
    score_draft: ScoreDraft | null;
  }[];
  sources: SourceDocument[];
  search_queries: string[];
}

export interface ResearchStatus {
  enabled: boolean;
  provider: string | null;
  model: string | null;
  score_drafts_enabled: boolean;
  max_requests_per_hour: number;
  cache_ttl_hours: number;
}
