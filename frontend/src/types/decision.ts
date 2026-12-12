// Mirrors backend/app/schemas/decision.py and backend/app/schemas/ai.py (SSD v1.1).
import type { EvidenceItem, ResearchJob, ResearchResult, ScoreDraft, SourceDocument } from "./research";

export type CriterionType = "BENEFIT" | "COST" | "DESIRABILITY";
export type Origin = "user" | "ai";
export type ScoreOrigin = "HUMAN" | "AI" | "HUMAN_EDITED_AI";
export type EvaluationReviewStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "UNKNOWN";
export type CalculationMode = "CONFIRMED_ONLY" | "PROVISIONAL";

export interface Criterion {
  id: string;
  name: string;
  description: string;
  criterion_type: CriterionType;
  score_direction_note: string; // what 10 and 0 mean (SSD 4.8)
  weight: number; // raw weight; normalized at calculation time
  is_active: boolean;
  origin?: Origin; // who proposed it (always confirmed by the user before it is added)
}

export interface Alternative {
  id: string;
  name: string;
  description: string;
  official_url: string | null;
}

export interface Evaluation {
  alternative_id: string;
  criterion_id: string;
  score: number | null; // null = missing, never treated as 0
  rationale: string;
  source_url: string | null;
  evidence_ids: string[];
  score_origin: ScoreOrigin;
  review_status: EvaluationReviewStatus; // only CONFIRMED enters the ranking
  confidence_note: string | null;
  review_action?: ReviewAction;
  reviewed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type ReviewAction = "ACCEPT" | "EDIT" | "REJECT" | "NEEDS_CLARIFICATION" | "MARK_UNKNOWN";

export interface DecisionInput {
  title: string;
  problem_statement: string;
  criteria: Criterion[];
  alternatives: Alternative[];
  evaluations: Evaluation[];
}

export interface CriterionContribution {
  criterion_id: string;
  criterion_name: string;
  weight_normalized: number;
  score: number | null;
  contribution: number | null;
  score_origin: ScoreOrigin | null;
}

export interface RankedAlternative {
  alternative_id: string;
  name: string;
  score: number | null;
  rank: number | null;
  coverage: number;
  is_complete: boolean;
  missing_criteria: string[];
  uses_ai_scores: boolean;
  breakdown: CriterionContribution[];
}

export interface CalculationResult {
  mode: CalculationMode;
  status: "COMPLETE" | "INCOMPLETE" | "PROVISIONAL";
  ranking: RankedAlternative[];
  weights_normalized: Record<string, number>;
  has_missing_data: boolean;
  is_provisional: boolean;
  pending_drafts_excluded: number;
  warnings: string[];
}

export interface SensitivityPoint {
  weight: number;
  scores: Record<string, number | null>;
  leader_id: string | null;
}

export interface LeaderInterval {
  weight_from: number;
  weight_to: number;
  leader_id: string | null;
}

export interface Reversal {
  criterion_id: string;
  criterion_name: string;
  current_weight: number;
  threshold_weight: number;
  direction: "increase" | "decrease";
  previous_leader_id: string | null;
  new_leader_id: string | null;
}

export interface CriterionSensitivity {
  criterion_id: string;
  criterion_name: string;
  current_weight: number;
  series: SensitivityPoint[];
  leader_intervals: LeaderInterval[];
  nearest_reversal: Reversal | null;
}

export interface SensitivityResult {
  current_leader_id: string | null;
  criteria: CriterionSensitivity[];
  most_sensitive: Reversal | null;
  notes: string[];
}

// ---------- AI ----------

export interface AIMeta {
  provider: string;
  model: string;
  is_fallback: boolean;
  notice: string | null;
}

export interface DraftCriterion {
  name: string;
  description: string;
  type: CriterionType;
  score_direction_note: string;
  suggested_weight: number;
}

export interface DraftAlternative {
  name: string;
  description: string;
}

export interface ParseResult {
  title: string;
  problem_statement: string;
  criteria: DraftCriterion[];
  alternatives: DraftAlternative[];
  clarifying_questions: string[];
}

export interface ExplainResult {
  summary: string;
  leader_reasons: string[];
  trade_offs: string[];
  uncertainty_notes: string[];
  reversal_notes: string[];
  reflection_questions: string[];
}

export interface WeightSuggestion {
  criterion_id: string;
  suggested_weight: number;
  reason: string;
}

export interface ChatResult {
  reply: string;
  clarifying_questions: string[];
  weight_suggestions: WeightSuggestion[];
}

export type SuggestionStatus = "pending" | "applied" | "dismissed";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  meta?: AIMeta;
  clarifying_questions?: string[];
  suggestions?: (WeightSuggestion & { status: SuggestionStatus })[];
}

export interface StoredExplanation {
  result: ExplainResult;
  meta: AIMeta;
  weights_key: string; // weights + scores fingerprint when generated, to detect staleness
  created_at: string;
}

export interface Project extends DecisionInput {
  id: string;
  schema_version: 2;
  created_at: string;
  updated_at: string;
  user_context: string; // optional, minimized; e.g. research interests (SSD 8.1)
  calculation_mode: CalculationMode;
  baseline_weights: Record<string, number>;
  chat: ChatMessage[];
  explanation: StoredExplanation | null;
  pending_criteria: DraftCriterion[]; // AI suggestions awaiting the user's decision
  // Research and evidence (SSD v1.1 section 4)
  sources: SourceDocument[];
  evidence: EvidenceItem[];
  research_results: ResearchResult[];
  research_jobs: ResearchJob[];
  score_drafts: ScoreDraft[];
  is_demo?: boolean;
  server_id?: string; // id in the Docker-local SQLite store, when saved there
}
