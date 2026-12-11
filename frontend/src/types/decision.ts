// Mirrors backend/app/schemas/decision.py and backend/app/schemas/ai.py.

export type CriterionType = "benefit" | "cost";
export type Origin = "user" | "ai";

export interface Criterion {
  id: string;
  name: string;
  description: string;
  criterion_type: CriterionType;
  weight: number; // raw weight; normalized at calculation time
  is_active: boolean;
  origin?: Origin; // who proposed it (always confirmed by the user before it is added)
}

export interface Alternative {
  id: string;
  name: string;
  description: string;
}

export interface Evaluation {
  alternative_id: string;
  criterion_id: string;
  score: number | null; // null = missing, never treated as 0
  rationale: string;
  source_url: string | null;
  is_ai_estimate: boolean;
}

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
}

export interface RankedAlternative {
  alternative_id: string;
  name: string;
  score: number | null;
  rank: number | null;
  coverage: number;
  is_complete: boolean;
  missing_criteria: string[];
  uses_ai_estimates: boolean;
  breakdown: CriterionContribution[];
}

export interface CalculationResult {
  ranking: RankedAlternative[];
  weights_normalized: Record<string, number>;
  has_missing_data: boolean;
  is_provisional: boolean;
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
  created_at: string;
  updated_at: string;
  baseline_weights: Record<string, number>;
  chat: ChatMessage[];
  explanation: StoredExplanation | null;
  pending_criteria: DraftCriterion[]; // AI suggestions awaiting the user's decision
  is_demo?: boolean;
}
