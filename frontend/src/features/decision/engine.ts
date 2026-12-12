/**
 * Weighted Sum Model engine — TypeScript port of
 * backend/app/services/decision/engine.py.
 *
 * Runs in the browser so weight changes re-rank instantly with no network
 * call (SSD FR-07, NFR-01). Both ports are tested against
 * shared/fixtures/demo_project.json.
 */
import type {
  CalculationMode,
  CalculationResult,
  CriterionContribution,
  CriterionSensitivity,
  DecisionInput,
  LeaderInterval,
  RankedAlternative,
  Reversal,
  SensitivityPoint,
  SensitivityResult,
} from "../../types/decision";

const EPS = 1e-9;
const EDGE = 1e-6; // sensitivity: read the leader this far inside 0% / 100%

export class DecisionError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "DecisionError";
  }
}

function activeWeights(data: DecisionInput, overrides?: Record<string, number>): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const c of data.criteria) {
    if (!c.is_active) continue;
    const w = overrides && c.id in overrides ? overrides[c.id] : c.weight;
    if (!(w >= 0) || !Number.isFinite(w)) {
      throw new DecisionError("INVALID_WEIGHT", `準則「${c.name}」的權重必須是非負數。`);
    }
    weights[c.id] = w;
  }
  return weights;
}

export function normalizeWeights(weights: Record<string, number>): Record<string, number> {
  const ids = Object.keys(weights);
  if (ids.length === 0) throw new DecisionError("NO_ACTIVE_CRITERIA", "至少需要一個啟用中的評估準則。");
  const total = ids.reduce((s, k) => s + weights[k], 0);
  if (total <= EPS) throw new DecisionError("ZERO_TOTAL_WEIGHT", "所有權重皆為 0，請至少為一個準則設定正的權重。");
  return Object.fromEntries(ids.map((k) => [k, weights[k] / total]));
}

const round9 = (x: number) => Math.round(x * 1e9) / 1e9;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0; // code-point order, same as Python
}

/**
 * Only CONFIRMED evaluations count; pending AI drafts, rejected and unknown
 * values are missing (SSD v1.1 FR-19, 5.4). CONFIRMED_ONLY leaves incomplete
 * alternatives unranked; PROVISIONAL renormalizes over covered weight.
 */
export function calculate(
  data: DecisionInput,
  overrides?: Record<string, number>,
  mode: CalculationMode = "CONFIRMED_ONLY",
): CalculationResult {
  const norm = normalizeWeights(activeWeights(data, overrides));
  if (data.alternatives.length === 0) throw new DecisionError("NO_ALTERNATIVES", "請至少新增一個候選方案。");

  const critName = new Map(data.criteria.map((c) => [c.id, c.name]));
  const evals = new Map(data.evaluations.map((e) => [`${e.alternative_id}\u0000${e.criterion_id}`, e]));
  const pendingExcluded = data.evaluations.filter((e) => e.review_status === "PENDING" && e.score !== null).length;

  const rows: RankedAlternative[] = data.alternatives.map((alt) => {
    const breakdown: CriterionContribution[] = [];
    let covered = 0;
    let total = 0;
    const missing: string[] = [];
    let usesAi = false;
    for (const [cid, w] of Object.entries(norm)) {
      const ev = evals.get(`${alt.id}\u0000${cid}`);
      const usable = !!ev && (ev.review_status ?? "CONFIRMED") === "CONFIRMED" && ev.score !== null;
      const score = usable ? ev!.score : null;
      let contribution: number | null = null;
      if (score === null) {
        missing.push(cid);
      } else {
        contribution = w * score;
        covered += w;
        total += contribution;
        usesAi = usesAi || ev!.score_origin === "AI" || ev!.score_origin === "HUMAN_EDITED_AI";
      }
      breakdown.push({
        criterion_id: cid,
        criterion_name: critName.get(cid) ?? cid,
        weight_normalized: w,
        score,
        contribution,
        score_origin: usable ? (ev!.score_origin ?? "HUMAN") : null,
      });
    }
    const complete = missing.length === 0;
    const rankable = covered > EPS && (complete || mode === "PROVISIONAL");
    return {
      alternative_id: alt.id,
      name: alt.name,
      score: rankable ? total / covered : null,
      rank: null,
      coverage: covered,
      is_complete: complete,
      missing_criteria: missing,
      uses_ai_scores: usesAi,
      breakdown,
    };
  });

  const scored = rows.filter((r) => r.score !== null);
  scored.sort(
    (a, b) =>
      round9(b.score!) - round9(a.score!) || compareText(a.name, b.name) || compareText(a.alternative_id, b.alternative_id),
  );
  let prevScore: number | null = null;
  let prevRank = 0;
  scored.forEach((r, i) => {
    if (prevScore !== null && Math.abs(r.score! - prevScore) < EPS) {
      r.rank = prevRank;
    } else {
      r.rank = i + 1;
      prevRank = r.rank;
    }
    prevScore = r.score;
  });
  const unscored = rows.filter((r) => r.score === null);

  const hasMissing = rows.some((r) => !r.is_complete);
  const warnings: string[] = [];
  if (hasMissing && mode === "CONFIRMED_ONLY") {
    const names = rows.filter((r) => !r.is_complete).map((r) => r.name).join("、");
    warnings.push(`${names} 尚有未確認的評分，未納入確認排名。可補齊評分、停用該準則，或改用暫定計算。`);
  } else if (hasMissing) {
    warnings.push("暫定計算：缺漏的準則不計入，並以其餘權重重新正規化；請勿直接與完整評分的方案比較。");
    if (unscored.length) warnings.push(`${unscored.map((r) => r.name).join("、")} 沒有任何已確認的評分，未納入排名。`);
  }
  if (pendingExcluded) warnings.push(`有 ${pendingExcluded} 個待審核的 AI 評分草稿未納入計算。`);

  const status = !hasMissing ? "COMPLETE" : mode === "CONFIRMED_ONLY" ? "INCOMPLETE" : "PROVISIONAL";
  return {
    mode,
    status,
    ranking: [...scored, ...unscored],
    weights_normalized: norm,
    has_missing_data: hasMissing,
    is_provisional: status === "PROVISIONAL",
    pending_drafts_excluded: pendingExcluded,
    warnings,
  };
}

export function leaderOf(result: CalculationResult): string | null {
  const [first, second] = result.ranking;
  if (!first || first.rank !== 1) return null;
  if (second && second.rank === 1) return null; // tie for first
  return first.alternative_id;
}

export function redistribute(norm: Record<string, number>, criterionId: string, newWeight: number): Record<string, number> {
  const others = Object.entries(norm).filter(([k]) => k !== criterionId);
  const rest = others.reduce((s, [, v]) => s + v, 0);
  const out: Record<string, number> = { [criterionId]: newWeight };
  for (const [k, v] of others) out[k] = rest > EPS ? (1 - newWeight) * (v / rest) : (1 - newWeight) / others.length;
  return out;
}

type Change = [number, string | null, string | null];

/** A crossing exactly on a grid point appears as A -> tie -> B at one weight.
 *  Report it as one change A -> B, or drop it when A leads on both sides
 *  (found by benchmark B1). Mirrors _merge_point_ties in the Python engine. */
function mergePointTies(points: Change[]): Change[] {
  const merged: Change[] = [];
  for (let i = 0; i < points.length; i++) {
    const [t, left, right] = points[i];
    const next = points[i + 1];
    if (right === null && next && next[1] === null && Math.abs(next[0] - t) < 1e-6 && left !== null && next[2] !== null) {
      if (left !== next[2]) merged.push([(t + next[0]) / 2, left, next[2]]);
      i++;
      continue;
    }
    merged.push([t, left, right]);
  }
  return merged;
}

export function sensitivity(
  data: DecisionInput,
  steps = 100,
  bisectIterations = 40,
  mode: CalculationMode = "CONFIRMED_ONLY",
): SensitivityResult {
  const base = calculate(data, undefined, mode);
  const norm = base.weights_normalized;
  const currentLeader = leaderOf(base);
  const critName = new Map(data.criteria.map((c) => [c.id, c.name]));
  const notes = ["敏感度分析只探討數學模型在權重變動下的行為，並不能證明輸入的評分是正確的。"];

  if (Object.keys(norm).length < 2) {
    notes.push("至少需要兩個啟用中的準則才能進行敏感度分析。");
    return { current_leader_id: currentLeader, criteria: [], most_sensitive: null, notes };
  }
  if (base.status === "PROVISIONAL") notes.push("目前為暫定計算，敏感度結果同樣為暫定。");
  else if (base.status === "INCOMPLETE") notes.push("評分不完整的方案未納入確認排名，因此也不在敏感度分析中。");

  const run = (cid: string, w: number) => calculate(data, redistribute(norm, cid, w), mode);

  const criteria: CriterionSensitivity[] = Object.entries(norm).map(([cid, w0]) => {
    const grid = Array.from({ length: steps + 1 }, (_, i) => i / steps);
    const leaders: (string | null)[] = [];
    const series: SensitivityPoint[] = grid.map((w) => {
      const res = run(cid, w);
      // At exactly 0% / 100% alternatives that only differ in the vanished
      // criteria tie for a single point; that is not an actionable reversal
      // (found by benchmark B1), so read the leader just inside the range.
      const lid = w <= 0 || w >= 1 ? leaderOf(run(cid, Math.min(Math.max(w, EDGE), 1 - EDGE))) : leaderOf(res);
      leaders.push(lid);
      return { weight: w, scores: Object.fromEntries(res.ranking.map((r) => [r.alternative_id, r.score])), leader_id: lid };
    });

    const rawChanges: Change[] = [];
    for (let i = 1; i < grid.length; i++) {
      if (leaders[i] === leaders[i - 1]) continue;
      let lo = grid[i - 1];
      let hi = grid[i];
      const left = leaders[i - 1];
      for (let k = 0; k < bisectIterations; k++) {
        const mid = (lo + hi) / 2;
        if (leaderOf(run(cid, mid)) === left) lo = mid;
        else hi = mid;
      }
      rawChanges.push([(lo + hi) / 2, left, leaders[i]]);
    }
    const changes = mergePointTies(rawChanges);

    const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
    const intervals: LeaderInterval[] = [];
    let start = 0;
    for (const [t, left] of changes) {
      intervals.push({ weight_from: r6(start), weight_to: r6(t), leader_id: left });
      start = t;
    }
    intervals.push({ weight_from: r6(start), weight_to: 1, leader_id: leaders[leaders.length - 1] });

    let nearest: Reversal | null = null;
    for (const [t, left, right] of changes) {
      const increase = t > w0;
      const [prev, next] = increase ? [left, right] : [right, left];
      if (prev === next) continue;
      if (nearest === null || Math.abs(t - w0) < Math.abs(nearest.threshold_weight - w0)) {
        nearest = {
          criterion_id: cid,
          criterion_name: critName.get(cid) ?? cid,
          current_weight: w0,
          threshold_weight: r6(t),
          direction: increase ? "increase" : "decrease",
          previous_leader_id: prev,
          new_leader_id: next,
        };
      }
    }
    return {
      criterion_id: cid,
      criterion_name: critName.get(cid) ?? cid,
      current_weight: w0,
      series,
      leader_intervals: intervals,
      nearest_reversal: nearest,
    };
  });

  const reversals = criteria.map((c) => c.nearest_reversal).filter((r): r is Reversal => r !== null);
  const most = reversals.reduce<Reversal | null>(
    (best, r) =>
      best === null || Math.abs(r.threshold_weight - r.current_weight) < Math.abs(best.threshold_weight - best.current_weight)
        ? r
        : best,
    null,
  );
  if (most === null) notes.push("在單一準則權重 0%–100% 的範圍內，第一名都不會改變。");
  return { current_leader_id: currentLeader, criteria, most_sensitive: most, notes };
}

/** Safe wrapper for UI: returns an error message instead of throwing. */
export function tryCalculate(
  data: DecisionInput,
  mode: CalculationMode = "CONFIRMED_ONLY",
): { result: CalculationResult | null; error: DecisionError | null } {
  try {
    return { result: calculate(data, undefined, mode), error: null };
  } catch (e) {
    if (e instanceof DecisionError) return { result: null, error: e };
    throw e;
  }
}
