/** Pure project updates. Every AI-originated change passes through one of these only after the user confirms it. */
import type { Criterion, DecisionInput, DraftCriterion, Evaluation, Project } from "../../types/decision";
import { newId, now } from "./store";

const key = (e: { alternative_id: string; criterion_id: string }) => `${e.alternative_id}:${e.criterion_id}`;

export function getEvaluation(p: DecisionInput, altId: string, critId: string): Evaluation | undefined {
  return p.evaluations.find((e) => e.alternative_id === altId && e.criterion_id === critId);
}

export function upsertEvaluation(p: Project, altId: string, critId: string, patch: Partial<Evaluation>): Project {
  const existing = getEvaluation(p, altId, critId);
  const base: Evaluation = existing ?? {
    alternative_id: altId,
    criterion_id: critId,
    score: null,
    rationale: "",
    source_url: null,
    evidence_ids: [],
    score_origin: "HUMAN",
    review_status: "CONFIRMED",
    confidence_note: null,
    created_at: now(),
  };
  const updated = { ...base, ...patch, updated_at: now() };
  const others = p.evaluations.filter((e) => key(e) !== key(updated));
  return { ...p, evaluations: [...others, updated] };
}

export function setScore(p: Project, altId: string, critId: string, score: number | null): Project {
  // A directly entered score is HUMAN and confirmed (SSD v1.1 4.9).
  return upsertEvaluation(p, altId, critId, {
    score,
    score_origin: "HUMAN",
    review_status: "CONFIRMED",
    review_action: undefined,
    reviewed_at: now(),
  });
}

/** Explicitly leave a value unknown: stays null and out of the ranking. */
export function markUnknown(p: Project, altId: string, critId: string): Project {
  return upsertEvaluation(p, altId, critId, { score: null, review_status: "UNKNOWN", review_action: "MARK_UNKNOWN", reviewed_at: now() });
}

export function addCriterion(p: Project, draft: DraftCriterion, origin: "user" | "ai" = "user"): Project {
  const c: Criterion = {
    id: newId(),
    name: draft.name,
    description: draft.description,
    criterion_type: draft.type,
    score_direction_note: draft.score_direction_note ?? "",
    weight: draft.suggested_weight,
    is_active: true,
    origin,
  };
  return { ...p, criteria: [...p.criteria, c], baseline_weights: { ...p.baseline_weights, [c.id]: c.weight } };
}

export function updateCriterion(p: Project, id: string, patch: Partial<Criterion>): Project {
  return { ...p, criteria: p.criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

export function removeCriterion(p: Project, id: string): Project {
  const baseline = { ...p.baseline_weights };
  delete baseline[id];
  return {
    ...p,
    criteria: p.criteria.filter((c) => c.id !== id),
    evaluations: p.evaluations.filter((e) => e.criterion_id !== id),
    evidence: p.evidence.filter((e) => e.criterion_id !== id),
    research_results: p.research_results.filter((r) => r.criterion_id !== id),
    score_drafts: p.score_drafts.filter((d) => d.criterion_id !== id),
    baseline_weights: baseline,
  };
}

export function addAlternative(p: Project, name: string, description = ""): Project {
  return { ...p, alternatives: [...p.alternatives, { id: newId(), name, description, official_url: null }] };
}

export function updateAlternative(
  p: Project,
  id: string,
  patch: { name?: string; description?: string; official_url?: string | null },
): Project {
  return { ...p, alternatives: p.alternatives.map((a) => (a.id === id ? { ...a, ...patch } : a)) };
}

export function removeAlternative(p: Project, id: string): Project {
  return {
    ...p,
    alternatives: p.alternatives.filter((a) => a.id !== id),
    evaluations: p.evaluations.filter((e) => e.alternative_id !== id),
    evidence: p.evidence.filter((e) => e.alternative_id !== id),
    research_results: p.research_results.filter((r) => r.alternative_id !== id),
    score_drafts: p.score_drafts.filter((d) => d.alternative_id !== id),
  };
}

export function setWeight(p: Project, id: string, weight: number): Project {
  const w = Math.max(0, Math.min(100, Number.isFinite(weight) ? weight : 0));
  return updateCriterion(p, id, { weight: w });
}

export function resetToBaseline(p: Project): Project {
  return { ...p, criteria: p.criteria.map((c) => ({ ...c, weight: p.baseline_weights[c.id] ?? c.weight })) };
}

export function saveAsBaseline(p: Project): Project {
  return { ...p, baseline_weights: Object.fromEntries(p.criteria.map((c) => [c.id, c.weight])) };
}

export function baselineInput(p: Project): DecisionInput {
  return resetToBaseline(p);
}

/** Fingerprint of everything that affects the ranking, to detect stale AI explanations. */
export function modelKey(p: DecisionInput & Partial<Pick<Project, "calculation_mode" | "evidence">>): string {
  const crit = p.criteria.map((c) => [c.id, c.is_active ? c.weight : -1]);
  const scores = [...p.evaluations]
    .sort((a, b) => key(a).localeCompare(key(b)))
    .map((e) => [key(e), e.review_status === "CONFIRMED" ? e.score : null]);
  const confirmedEvidence = (p.evidence ?? []).filter((e) => e.review_status === "CONFIRMED").length;
  return JSON.stringify([crit, scores, p.alternatives.map((a) => a.id), p.calculation_mode ?? null, confirmedEvidence]);
}

/** Only the fields the API needs: strips chat history and UI state (SSD 5.3, NFR-04). */
export function toDecisionInput(p: DecisionInput): DecisionInput {
  return {
    title: p.title,
    problem_statement: p.problem_statement,
    criteria: p.criteria.map(({ id, name, description, criterion_type, score_direction_note, weight, is_active }) => ({
      id,
      name,
      description,
      criterion_type,
      score_direction_note,
      weight,
      is_active,
    })),
    alternatives: p.alternatives.map(({ id, name, description, official_url }) => ({ id, name, description, official_url })),
    evaluations: p.evaluations.map(
      ({ alternative_id, criterion_id, score, rationale, source_url, evidence_ids, score_origin, review_status, confidence_note }) => ({
        alternative_id,
        criterion_id,
        score,
        rationale,
        source_url,
        evidence_ids,
        score_origin,
        review_status,
        confidence_note,
      }),
    ),
  };
}
