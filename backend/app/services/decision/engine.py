"""Deterministic multi-criteria decision engine (Weighted Sum Model).

This module is the single source of truth for scores, rankings and
ranking-reversal thresholds. The LLM never computes these; it only explains
what this module returns (SSD 4.6, 5.1).

A TypeScript port lives in frontend/src/features/decision/engine.ts so the
browser can recalculate instantly without a network call (NFR-01). Both are
tested against shared/fixtures/demo_project.json.
"""

from __future__ import annotations

import math

from app.schemas.decision import (
    CalculationResult,
    CriterionContribution,
    CriterionSensitivity,
    DecisionInput,
    LeaderInterval,
    RankedAlternative,
    Reversal,
    SensitivityPoint,
    SensitivityResult,
)

EPS = 1e-9
TIE_DECIMALS = 9


class DecisionError(ValueError):
    """Raised when the model cannot be calculated (e.g. all weights are zero)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _active_weights(data: DecisionInput, overrides: dict[str, float] | None = None) -> dict[str, float]:
    weights: dict[str, float] = {}
    for c in data.criteria:
        if not c.is_active:
            continue
        w = overrides[c.id] if overrides and c.id in overrides else c.weight
        if w < 0 or not math.isfinite(w):
            raise DecisionError("INVALID_WEIGHT", f"準則「{c.name}」的權重必須是非負數。")
        weights[c.id] = float(w)
    return weights


def normalize_weights(weights: dict[str, float]) -> dict[str, float]:
    if not weights:
        raise DecisionError("NO_ACTIVE_CRITERIA", "至少需要一個啟用中的評估準則。")
    total = sum(weights.values())
    if total <= EPS:
        raise DecisionError("ZERO_TOTAL_WEIGHT", "所有權重皆為 0，請至少為一個準則設定正的權重。")
    return {cid: w / total for cid, w in weights.items()}


def calculate(data: DecisionInput, overrides: dict[str, float] | None = None) -> CalculationResult:
    """Score every alternative with the Weighted Sum Model.

    Missing scores are *not* treated as zero. An alternative with missing
    scores is scored over the criteria it does have, re-normalizing by the
    covered weight, and is flagged as provisional together with its coverage.
    """
    norm = normalize_weights(_active_weights(data, overrides))
    if not data.alternatives:
        raise DecisionError("NO_ALTERNATIVES", "請至少新增一個候選方案。")

    crit_by_id = {c.id: c for c in data.criteria}
    evals = {(e.alternative_id, e.criterion_id): e for e in data.evaluations}

    rows: list[RankedAlternative] = []
    for alt in data.alternatives:
        breakdown: list[CriterionContribution] = []
        covered = 0.0
        total = 0.0
        missing: list[str] = []
        uses_ai = False
        for cid, w in norm.items():
            ev = evals.get((alt.id, cid))
            score = ev.score if ev is not None else None
            contribution = None
            if score is None:
                missing.append(cid)
            else:
                contribution = w * score
                covered += w
                total += contribution
                uses_ai = uses_ai or ev.is_ai_estimate
            breakdown.append(
                CriterionContribution(
                    criterion_id=cid,
                    criterion_name=crit_by_id[cid].name,
                    weight_normalized=w,
                    score=score,
                    contribution=contribution,
                )
            )
        rows.append(
            RankedAlternative(
                alternative_id=alt.id,
                name=alt.name,
                score=(total / covered) if covered > EPS else None,
                rank=None,
                coverage=covered,
                is_complete=not missing,
                missing_criteria=missing,
                uses_ai_estimates=uses_ai,
                breakdown=breakdown,
            )
        )

    scored = [r for r in rows if r.score is not None]
    # Deterministic order: score desc, then name, then id.
    scored.sort(key=lambda r: (-round(r.score, TIE_DECIMALS), r.name, r.alternative_id))
    prev_score: float | None = None
    prev_rank = 0
    for i, r in enumerate(scored):
        if prev_score is not None and abs(r.score - prev_score) < EPS:
            r.rank = prev_rank  # competition ranking for exact ties: 1, 1, 3
        else:
            r.rank = i + 1
            prev_rank = r.rank
        prev_score = r.score
    unscored = [r for r in rows if r.score is None]

    has_missing = any(not r.is_complete for r in rows)
    warnings: list[str] = []
    if has_missing:
        warnings.append("部分方案缺少評分：缺漏的準則不計入，並以其餘權重重新正規化，因此排名為暫定結果。")
    if unscored:
        names = "、".join(r.name for r in unscored)
        warnings.append(f"{names} 沒有任何有效評分，未納入排名。")
    if any(r.uses_ai_estimates for r in rows):
        warnings.append("部分評分為 AI 估計值，尚待使用者確認。")

    return CalculationResult(
        ranking=scored + unscored,
        weights_normalized=norm,
        has_missing_data=has_missing,
        is_provisional=has_missing or bool(unscored),
        warnings=warnings,
    )


def leader_of(result: CalculationResult) -> str | None:
    if result.ranking and result.ranking[0].rank == 1:
        # An exact tie for first has no single leader.
        if len(result.ranking) > 1 and result.ranking[1].rank == 1:
            return None
        return result.ranking[0].alternative_id
    return None


def redistribute(norm: dict[str, float], criterion_id: str, new_weight: float) -> dict[str, float]:
    """Set one criterion's normalized weight; scale the others proportionally (SSD 4.5)."""
    others = {k: v for k, v in norm.items() if k != criterion_id}
    rest = sum(others.values())
    out = {criterion_id: new_weight}
    for k, v in others.items():
        out[k] = (1 - new_weight) * (v / rest) if rest > EPS else (1 - new_weight) / len(others)
    return out


def sensitivity(data: DecisionInput, steps: int = 100, bisect_iterations: int = 40) -> SensitivityResult:
    """One-at-a-time weight sensitivity with exact-ish reversal thresholds.

    Each active criterion's weight is swept from 0 to 1 while the rest are
    redistributed proportionally. Where the leader changes between two grid
    points the threshold is refined by bisection.
    """
    base = calculate(data)
    norm = base.weights_normalized
    current_leader = leader_of(base)
    crit_names = {c.id: c.name for c in data.criteria}
    notes = ["敏感度分析只探討數學模型在權重變動下的行為，並不能證明輸入的評分是正確的。"]

    if len(norm) < 2:
        notes.append("至少需要兩個啟用中的準則才能進行敏感度分析。")
        return SensitivityResult(current_leader_id=current_leader, criteria=[], most_sensitive=None, notes=notes)
    if base.is_provisional:
        notes.append("目前有缺漏評分，敏感度結果同樣為暫定。")

    def run(cid: str, w: float):
        res = calculate(data, overrides=redistribute(norm, cid, w))
        return leader_of(res), res

    results: list[CriterionSensitivity] = []
    for cid, w0 in norm.items():
        grid = [i / steps for i in range(steps + 1)]
        leaders: list[str | None] = []
        series: list[SensitivityPoint] = []
        for w in grid:
            lid, res = run(cid, w)
            leaders.append(lid)
            series.append(
                SensitivityPoint(
                    weight=w,
                    scores={r.alternative_id: r.score for r in res.ranking},
                    leader_id=lid,
                )
            )

        change_points: list[tuple[float, str | None, str | None]] = []
        for i in range(1, len(grid)):
            if leaders[i] == leaders[i - 1]:
                continue
            lo, hi = grid[i - 1], grid[i]
            left = leaders[i - 1]
            for _ in range(bisect_iterations):
                mid = (lo + hi) / 2
                if run(cid, mid)[0] == left:
                    lo = mid
                else:
                    hi = mid
            change_points.append(((lo + hi) / 2, left, leaders[i]))

        intervals: list[LeaderInterval] = []
        start = 0.0
        for t, left, _right in change_points:
            intervals.append(LeaderInterval(weight_from=round(start, 6), weight_to=round(t, 6), leader_id=left))
            start = t
        intervals.append(LeaderInterval(weight_from=round(start, 6), weight_to=1.0, leader_id=leaders[-1]))

        nearest: Reversal | None = None
        for t, left, right in change_points:
            increase = t > w0
            prev_leader, new_leader = (left, right) if increase else (right, left)
            if prev_leader == new_leader:
                continue
            candidate = Reversal(
                criterion_id=cid,
                criterion_name=crit_names[cid],
                current_weight=w0,
                threshold_weight=round(t, 6),
                direction="increase" if increase else "decrease",
                previous_leader_id=prev_leader,
                new_leader_id=new_leader,
            )
            if nearest is None or abs(t - w0) < abs(nearest.threshold_weight - w0):
                nearest = candidate

        results.append(
            CriterionSensitivity(
                criterion_id=cid,
                criterion_name=crit_names[cid],
                current_weight=w0,
                series=series,
                leader_intervals=intervals,
                nearest_reversal=nearest,
            )
        )

    reversals = [r.nearest_reversal for r in results if r.nearest_reversal is not None]
    most = min(reversals, key=lambda r: abs(r.threshold_weight - r.current_weight), default=None)
    if most is None:
        notes.append("在單一準則權重 0%–100% 的範圍內，第一名都不會改變。")
    return SensitivityResult(current_leader_id=current_leader, criteria=results, most_sensitive=most, notes=notes)


def compare_top_two(result: CalculationResult) -> list[dict]:
    """Per-criterion weighted advantage of the leader over the runner-up.

    Positive values favour the leader. Only criteria scored for both are
    compared. Used to ground the AI explanation in calculated numbers.
    """
    scored = [r for r in result.ranking if r.score is not None]
    if len(scored) < 2:
        return []
    first, second = scored[0], scored[1]
    second_by_crit = {b.criterion_id: b for b in second.breakdown}
    rows = []
    for b in first.breakdown:
        other = second_by_crit.get(b.criterion_id)
        if b.score is None or other is None or other.score is None:
            continue
        rows.append(
            {
                "criterion_id": b.criterion_id,
                "criterion_name": b.criterion_name,
                "weight_normalized": b.weight_normalized,
                "leader_score": b.score,
                "runner_up_score": other.score,
                "weighted_difference": b.weight_normalized * (b.score - other.score),
            }
        )
    rows.sort(key=lambda r: -r["weighted_difference"])
    return rows
