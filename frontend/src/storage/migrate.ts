/** Brings any stored or imported project up to schema v2 (SSD v1.1). Pure and tested. */
import type { Criterion, CriterionType, Evaluation, Project } from "../types/decision";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

function migrateCriterion(c: Loose): Criterion {
  const rawType = String(c.criterion_type ?? "BENEFIT").toUpperCase();
  const type: CriterionType = rawType === "COST" || rawType === "DESIRABILITY" ? rawType : "BENEFIT";
  return {
    id: String(c.id),
    name: String(c.name ?? ""),
    description: String(c.description ?? ""),
    criterion_type: type,
    score_direction_note: String(c.score_direction_note ?? (type === "BENEFIT" ? "" : "10 = 最理想（負擔最低）；0 = 最不理想")),
    weight: Number.isFinite(Number(c.weight)) ? Number(c.weight) : 0,
    is_active: c.is_active !== false,
    origin: c.origin,
  };
}

function migrateEvaluation(e: Loose): Evaluation {
  // v1 is_ai_estimate=true meant "AI value not yet confirmed".
  const legacyPendingAi = e.is_ai_estimate === true && e.review_status === undefined;
  return {
    alternative_id: String(e.alternative_id),
    criterion_id: String(e.criterion_id),
    score: e.score === null || e.score === undefined || e.score === "" ? null : Number(e.score),
    rationale: String(e.rationale ?? ""),
    source_url: e.source_url ?? null,
    evidence_ids: Array.isArray(e.evidence_ids) ? e.evidence_ids : [],
    score_origin: legacyPendingAi ? "AI" : (e.score_origin ?? "HUMAN"),
    review_status: legacyPendingAi ? "PENDING" : (e.review_status ?? "CONFIRMED"),
    confidence_note: e.confidence_note ?? null,
    review_action: e.review_action,
    reviewed_at: e.reviewed_at ?? null,
    created_at: e.created_at,
    updated_at: e.updated_at,
  };
}

export function migrateProject(raw: Loose): Project {
  const now = new Date().toISOString();
  const criteria = (raw.criteria ?? []).map(migrateCriterion);
  return {
    id: String(raw.id),
    schema_version: 2,
    title: String(raw.title ?? ""),
    problem_statement: String(raw.problem_statement ?? ""),
    user_context: String(raw.user_context ?? ""),
    calculation_mode: raw.calculation_mode === "PROVISIONAL" ? "PROVISIONAL" : "CONFIRMED_ONLY",
    criteria,
    alternatives: (raw.alternatives ?? []).map((a: Loose) => ({
      id: String(a.id),
      name: String(a.name ?? ""),
      description: String(a.description ?? ""),
      official_url: a.official_url || null,
    })),
    evaluations: (raw.evaluations ?? []).map(migrateEvaluation),
    created_at: raw.created_at ?? now,
    updated_at: raw.updated_at ?? now,
    baseline_weights: raw.baseline_weights ?? Object.fromEntries(criteria.map((c: Criterion) => [c.id, c.weight])),
    chat: raw.chat ?? [],
    explanation: raw.explanation ?? null,
    pending_criteria: (raw.pending_criteria ?? []).map((d: Loose) => ({
      ...d,
      type: String(d.type ?? "BENEFIT").toUpperCase(),
      score_direction_note: d.score_direction_note ?? "",
    })),
    sources: raw.sources ?? [],
    evidence: raw.evidence ?? [],
    research_results: raw.research_results ?? [],
    research_jobs: raw.research_jobs ?? [],
    score_drafts: raw.score_drafts ?? [],
    is_demo: raw.is_demo,
    server_id: raw.server_id,
  };
}
