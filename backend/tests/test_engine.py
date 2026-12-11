import json
from pathlib import Path

import pytest

from app.schemas.decision import DecisionInput
from app.services.decision.engine import (
    DecisionError,
    calculate,
    compare_top_two,
    leader_of,
    normalize_weights,
    sensitivity,
)

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "demo_project.json").read_text(encoding="utf-8")
)


def demo() -> DecisionInput:
    return DecisionInput.model_validate(FIXTURE["project"])


def with_changes(data: DecisionInput, **kwargs) -> DecisionInput:
    return DecisionInput.model_validate({**data.model_dump(), **kwargs})


def test_weights_normalized():
    result = calculate(demo())
    for cid, expected in FIXTURE["expected"]["weights_normalized"].items():
        assert result.weights_normalized[cid] == pytest.approx(expected)
    assert sum(result.weights_normalized.values()) == pytest.approx(1.0)


def test_scores_match_hand_calculation():
    result = calculate(demo())
    scores = {r.alternative_id: r.score for r in result.ranking}
    for aid, expected in FIXTURE["expected"]["scores"].items():
        assert scores[aid] == pytest.approx(expected)
    assert [r.alternative_id for r in result.ranking] == FIXTURE["expected"]["ranking"]
    assert [r.rank for r in result.ranking] == [1, 2, 3]
    assert not result.has_missing_data


def test_raw_weights_scale_does_not_matter():
    data = demo()
    doubled = {c.id: c.weight * 2 for c in data.criteria}
    a = calculate(data)
    b = calculate(data, overrides=doubled)
    assert [r.score for r in a.ranking] == pytest.approx([r.score for r in b.ranking])


def test_ranking_is_deterministic_with_ties():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    for e in evals:
        e["score"] = 5  # everyone ties
    tied = with_changes(data, evaluations=evals)
    first = calculate(tied)
    second = calculate(tied)
    assert [r.alternative_id for r in first.ranking] == [r.alternative_id for r in second.ranking]
    assert [r.rank for r in first.ranking] == [1, 1, 1]
    assert leader_of(first) is None


def test_zero_total_weight_rejected():
    data = demo()
    with pytest.raises(DecisionError) as exc:
        calculate(data, overrides={c.id: 0 for c in data.criteria})
    assert exc.value.code == "ZERO_TOTAL_WEIGHT"


def test_no_active_criteria_rejected():
    with pytest.raises(DecisionError):
        normalize_weights({})


def test_missing_scores_not_treated_as_zero():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    # Remove program-a's living cost (its weakest score).
    evals = [e for e in evals if not (e["alternative_id"] == "program-a" and e["criterion_id"] == "living_cost")]
    result = calculate(with_changes(data, evaluations=evals))
    a = next(r for r in result.ranking if r.alternative_id == "program-a")
    # Re-normalized over the covered 85% of weight, not counted as 0.
    expected = (0.35 * 9 + 0.30 * 6 + 0.20 * 7) / 0.85
    assert a.score == pytest.approx(expected)
    assert a.coverage == pytest.approx(0.85)
    assert a.missing_criteria == ["living_cost"]
    assert result.has_missing_data and result.is_provisional
    assert result.warnings


def test_null_score_evaluation_is_missing():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    for e in evals:
        if e["alternative_id"] == "program-b":
            e["score"] = None
    result = calculate(with_changes(data, evaluations=evals))
    b = next(r for r in result.ranking if r.alternative_id == "program-b")
    assert b.score is None and b.rank is None
    assert result.ranking[-1].alternative_id == "program-b"


def test_inactive_criteria_excluded():
    data = demo()
    crits = [c.model_dump() for c in data.criteria]
    for c in crits:
        if c["id"] != "research_fit":
            c["is_active"] = False
    result = calculate(with_changes(data, criteria=crits))
    assert list(result.weights_normalized) == ["research_fit"]
    assert result.ranking[0].alternative_id == "program-a"  # highest research fit


def test_cost_criteria_use_desirability_scores_without_inversion():
    data = demo()
    crits = [c.model_dump() for c in data.criteria]
    for c in crits:
        c["is_active"] = c["id"] == "living_cost"
    result = calculate(with_changes(data, criteria=crits))
    # Higher desirability score always wins, even for a cost criterion.
    assert result.ranking[0].alternative_id == "program-c"
    assert result.ranking[0].score == pytest.approx(9)


def test_ai_estimates_flagged():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    evals[0]["is_ai_estimate"] = True
    result = calculate(with_changes(data, evaluations=evals))
    assert any(r.uses_ai_estimates for r in result.ranking)
    assert any("AI" in w for w in result.warnings)


def test_sensitivity_finds_analytic_reversal():
    expected = FIXTURE["expected"]["reversal"]
    result = sensitivity(demo())
    assert result.current_leader_id == expected["previous_leader_id"]
    crit = next(c for c in result.criteria if c.criterion_id == expected["criterion_id"])
    rev = crit.nearest_reversal
    assert rev is not None
    assert rev.direction == "increase"
    assert rev.threshold_weight == pytest.approx(expected["threshold"], abs=1e-4)
    assert rev.previous_leader_id == expected["previous_leader_id"]
    assert rev.new_leader_id == expected["new_leader_id"]
    # Leader intervals for research fit: B -> C (at 0.4583) -> A (at 0.5185).
    leaders = [i.leader_id for i in crit.leader_intervals]
    assert leaders == ["program-b", "program-c", "program-a"]
    assert crit.leader_intervals[1].weight_to == pytest.approx(0.518519, abs=1e-4)
    assert len(crit.series) == 101
    assert result.notes  # always explains the limits of the analysis


def test_sensitivity_needs_two_criteria():
    data = demo()
    crits = [c.model_dump() for c in data.criteria]
    for c in crits:
        c["is_active"] = c["id"] == "research_fit"
    result = sensitivity(with_changes(data, criteria=crits))
    assert result.criteria == []
    assert result.most_sensitive is None


def test_compare_top_two():
    rows = compare_top_two(calculate(demo()))
    # B vs C: advising style is B's largest weighted advantage (0.30 * 2 = 0.6).
    assert rows[0]["criterion_id"] == "advising_style"
    assert rows[0]["weighted_difference"] == pytest.approx(0.6)
    assert rows[-1]["criterion_id"] == "living_cost"
    assert rows[-1]["weighted_difference"] == pytest.approx(-0.45)
