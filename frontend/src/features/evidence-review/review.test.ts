// Human review tests (SSD v1.1 13.3) and research merging.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { calculate } from "../decision/engine";
import { DEMO_PROJECT } from "../decision/demo";
import { setScore } from "../decision/mutations";
import { migrateProject } from "../../storage/migrate";
import type { Project } from "../../types/decision";
import type { ResearchResponse } from "../../types/research";
import { addManualEvidence, confirmedEvidenceRefs, isHttpUrl, mergeResearch, pendingReviewCount, reviewEvidence, reviewScoreDraft } from "./review";

vi.stubGlobal("crypto", { randomUUID: () => Math.random().toString(16).slice(2) + "0000000000" });

const T = "2026-12-12T00:00:00+00:00";

function response(value = 10, overrides: Partial<ResearchResponse> = {}): ResearchResponse {
  return {
    job: {
      id: "job_server",
      alternative_id: "program-a",
      requested_criteria: ["advising_style"],
      provider: "gemini-google-search",
      model: "m",
      status: "COMPLETED",
      error_code: null,
      error_message_safe: null,
      retry_after_seconds: null,
      started_at: T,
      completed_at: T,
      cached: false,
      retrieved_at: T,
    },
    alternative_id: "program-a",
    results: [
      {
        criterion_id: "advising_style",
        status: "FOUND",
        summary: "s",
        limitations: [],
        evidence: [
          {
            id: "ev_1",
            alternative_id: "program-a",
            criterion_id: "advising_style",
            source_ids: ["src_1"],
            claim_text: "The lab handbook describes weekly meetings.",
            evidence_type: "FACT",
            status: "FOUND",
            relevance: "HIGH",
            source_quality: "HIGH",
            confidence_note: null,
            extracted_by: "fake",
            review_status: "PENDING",
            created_at: T,
          },
        ],
        score_draft: {
          id: "draft_1",
          alternative_id: "program-a",
          criterion_id: "advising_style",
          value,
          rationale: "r",
          evidence_ids: ["ev_1"],
          limitations: ["only one source"],
          basis: "SUBJECTIVE_FIT",
          score_origin: "AI",
          review_status: "PENDING",
          created_at: T,
        },
      },
    ],
    sources: [
      {
        id: "src_1",
        provider: "gemini-google-search",
        provider_reference: "r",
        title: "lab.example.edu",
        url: "https://lab.example.edu/handbook",
        domain: "lab.example.edu",
        source_type: "OFFICIAL_INSTITUTION",
        published_at: null,
        retrieved_at: T,
        raw_snippet: null,
        content_summary: null,
      },
    ],
    search_queries: [],
    ...overrides,
  };
}

let base: Project;
beforeEach(() => {
  // Program A's advising score is missing, so the draft would matter.
  const p = migrateProject({ ...structuredClone(DEMO_PROJECT), id: "p1" });
  base = { ...p, evaluations: p.evaluations.filter((e) => !(e.alternative_id === "program-a" && e.criterion_id === "advising_style")) };
});

const scoreOf = (p: Project) => p.evaluations.find((e) => e.alternative_id === "program-a" && e.criterion_id === "advising_style");

describe("human review gate", () => {
  it("pending AI scores do not affect the confirmed ranking", () => {
    const merged = mergeResearch(base, response(10), "job_local");
    expect(merged.score_drafts[0].review_status).toBe("PENDING");
    expect(scoreOf(merged)).toBeUndefined();
    const ranking = calculate(merged);
    expect(ranking.ranking.find((r) => r.alternative_id === "program-a")!.score).toBeNull();
    expect(pendingReviewCount(merged)).toBe(2);
  });

  it("accepting a draft records status, timestamp and AI origin", () => {
    const p = reviewScoreDraft(mergeResearch(base, response(10), "j"), "draft_1", "ACCEPT");
    const ev = scoreOf(p)!;
    expect(ev.score).toBe(10);
    expect(ev.score_origin).toBe("AI");
    expect(ev.review_status).toBe("CONFIRMED");
    expect(ev.review_action).toBe("ACCEPT");
    expect(ev.reviewed_at).toBeTruthy();
    expect(ev.evidence_ids).toEqual(["ev_1"]);
    expect(p.score_drafts[0].review_status).toBe("CONFIRMED");
    expect(calculate(p).ranking[0].alternative_id).toBe("program-a"); // now it counts
  });

  it("editing a draft keeps the AI origin and records the human change", () => {
    const p = reviewScoreDraft(mergeResearch(base, response(10), "j"), "draft_1", "EDIT", { value: 4 });
    expect(scoreOf(p)!.score).toBe(4);
    expect(scoreOf(p)!.score_origin).toBe("HUMAN_EDITED_AI");
    expect(p.score_drafts[0].value).toBe(10); // the original draft is preserved
    expect(p.score_drafts[0].edited_value).toBe(4);
  });

  it("rejecting a draft excludes it from calculation", () => {
    const p = reviewScoreDraft(mergeResearch(base, response(10), "j"), "draft_1", "REJECT");
    expect(scoreOf(p)).toBeUndefined();
    expect(p.score_drafts[0].review_status).toBe("REJECTED");
    expect(calculate(p).status).toBe("INCOMPLETE");
  });

  it("marking unknown leaves the score null", () => {
    const p = reviewScoreDraft(mergeResearch(base, response(10), "j"), "draft_1", "MARK_UNKNOWN");
    expect(scoreOf(p)!.score).toBeNull();
    expect(scoreOf(p)!.review_status).toBe("UNKNOWN");
  });

  it("user-entered scores are distinguishable from AI drafts", () => {
    const p = setScore(mergeResearch(base, response(10), "j"), "program-a", "advising_style", 6);
    expect(scoreOf(p)!.score_origin).toBe("HUMAN");
    expect(p.score_drafts[0].review_status).toBe("PENDING"); // the draft is still a separate draft
  });

  it("evidence edits keep the provider's original text", () => {
    const merged = mergeResearch(base, response(), "j");
    const p = reviewEvidence(merged, "ev_1", "EDIT", { claimText: "Edited claim", note: "checked" });
    const ev = p.evidence[0];
    expect(ev.claim_text).toBe("Edited claim");
    expect(ev.original_claim_text).toBe("The lab handbook describes weekly meetings.");
    expect(ev.review_status).toBe("CONFIRMED");
    expect(confirmedEvidenceRefs(p)[0].source_titles).toEqual(["lab.example.edu"]);
    expect(reviewEvidence(merged, "ev_1", "REJECT").evidence[0].review_status).toBe("REJECTED");
  });
});

describe("research merging", () => {
  it("never changes a confirmed score when new research arrives", () => {
    const confirmed = setScore(base, "program-a", "advising_style", 3);
    const p = mergeResearch(confirmed, response(10), "j");
    expect(scoreOf(p)!.score).toBe(3);
    expect(p.score_drafts).toHaveLength(1);
  });

  it("refresh replaces pending items but keeps reviewed ones", () => {
    const reviewed = reviewEvidence(mergeResearch(base, response(), "j1"), "ev_1", "ACCEPT");
    const second = response();
    second.results[0].evidence[0] = { ...second.results[0].evidence[0], id: "ev_2" };
    second.results[0].score_draft = { ...second.results[0].score_draft!, id: "draft_2" };
    const p = mergeResearch(reviewed, second, "j2");
    expect(p.evidence.map((e) => e.id)).toEqual(["ev_1", "ev_2"]);
    expect(p.score_drafts.map((d) => d.id)).toEqual(["draft_2"]); // old pending draft replaced
    expect(p.research_results).toHaveLength(1);
    expect(p.research_jobs.map((j) => j.id)).toEqual(["j2", "j1"]);
  });

  it("failed jobs are recorded without touching evidence", () => {
    const failed = response(10, { results: [] });
    failed.job = { ...failed.job, status: "RATE_LIMITED", error_code: "RATE_LIMIT", retry_after_seconds: 60 };
    const p = mergeResearch(base, failed, "j");
    expect(p.research_jobs[0].status).toBe("RATE_LIMITED");
    expect(p.evidence).toEqual([]);
  });
});

describe("manual evidence", () => {
  it("adds a confirmed user-provided item with a validated source", () => {
    const p = addManualEvidence(base, {
      alternative_id: "program-a",
      criterion_id: "advising_style",
      claim_text: "學長姐說每週開會",
      evidence_type: "USER_OPINION",
      url: "https://example.edu/lab",
    });
    expect(p.evidence[0].review_status).toBe("CONFIRMED");
    expect(p.sources[0].source_type).toBe("USER_PROVIDED");
    expect(p.evidence[0].source_ids).toEqual([p.sources[0].id]);
  });

  it("rejects non-HTTP URLs", () => {
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("ftp://x.edu")).toBe(false);
    expect(isHttpUrl("https://x.edu/a")).toBe(true);
    const p = addManualEvidence(base, { alternative_id: "program-a", criterion_id: null, claim_text: "x", evidence_type: "FACT", url: "javascript:alert(1)" });
    expect(p.sources).toEqual([]);
    expect(p.evidence[0].source_ids).toEqual([]);
  });
});

describe("migration", () => {
  it("upgrades v1 projects", () => {
    const p = migrateProject({
      id: "old",
      title: "t",
      criteria: [{ id: "c", name: "成本", criterion_type: "cost", weight: 10, is_active: true }],
      alternatives: [{ id: "a", name: "A" }],
      evaluations: [{ alternative_id: "a", criterion_id: "c", score: 5, is_ai_estimate: true }],
    });
    expect(p.criteria[0].criterion_type).toBe("COST");
    expect(p.evaluations[0].review_status).toBe("PENDING");
    expect(p.evaluations[0].score_origin).toBe("AI");
    expect(p.alternatives[0].official_url).toBeNull();
    expect(p.evidence).toEqual([]);
    expect(p.calculation_mode).toBe("CONFIRMED_ONLY");
  });
});
