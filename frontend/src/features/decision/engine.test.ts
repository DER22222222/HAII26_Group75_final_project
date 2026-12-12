import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { DecisionInput } from "../../types/decision";
import { calculate, DecisionError, leaderOf, sensitivity } from "./engine";
import { DEMO_PROJECT } from "./demo";

const fixture = JSON.parse(readFileSync(resolve(__dirname, "../../../../shared/fixtures/demo_project.json"), "utf-8"));
const project: DecisionInput = {
  ...fixture.project,
  evaluations: fixture.project.evaluations.map((e: object) => ({
    rationale: "",
    source_url: null,
    evidence_ids: [],
    score_origin: "HUMAN",
    review_status: "CONFIRMED",
    confidence_note: null,
    ...e,
  })),
};
const expected = fixture.expected;

describe("decision engine (shared fixture)", () => {
  it("normalizes weights", () => {
    const r = calculate(project);
    for (const [id, w] of Object.entries(expected.weights_normalized)) expect(r.weights_normalized[id]).toBeCloseTo(w as number, 9);
  });

  it("matches hand-calculated scores and ranking", () => {
    const r = calculate(project);
    for (const row of r.ranking) expect(row.score).toBeCloseTo(expected.scores[row.alternative_id], 9);
    expect(r.ranking.map((x) => x.alternative_id)).toEqual(expected.ranking);
    expect(r.ranking.map((x) => x.rank)).toEqual([1, 2, 3]);
  });

  it("rejects all-zero weights", () => {
    const zero = Object.fromEntries(project.criteria.map((c) => [c.id, 0]));
    expect(() => calculate(project, zero)).toThrow(DecisionError);
  });

  const withoutALivingCost = () => ({
    ...project,
    evaluations: project.evaluations.filter((e) => !(e.alternative_id === "program-a" && e.criterion_id === "living_cost")),
  });

  it("leaves incomplete alternatives unranked in confirmed-only mode", () => {
    const r = calculate(withoutALivingCost());
    expect(r.status).toBe("INCOMPLETE");
    const a = r.ranking.find((x) => x.alternative_id === "program-a")!;
    expect(a.score).toBeNull();
    expect(a.rank).toBeNull();
    expect(r.ranking.filter((x) => x.rank).map((x) => x.alternative_id)).toEqual(["program-b", "program-c"]);
  });

  it("does not treat missing scores as zero (provisional mode)", () => {
    const r = calculate(withoutALivingCost(), undefined, "PROVISIONAL");
    expect(r.status).toBe("PROVISIONAL");
    const a = r.ranking.find((x) => x.alternative_id === "program-a")!;
    expect(a.score).toBeCloseTo((0.35 * 9 + 0.3 * 6 + 0.2 * 7) / 0.85, 9);
    expect(a.coverage).toBeCloseTo(0.85, 9);
    expect(a.is_complete).toBe(false);
  });

  it.each(["PENDING", "REJECTED", "UNKNOWN"] as const)("ignores %s AI drafts in the ranking", (status) => {
    const data = {
      ...project,
      evaluations: project.evaluations.map((e) =>
        e.alternative_id === "program-a" ? { ...e, score: 10, score_origin: "AI" as const, review_status: status } : e,
      ),
    };
    const r = calculate(data, undefined, "PROVISIONAL");
    expect(r.ranking[0].alternative_id).toBe("program-b");
    expect(r.ranking.find((x) => x.alternative_id === "program-a")!.score).toBeNull();
    expect(r.pending_drafts_excluded).toBe(status === "PENDING" ? 4 : 0);
  });

  it("breaks ties deterministically", () => {
    const tied = { ...project, evaluations: project.evaluations.map((e) => ({ ...e, score: 5 })) };
    const r = calculate(tied);
    expect(r.ranking.map((x) => x.rank)).toEqual([1, 1, 1]);
    expect(leaderOf(r)).toBeNull();
  });

  it("finds the same reversal threshold as the backend", () => {
    const s = sensitivity(project);
    const crit = s.criteria.find((c) => c.criterion_id === expected.reversal.criterion_id)!;
    expect(crit.nearest_reversal?.threshold_weight).toBeCloseTo(expected.reversal.threshold, 4);
    expect(crit.nearest_reversal?.new_leader_id).toBe(expected.reversal.new_leader_id);
    expect(crit.leader_intervals.map((i) => i.leader_id)).toEqual(["program-b", "program-c", "program-a"]);
  });

  it("recalculates well within the 100 ms budget (NFR-01)", () => {
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) calculate(project, { research_fit: i });
    expect((performance.now() - t0) / 100).toBeLessThan(5);
  });
});

describe("demo data", () => {
  it("matches the shared fixture", () => {
    expect(DEMO_PROJECT).toEqual(project);
  });
});
