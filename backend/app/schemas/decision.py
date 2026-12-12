"""Request/response models for the deterministic decision engine.

The hosted API is stateless: every request carries the project data it
needs. Persistence lives in the browser (or in SQLite in Docker local mode).
See docs/ARCHITECTURE.md.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

MAX_CRITERIA = 20
MAX_ALTERNATIVES = 20

CriterionType = Literal["BENEFIT", "COST", "DESIRABILITY"]
ScoreOrigin = Literal["HUMAN", "AI", "HUMAN_EDITED_AI"]
EvaluationReviewStatus = Literal["PENDING", "CONFIRMED", "REJECTED", "UNKNOWN"]
CalculationMode = Literal["CONFIRMED_ONLY", "PROVISIONAL"]


class Criterion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    # Every rating is a 0-10 desirability score where higher is better
    # (SSD v1.1 5.3). The type only documents what the raw quantity is;
    # the engine never inverts scores, so there is no hidden normalization.
    criterion_type: CriterionType = "BENEFIT"
    score_direction_note: str = Field(default="", max_length=200)
    weight: float = Field(default=0, ge=0, le=1000)
    is_active: bool = True

    @model_validator(mode="before")
    @classmethod
    def _legacy_type(cls, data: Any) -> Any:
        # v1.0 used lowercase "benefit" / "cost".
        if isinstance(data, dict) and isinstance(data.get("criterion_type"), str):
            data = {**data, "criterion_type": data["criterion_type"].upper()}
        return data


class Alternative(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    official_url: str | None = Field(default=None, max_length=500)


class Evaluation(BaseModel):
    alternative_id: str = Field(min_length=1, max_length=64)
    criterion_id: str = Field(min_length=1, max_length=64)
    # None means "missing" and is never silently replaced with 0 (SSD 5.4).
    score: float | None = Field(default=None, ge=0, le=10)
    rationale: str = Field(default="", max_length=1000)
    source_url: str | None = Field(default=None, max_length=500)
    evidence_ids: list[str] = Field(default_factory=list, max_length=50)
    score_origin: ScoreOrigin = "HUMAN"
    # Only CONFIRMED scores enter the ranking (SSD v1.1 FR-19).
    review_status: EvaluationReviewStatus = "CONFIRMED"
    confidence_note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="before")
    @classmethod
    def _legacy_ai_flag(cls, data: Any) -> Any:
        # v1.0 used is_ai_estimate=True for unconfirmed AI values.
        if isinstance(data, dict) and data.get("is_ai_estimate") and "review_status" not in data:
            data = {**data, "score_origin": "AI", "review_status": "PENDING"}
        return data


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
    mode: CalculationMode = "CONFIRMED_ONLY"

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


class SensitivityRequest(DecisionInput):
    mode: CalculationMode = "CONFIRMED_ONLY"


class CriterionContribution(BaseModel):
    criterion_id: str
    criterion_name: str
    weight_normalized: float
    score: float | None
    contribution: float | None
    score_origin: ScoreOrigin | None = None


class RankedAlternative(BaseModel):
    alternative_id: str
    name: str
    score: float | None
    rank: int | None
    coverage: float = Field(description="Share of normalized weight that has a confirmed score (0-1)")
    is_complete: bool
    missing_criteria: list[str]
    uses_ai_scores: bool = Field(description="At least one confirmed score originated from an AI draft")
    breakdown: list[CriterionContribution]


class CalculationResult(BaseModel):
    mode: CalculationMode
    # COMPLETE: every alternative has every active score.
    # INCOMPLETE (CONFIRMED_ONLY): incomplete alternatives are left unranked.
    # PROVISIONAL: incomplete alternatives ranked over the criteria they have.
    status: Literal["COMPLETE", "INCOMPLETE", "PROVISIONAL"]
    ranking: list[RankedAlternative]
    weights_normalized: dict[str, float]
    has_missing_data: bool
    is_provisional: bool
    pending_drafts_excluded: int = Field(description="Evaluations sent with a non-CONFIRMED status, ignored")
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
