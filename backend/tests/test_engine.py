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


def _drop_a_living_cost(data):
    evals = [e.model_dump() for e in data.evaluations]
    return [e for e in evals if not (e["alternative_id"] == "program-a" and e["criterion_id"] == "living_cost")]


def test_confirmed_only_leaves_incomplete_alternatives_unranked():
    data = demo()
    result = calculate(with_changes(data, evaluations=_drop_a_living_cost(data)))
    a = next(r for r in result.ranking if r.alternative_id == "program-a")
    assert result.mode == "CONFIRMED_ONLY" and result.status == "INCOMPLETE"
    assert a.score is None and a.rank is None
    assert a.missing_criteria == ["living_cost"]
    assert [r.alternative_id for r in result.ranking if r.rank] == ["program-b", "program-c"]
    assert not result.is_provisional
    assert result.warnings


def test_provisional_mode_renormalizes_and_labels():
    data = demo()
    result = calculate(with_changes(data, evaluations=_drop_a_living_cost(data)), mode="PROVISIONAL")
    a = next(r for r in result.ranking if r.alternative_id == "program-a")
    # Re-normalized over the covered 85% of weight, not counted as 0.
    expected = (0.35 * 9 + 0.30 * 6 + 0.20 * 7) / 0.85
    assert a.score == pytest.approx(expected)
    assert a.coverage == pytest.approx(0.85)
    assert a.missing_criteria == ["living_cost"]  # omitted cells are identified
    assert result.status == "PROVISIONAL" and result.is_provisional
    assert any("暫定" in w for w in result.warnings)


def test_null_score_evaluation_is_missing():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    for e in evals:
        if e["alternative_id"] == "program-b":
            e["score"] = None
    result = calculate(with_changes(data, evaluations=evals), mode="PROVISIONAL")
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


@pytest.mark.parametrize("status", ["PENDING", "REJECTED", "UNKNOWN"])
def test_unconfirmed_scores_do_not_enter_ranking(status):
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    # An AI draft of 10 for program-a would otherwise change the leader.
    for e in evals:
        if e["alternative_id"] == "program-a":
            e.update(score=10, score_origin="AI", review_status=status)
    result = calculate(with_changes(data, evaluations=evals), mode="PROVISIONAL")
    a = next(r for r in result.ranking if r.alternative_id == "program-a")
    assert a.score is None and a.rank is None
    assert result.ranking[0].alternative_id == "program-b"
    assert result.pending_drafts_excluded == (4 if status == "PENDING" else 0)


def test_confirmed_ai_scores_are_used_and_flagged():
    data = demo()
    evals = [e.model_dump() for e in data.evaluations]
    evals[0].update(score_origin="HUMAN_EDITED_AI", review_status="CONFIRMED")
    result = calculate(with_changes(data, evaluations=evals))
    a = next(r for r in result.ranking if r.alternative_id == "program-a")
    assert a.uses_ai_scores
    assert a.breakdown[0].score_origin == "HUMAN_EDITED_AI"
    assert a.score == pytest.approx(7.1)


def test_legacy_v1_fields_are_migrated():
    legacy = {**FIXTURE["project"]}
    legacy["criteria"] = [{**c, "criterion_type": "cost" if c["id"] == "living_cost" else "benefit"} for c in legacy["criteria"]]
    legacy["evaluations"] = [{**e, "is_ai_estimate": i == 0} for i, e in enumerate(legacy["evaluations"])]
    data = DecisionInput.model_validate(legacy)
    assert data.criteria[3].criterion_type == "COST"
    assert data.evaluations[0].review_status == "PENDING" and data.evaluations[0].score_origin == "AI"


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
