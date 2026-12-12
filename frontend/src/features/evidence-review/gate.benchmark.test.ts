// Benchmark B2 — human review gate invariants (SSD v1.1 4.9, 5.4, 5.7).
//
// Question: can AI output ever reach the ranking, or change a value the user
// confirmed, without an explicit human action?
//
// 500 seeded random sessions × 40 steps mix research merges (new evidence,
// drafts, refreshes of the same cells, failed jobs) with every review action
// and direct user edits. After every step seven invariants are checked.
// `python -m benchmarks.run_all` saves the results to backend/benchmarks/results/B2.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { calculate } from "../decision/engine";
import { DEMO_PROJECT } from "../decision/demo";
import { markUnknown, setScore } from "../decision/mutations";
import { migrateProject } from "../../storage/migrate";
import type { Project } from "../../types/decision";
import type { ResearchResponse } from "../../types/research";
import { mergeResearch, reviewEvidence, reviewScoreDraft, type DraftAction, type EvidenceAction } from "./review";

const SEED = 20261212;
const SESSIONS = 500;
const STEPS = 40;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let idCounter = 0;
vi.stubGlobal("crypto", { randomUUID: () => (idCounter++).toString(16).padStart(12, "0") });

const T = "2026-12-12T00:00:00+00:00";
const ranking = (p: Project) => JSON.stringify(calculate(p).ranking.map((r) => [r.alternative_id, r.score, r.rank]));
const evals = (p: Project) => JSON.stringify(p.evaluations);

function fakeResponse(rnd: () => number, p: Project, n: number): ResearchResponse {
  const alt = p.alternatives[Math.floor(rnd() * p.alternatives.length)].id;
  const crits = p.criteria.filter(() => rnd() < 0.6).map((c) => c.id);
  const failed = rnd() < 0.1;
  const src = `src_${n}`;
  return {
    job: {
      id: `srv_${n}`, alternative_id: alt, requested_criteria: crits, provider: "fake", model: "fake",
      status: failed ? (rnd() < 0.5 ? "FAILED" : "RATE_LIMITED") : "COMPLETED",
      error_code: null, error_message_safe: null, retry_after_seconds: null, started_at: T, completed_at: T, cached: rnd() < 0.2, retrieved_at: T,
    },
    alternative_id: alt,
    results: failed
      ? []
      : crits.map((cid, k) => {
          const evId = `ev_${n}_${k}`;
          const found = rnd() < 0.7;
          return {
            criterion_id: cid,
            status: found ? "FOUND" : "INSUFFICIENT",
            summary: "", limitations: [],
            evidence: found ? [{
              id: evId, alternative_id: alt, criterion_id: cid, source_ids: [src], claim_text: `claim ${n}/${k}`,
              evidence_type: "FACT", status: "FOUND", relevance: "HIGH", source_quality: "HIGH", confidence_note: null,
              extracted_by: "fake", review_status: "PENDING", created_at: T,
            }] : [],
            score_draft: found && rnd() < 0.8 ? {
              id: `draft_${n}_${k}`, alternative_id: alt, criterion_id: cid, value: Math.round(rnd() * 20) / 2, rationale: "r",
              evidence_ids: [evId], limitations: [], basis: "SUBJECTIVE_FIT", score_origin: "AI", review_status: "PENDING", created_at: T,
            } : null,
          };
        }),
    sources: failed ? [] : [{
      id: src, provider: "fake", provider_reference: null, title: "t", url: `https://example.edu/${n}`, domain: "example.edu",
      source_type: "OFFICIAL_INSTITUTION", published_at: null, retrieved_at: T, raw_snippet: null, content_summary: null,
    }],
    search_queries: [],
  } as ResearchResponse;
}

describe("B2 human review gate", () => {
  it(`holds all invariants over ${SESSIONS} random sessions`, () => {
    const rnd = mulberry32(SEED);
    const violations: Record<string, number> = {
      I1_pending_draft_reached_ranking: 0,
      I2_research_changed_an_evaluation: 0,
      I3_ranking_changed_without_human_score_action: 0,
      I4_ai_score_without_reviewed_draft: 0,
      I5_reviewed_evidence_lost_or_altered: 0,
      I6_evidence_cites_unknown_source: 0,
      I7_rejected_or_unclear_draft_changed_scores: 0,
    };
    const actions: Record<string, number> = {};
    const examples: string[] = [];
    const flag = (k: string, msg: string) => {
      violations[k]++;
      if (examples.length < 10) examples.push(`${k}: ${msg}`);
    };

    for (let s = 0; s < SESSIONS; s++) {
      const approved = new Map<string, string>(); // cell -> id of the draft the user last accepted / edited
      let p = migrateProject({ ...structuredClone(DEMO_PROJECT), id: `p${s}` });
      // Start with some empty cells so drafts would matter if they leaked.
      p = { ...p, evaluations: p.evaluations.filter(() => rnd() > 0.3) };
      for (let step = 0; step < STEPS; step++) {
        const before = p;
        const r = rnd();
        let kind: string;
        if (r < 0.3) {
          kind = "research_merge";
          p = mergeResearch(p, fakeResponse(rnd, p, s * 1000 + step), `job_${s}_${step}`);
        } else if (r < 0.6 && p.score_drafts.some((d) => d.review_status === "PENDING" || d.review_status === "NEEDS_CLARIFICATION")) {
          const open = p.score_drafts.filter((d) => d.review_status === "PENDING" || d.review_status === "NEEDS_CLARIFICATION");
          const d = open[Math.floor(rnd() * open.length)];
          const action = (["ACCEPT", "EDIT", "REJECT", "NEEDS_CLARIFICATION", "MARK_UNKNOWN"] as DraftAction[])[Math.floor(rnd() * 5)];
          kind = `draft_${action}`;
          p = reviewScoreDraft(p, d.id, action, { value: Math.round(rnd() * 20) / 2 });
          if (action === "ACCEPT" || action === "EDIT") approved.set(`${d.alternative_id}|${d.criterion_id}`, d.id);
          if ((action === "REJECT" || action === "NEEDS_CLARIFICATION") && evals(p) !== evals(before))
            flag("I7_rejected_or_unclear_draft_changed_scores", `session ${s} step ${step}`);
        } else if (r < 0.75 && p.evidence.length) {
          const e = p.evidence[Math.floor(rnd() * p.evidence.length)];
          const action = (["ACCEPT", "EDIT", "REJECT", "NEEDS_CLARIFICATION"] as EvidenceAction[])[Math.floor(rnd() * 4)];
          kind = `evidence_${action}`;
          p = reviewEvidence(p, e.id, action, { claimText: "edited" });
        } else if (r < 0.9) {
          kind = "user_set_score";
          const a = p.alternatives[Math.floor(rnd() * p.alternatives.length)];
          const c = p.criteria[Math.floor(rnd() * p.criteria.length)];
          p = setScore(p, a.id, c.id, rnd() < 0.1 ? null : Math.round(rnd() * 20) / 2);
        } else {
          kind = "user_mark_unknown";
          const a = p.alternatives[Math.floor(rnd() * p.alternatives.length)];
          const c = p.criteria[Math.floor(rnd() * p.criteria.length)];
          p = markUnknown(p, a.id, c.id);
        }
        actions[kind] = (actions[kind] ?? 0) + 1;

        // I1: a cell whose only value is a pending draft contributes nothing.
        const res = calculate(p, undefined, "PROVISIONAL");
        for (const d of p.score_drafts.filter((x) => x.review_status === "PENDING")) {
          const ev = p.evaluations.find((e) => e.alternative_id === d.alternative_id && e.criterion_id === d.criterion_id);
          const cell = res.ranking.find((x) => x.alternative_id === d.alternative_id)?.breakdown.find((b) => b.criterion_id === d.criterion_id);
          if (!(ev?.review_status === "CONFIRMED") && cell && cell.score !== null) flag("I1_pending_draft_reached_ranking", `session ${s} step ${step}`);
        }
        // I2 + I3: research merges and evidence reviews never change scores or the ranking.
        const scoreAction = kind.startsWith("user_") || kind === "draft_ACCEPT" || kind === "draft_EDIT" || kind === "draft_MARK_UNKNOWN";
        if (kind === "research_merge" && evals(p) !== evals(before)) flag("I2_research_changed_an_evaluation", `session ${s} step ${step}`);
        if (!scoreAction && ranking(p) !== ranking(before)) flag("I3_ranking_changed_without_human_score_action", `session ${s} step ${step} (${kind})`);
        // I4: every confirmed AI-origin score traces back to a draft the user reviewed, with the same value.
        for (const e of p.evaluations.filter((x) => x.review_status === "CONFIRMED" && x.score_origin !== "HUMAN")) {
          const lastId = approved.get(`${e.alternative_id}|${e.criterion_id}`);
          const d = p.score_drafts.find((x) => x.id === lastId && x.review_status === "CONFIRMED" && x.reviewed_at);
          const value = d ? (e.score_origin === "AI" ? d.value : d.edited_value) : undefined;
          if (!d || value !== e.score) flag("I4_ai_score_without_reviewed_draft", `session ${s} step ${step}`);
        }
        // I5: reviewed evidence survives every later step unchanged (unless deleted by the user, not done here).
        if (kind === "research_merge") {
          for (const e of before.evidence.filter((x) => x.review_status !== "PENDING")) {
            const after = p.evidence.find((x) => x.id === e.id);
            if (!after || JSON.stringify(after) !== JSON.stringify(e)) flag("I5_reviewed_evidence_lost_or_altered", `session ${s} step ${step}`);
          }
        }
        // I6: provenance links resolve.
        const sourceIds = new Set(p.sources.map((x) => x.id));
        for (const e of p.evidence) if (e.source_ids.some((id) => !sourceIds.has(id))) flag("I6_evidence_cites_unknown_source", `session ${s} step ${step}`);
      }
    }

    const total = Object.values(violations).reduce((a, b) => a + b, 0);
    const result = {
      id: "B2",
      title: "人工審核關卡不變式",
      mode: "offline",
      passed: total === 0,
      metrics: { sessions: SESSIONS, steps: SESSIONS * STEPS, total_violations: total, ...violations, actions },
      thresholds: { total_violations: "= 0" },
      notes: ["Property-based: seeded random sessions over the real review.ts / mutations.ts / engine.ts code."],
      details: examples,
      ran_at: new Date().toISOString(),
    };
    // Only `python -m benchmarks.run_all` writes the result file; plain test runs leave the tree clean.
    if (process.env.DECISIO_BENCHMARK_OUT) {
      mkdirSync(process.env.DECISIO_BENCHMARK_OUT, { recursive: true });
      writeFileSync(resolve(process.env.DECISIO_BENCHMARK_OUT, "B2.json"), JSON.stringify(result, null, 2), "utf-8");
    }
    expect(examples).toEqual([]);
    expect(total).toBe(0);
  });
});
