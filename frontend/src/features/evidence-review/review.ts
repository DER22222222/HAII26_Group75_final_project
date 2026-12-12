/**
 * Human review gate and research merging (SSD v1.1 4.9, 4.10, 5.7).
 *
 * All functions are pure. AI evidence and score drafts stay PENDING until one
 * of these runs on an explicit user action; nothing here is called by AI code.
 */
import { upsertEvaluation } from "../decision/mutations";
import { newId, now } from "../decision/store";
import type { Project } from "../../types/decision";
import type { EvidenceItem, EvidenceType, ResearchJob, ResearchResponse, SourceDocument } from "../../types/research";

export type EvidenceAction = "ACCEPT" | "EDIT" | "REJECT" | "NEEDS_CLARIFICATION";
export type DraftAction = "ACCEPT" | "EDIT" | "REJECT" | "NEEDS_CLARIFICATION" | "MARK_UNKNOWN";

export function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const u = new URL(value.trim());
    return (u.protocol === "http:" || u.protocol === "https:") && !!u.host;
  } catch {
    return false;
  }
}

/** Record a job that is about to run (or is being retried). */
export function upsertJob(p: Project, job: ResearchJob): Project {
  const others = p.research_jobs.filter((j) => j.id !== job.id);
  return { ...p, research_jobs: [job, ...others].slice(0, 30) };
}

/**
 * Merge a finished research response into the project.
 *
 * - Reviewed items (confirmed, rejected, edited) are never touched.
 * - Older PENDING AI items for the same cells are replaced by the new ones.
 * - Confirmed scores are never changed; a new draft for a cell that already
 *   has a confirmed score is simply shown next to it for the user to judge.
 */
export function mergeResearch(p: Project, res: ResearchResponse, localJobId: string): Project {
  const job: ResearchJob = { ...res.job, id: localJobId };
  if (res.job.status !== "COMPLETED") return upsertJob(p, job);

  const cells = new Set(res.results.map((r) => `${res.alternative_id}:${r.criterion_id}`));
  const inCells = (alt: string, crit: string | null) => crit !== null && cells.has(`${alt}:${crit}`);

  const knownSources = new Set(p.sources.map((s) => s.id));
  const sources = [...p.sources, ...res.sources.filter((s) => !knownSources.has(s.id))];

  const keptEvidence = p.evidence.filter((e) => !(e.review_status === "PENDING" && e.extracted_by !== "user" && inCells(e.alternative_id, e.criterion_id)));
  const knownEvidence = new Set(keptEvidence.map((e) => e.id));
  const newEvidence = res.results
    .flatMap((r) => r.evidence)
    .filter((e) => !knownEvidence.has(e.id))
    .map((e) => ({ ...e, original_claim_text: e.claim_text, job_id: localJobId }));

  const keptDrafts = p.score_drafts.filter((d) => !(d.review_status === "PENDING" && inCells(d.alternative_id, d.criterion_id)));
  const knownDrafts = new Set(keptDrafts.map((d) => d.id));
  const newDrafts = res.results
    .map((r) => r.score_draft)
    .filter((d): d is NonNullable<typeof d> => d !== null && !knownDrafts.has(d.id))
    .map((d) => ({ ...d, job_id: localJobId }));

  const results = [
    ...p.research_results.filter((r) => !inCells(r.alternative_id, r.criterion_id)),
    ...res.results.map((r) => ({
      alternative_id: res.alternative_id,
      criterion_id: r.criterion_id,
      status: r.status,
      summary: r.summary,
      limitations: r.limitations,
      job_id: localJobId,
      retrieved_at: res.job.retrieved_at,
      cached: res.job.cached,
    })),
  ];

  return upsertJob(
    { ...p, sources, evidence: [...keptEvidence, ...newEvidence], score_drafts: [...keptDrafts, ...newDrafts], research_results: results },
    job,
  );
}

export function reviewEvidence(
  p: Project,
  id: string,
  action: EvidenceAction,
  opts: { claimText?: string; note?: string } = {},
): Project {
  const status = { ACCEPT: "CONFIRMED", EDIT: "CONFIRMED", REJECT: "REJECTED", NEEDS_CLARIFICATION: "NEEDS_CLARIFICATION" } as const;
  return {
    ...p,
    evidence: p.evidence.map((e) => {
      if (e.id !== id) return e;
      const edited = action === "EDIT" && opts.claimText !== undefined && opts.claimText.trim() !== "";
      return {
        ...e,
        // The provider's original wording is kept; only the displayed claim changes.
        original_claim_text: e.original_claim_text ?? e.claim_text,
        claim_text: edited ? opts.claimText!.trim() : e.claim_text,
        review_status: status[action],
        review_note: opts.note ?? e.review_note,
        reviewed_at: now(),
      };
    }),
  };
}

export function reviewScoreDraft(p: Project, id: string, action: DraftAction, opts: { value?: number } = {}): Project {
  const draft = p.score_drafts.find((d) => d.id === id);
  if (!draft) return p;
  const t = now();
  const status = {
    ACCEPT: "CONFIRMED",
    EDIT: "CONFIRMED",
    REJECT: "REJECTED",
    NEEDS_CLARIFICATION: "NEEDS_CLARIFICATION",
    MARK_UNKNOWN: "UNKNOWN",
  } as const;
  const editedValue =
    action === "EDIT" && opts.value !== undefined && Number.isFinite(opts.value) ? Math.max(0, Math.min(10, opts.value)) : null;
  if (action === "EDIT" && editedValue === null) return p;

  let next: Project = {
    ...p,
    score_drafts: p.score_drafts.map((d) =>
      d.id === id ? { ...d, review_status: status[action], edited_value: editedValue, reviewed_at: t } : d,
    ),
  };

  if (action === "ACCEPT" || action === "EDIT") {
    next = upsertEvaluation(next, draft.alternative_id, draft.criterion_id, {
      score: action === "ACCEPT" ? draft.value : editedValue,
      score_origin: action === "ACCEPT" ? "AI" : "HUMAN_EDITED_AI",
      review_status: "CONFIRMED",
      review_action: action,
      evidence_ids: draft.evidence_ids,
      rationale: draft.rationale,
      confidence_note: draft.limitations.join("；") || null,
      reviewed_at: t,
    });
  } else if (action === "MARK_UNKNOWN") {
    next = upsertEvaluation(next, draft.alternative_id, draft.criterion_id, {
      score: null,
      score_origin: "HUMAN",
      review_status: "UNKNOWN",
      review_action: "MARK_UNKNOWN",
      reviewed_at: t,
    });
  }
  // REJECT and NEEDS_CLARIFICATION leave the evaluation exactly as it was.
  return next;
}

export interface ManualEvidenceInput {
  alternative_id: string;
  criterion_id: string | null;
  claim_text: string;
  evidence_type: EvidenceType;
  url?: string;
  source_title?: string;
  note?: string;
}

/** FR-24: user-collected information, confirmed by definition, provenance USER_PROVIDED. */
export function addManualEvidence(p: Project, input: ManualEvidenceInput): Project {
  const t = now();
  let sources = p.sources;
  const sourceIds: string[] = [];
  if (input.url && isHttpUrl(input.url)) {
    const url = input.url.trim();
    const source: SourceDocument = {
      id: `src_${newId()}`,
      provider: "user",
      provider_reference: null,
      title: input.source_title?.trim() || null,
      url,
      domain: new URL(url).hostname.replace(/^www\./, ""),
      source_type: "USER_PROVIDED",
      published_at: null,
      retrieved_at: t,
      raw_snippet: null,
      content_summary: null,
    };
    sources = [...sources, source];
    sourceIds.push(source.id);
  }
  const item: EvidenceItem = {
    id: `ev_${newId()}`,
    alternative_id: input.alternative_id,
    criterion_id: input.criterion_id,
    source_ids: sourceIds,
    claim_text: input.claim_text.trim(),
    evidence_type: input.evidence_type,
    status: "FOUND",
    relevance: null,
    source_quality: null,
    confidence_note: input.note?.trim() || null,
    extracted_by: "user",
    review_status: "CONFIRMED",
    reviewed_at: t,
    created_at: t,
  };
  return { ...p, sources, evidence: [...p.evidence, item] };
}

export function deleteEvidence(p: Project, id: string): Project {
  return { ...p, evidence: p.evidence.filter((e) => e.id !== id) };
}

export function pendingReviewCount(p: Project): number {
  return (
    p.evidence.filter((e) => e.review_status === "PENDING" || e.review_status === "NEEDS_CLARIFICATION").length +
    p.score_drafts.filter((d) => d.review_status === "PENDING" || d.review_status === "NEEDS_CLARIFICATION").length
  );
}

/** Confirmed evidence for grounding the AI explanation (FR-09). */
export function confirmedEvidenceRefs(p: Project) {
  const titles = new Map(p.sources.map((s) => [s.id, s.title ?? s.domain ?? s.url]));
  return p.evidence
    .filter((e) => e.review_status === "CONFIRMED")
    .slice(0, 80)
    .map((e) => ({
      id: e.id,
      alternative_id: e.alternative_id,
      criterion_id: e.criterion_id,
      claim_text: e.claim_text.slice(0, 1000),
      evidence_type: e.evidence_type,
      source_titles: e.source_ids.map((s) => String(titles.get(s) ?? s).slice(0, 300)).slice(0, 10),
    }));
}
