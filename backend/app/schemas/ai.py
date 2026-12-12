"""Models for AI requests and the validated structure of LLM output (SSD 5.2).

LLM output models are lenient about length (they truncate rather than fail)
but strict about shape and types, so malformed output is rejected.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, field_validator

from app.schemas.decision import CalculationMode, CalculationResult, DecisionInput, SensitivityResult


def _trunc(limit: int):
    def cut(value: Any) -> Any:
        return value[:limit] if isinstance(value, str) else value

    return BeforeValidator(cut)


def _cap(limit: int):
    def cut(value: Any) -> Any:
        return value[:limit] if isinstance(value, list) else value

    return BeforeValidator(cut)


ShortText = Annotated[str, _trunc(120)]
Text = Annotated[str, _trunc(400)]
LongText = Annotated[str, _trunc(1500)]
Language = Annotated[str, Field(default="zh-TW", max_length=16)]


# ---------- requests ----------


class ParseRequest(BaseModel):
    description: str = Field(min_length=5, max_length=3000)
    language: Language = "zh-TW"


class EvidenceRef(BaseModel):
    """A user-CONFIRMED evidence item, sent so explanations can cite it (FR-09)."""

    id: str = Field(max_length=64)
    alternative_id: str = Field(max_length=64)
    criterion_id: str | None = Field(default=None, max_length=64)
    claim_text: str = Field(max_length=1000)
    evidence_type: Literal["FACT", "INTERPRETATION", "ESTIMATE", "USER_OPINION"] = "FACT"
    source_titles: list[Annotated[str, Field(max_length=300)]] = Field(default_factory=list, max_length=10)


class ProjectRequest(BaseModel):
    project: DecisionInput
    language: Language = "zh-TW"
    mode: CalculationMode = "CONFIRMED_ONLY"
    evidence: list[EvidenceRef] = Field(default_factory=list, max_length=80)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class ChatRequest(ProjectRequest):
    messages: list[ChatMessage] = Field(min_length=1, max_length=20)


# ---------- validated LLM output ----------


class DraftCriterion(BaseModel):
    name: Annotated[str, _trunc(80), Field(min_length=1)]
    description: Text = ""
    type: Literal["BENEFIT", "COST", "DESIRABILITY"] = "BENEFIT"
    score_direction_note: Annotated[str, _trunc(200)] = ""
    suggested_weight: float = Field(default=20, ge=0, le=100)

    @field_validator("type", mode="before")
    @classmethod
    def _upper(cls, v: Any) -> Any:
        return v.upper() if isinstance(v, str) else v


class DraftAlternative(BaseModel):
    name: Annotated[str, _trunc(80), Field(min_length=1)]
    description: Text = ""


class ParseResult(BaseModel):
    title: ShortText
    problem_statement: LongText = ""
    criteria: Annotated[list[DraftCriterion], _cap(8), Field(min_length=1)]
    alternatives: Annotated[list[DraftAlternative], _cap(10)] = []
    clarifying_questions: Annotated[list[Text], _cap(5)] = []


class SuggestCriteriaResult(BaseModel):
    criteria: Annotated[list[DraftCriterion], _cap(5)] = []


class ExplainResult(BaseModel):
    summary: LongText
    leader_reasons: Annotated[list[Text], _cap(5)] = []
    trade_offs: Annotated[list[Text], _cap(5)] = []
    uncertainty_notes: Annotated[list[Text], _cap(5)] = []
    reversal_notes: Annotated[list[Text], _cap(5)] = []
    reflection_questions: Annotated[list[Text], _cap(3)] = []


class WeightSuggestion(BaseModel):
    criterion_id: Annotated[str, _trunc(64)]
    suggested_weight: float = Field(ge=0, le=100)
    reason: Text = ""


class ChatResult(BaseModel):
    reply: LongText
    clarifying_questions: Annotated[list[Text], _cap(3)] = []
    weight_suggestions: Annotated[list[WeightSuggestion], _cap(5)] = []


# ---------- responses ----------


class AIMeta(BaseModel):
    provider: str
    model: str
    is_fallback: bool = Field(description="True when the LLM failed and rule-based output was used")
    notice: str | None = None


class ParseResponse(BaseModel):
    draft: ParseResult
    meta: AIMeta


class SuggestCriteriaResponse(BaseModel):
    suggestions: SuggestCriteriaResult
    meta: AIMeta


class ExplainResponse(BaseModel):
    explanation: ExplainResult
    calculation: CalculationResult | None
    sensitivity: SensitivityResult | None
    meta: AIMeta


class ChatResponse(BaseModel):
    result: ChatResult
    meta: AIMeta


class AIStatus(BaseModel):
    provider: str
    model: str
    configured: bool
