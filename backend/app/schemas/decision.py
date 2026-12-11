"""Request/response models for the deterministic decision engine.

The backend is stateless: every request carries the project data it needs.
Persistence lives in the browser (see docs/ARCHITECTURE.md for the rationale).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

MAX_CRITERIA = 20
MAX_ALTERNATIVES = 20


class Criterion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    # Cost criteria are entered by the user as a 0-10 *desirability* score
    # (10 = most desirable, e.g. cheapest). The engine never inverts them,
    # so there is no hidden normalization (SSD 4.3).
    criterion_type: Literal["benefit", "cost"] = "benefit"
    weight: float = Field(default=0, ge=0, le=1000)
    is_active: bool = True


class Alternative(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)


class Evaluation(BaseModel):
    alternative_id: str = Field(min_length=1, max_length=64)
    criterion_id: str = Field(min_length=1, max_length=64)
    # None means "missing" and is never silently replaced with 0 (SSD 4.4).
    score: float | None = Field(default=None, ge=0, le=10)
    rationale: str = Field(default="", max_length=1000)
    source_url: str | None = Field(default=None, max_length=500)
    is_ai_estimate: bool = False


class DecisionInput(BaseModel):
    title: str = Field(default="", max_length=120)
    problem_statement: str = Field(default="", max_length=2000)
    criteria: list[Criterion] = Field(default_factory=list, max_length=MAX_CRITERIA)
    alternatives: list[Alternative] = Field(default_factory=list, max_length=MAX_ALTERNATIVES)
    evaluations: list[Evaluation] = Field(
        default_factory=list, max_length=MAX_CRITERIA * MAX_ALTERNATIVES
    )

    @model_validator(mode="after")
    def _check_references(self) -> "DecisionInput":
        crit_ids = [c.id for c in self.criteria]
        alt_ids = [a.id for a in self.alternatives]
        if len(set(crit_ids)) != len(crit_ids):
            raise ValueError("duplicate criterion id")
        if len(set(alt_ids)) != len(alt_ids):
            raise ValueError("duplicate alternative id")
        crit_set, alt_set = set(crit_ids), set(alt_ids)
        seen: set[tuple[str, str]] = set()
        for e in self.evaluations:
            if e.alternative_id not in alt_set:
                raise ValueError(f"evaluation references unknown alternative '{e.alternative_id}'")
            if e.criterion_id not in crit_set:
                raise ValueError(f"evaluation references unknown criterion '{e.criterion_id}'")
            key = (e.alternative_id, e.criterion_id)
            if key in seen:
                raise ValueError(f"duplicate evaluation for {key}")
            seen.add(key)
        return self


class CalculateRequest(DecisionInput):
    # Optional raw weight overrides keyed by criterion id (non-negative).
    weights: dict[str, float] | None = None

    @model_validator(mode="after")
    def _check_weights(self) -> "CalculateRequest":
        if self.weights:
            known = {c.id for c in self.criteria}
            for key, value in self.weights.items():
                if key not in known:
                    raise ValueError(f"weight given for unknown criterion '{key}'")
                if value < 0:
                    raise ValueError("weights must be non-negative")
        return self


class CriterionContribution(BaseModel):
    criterion_id: str
    criterion_name: str
    weight_normalized: float
    score: float | None
    contribution: float | None


class RankedAlternative(BaseModel):
    alternative_id: str
    name: str
    score: float | None
    rank: int | None
    coverage: float = Field(description="Share of normalized weight that has a score (0-1)")
    is_complete: bool
    missing_criteria: list[str]
    uses_ai_estimates: bool
    breakdown: list[CriterionContribution]


class CalculationResult(BaseModel):
    ranking: list[RankedAlternative]
    weights_normalized: dict[str, float]
    has_missing_data: bool
    is_provisional: bool
    warnings: list[str]


class SensitivityPoint(BaseModel):
    weight: float
    scores: dict[str, float | None]
    leader_id: str | None


class LeaderInterval(BaseModel):
    weight_from: float
    weight_to: float
    leader_id: str | None


class Reversal(BaseModel):
    criterion_id: str
    criterion_name: str
    current_weight: float
    threshold_weight: float
    direction: Literal["increase", "decrease"]
    previous_leader_id: str | None
    new_leader_id: str | None


class CriterionSensitivity(BaseModel):
    criterion_id: str
    criterion_name: str
    current_weight: float
    series: list[SensitivityPoint]
    leader_intervals: list[LeaderInterval]
    nearest_reversal: Reversal | None


class SensitivityResult(BaseModel):
    current_leader_id: str | None
    criteria: list[CriterionSensitivity]
    most_sensitive: Reversal | None
    notes: list[str]
