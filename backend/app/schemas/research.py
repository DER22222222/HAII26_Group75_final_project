"""Research, source and evidence models (SSD v1.1 sections 4, 8.4-8.7, 9.1-9.2).

These are provider-independent domain models: no Gemini response object
leaks past services/research/providers.py.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, HttpUrl, field_validator

from app.schemas.decision import CriterionType

SourceType = Literal[
    "OFFICIAL_INSTITUTION",
    "OFFICIAL_DEPARTMENT",
    "OFFICIAL_LAB_OR_FACULTY",
    "GOVERNMENT",
    "SCHOLARLY",
    "NEWS_OR_MEDIA",
    "OTHER",
    "USER_PROVIDED",
]
EvidenceStatus = Literal["FOUND", "INSUFFICIENT", "NOT_FOUND", "CONFLICT", "ERROR"]
EvidenceType = Literal["FACT", "INTERPRETATION", "ESTIMATE", "USER_OPINION"]
Level = Literal["LOW", "MEDIUM", "HIGH"]
JobStatus = Literal["QUEUED", "RUNNING", "COMPLETED", "FAILED", "RATE_LIMITED"]

MAX_RESEARCH_CRITERIA = 6


def _trunc(limit: int):
    return BeforeValidator(lambda v: v[:limit] if isinstance(v, str) else v)


def _cap(limit: int):
    return BeforeValidator(lambda v: v[:limit] if isinstance(v, list) else v)


Text = Annotated[str, _trunc(600)]


# ---------- request ----------


class ResearchAlternative(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    official_url: HttpUrl | None = None


class ResearchCriterion(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    criterion_type: CriterionType = "BENEFIT"
    score_direction_note: str = Field(default="", max_length=200)

    @field_validator("criterion_type", mode="before")
    @classmethod
    def _upper(cls, v: Any) -> Any:
        return v.upper() if isinstance(v, str) else v


class ResearchRequest(BaseModel):
    alternative: ResearchAlternative
    criteria: list[ResearchCriterion] = Field(min_length=1, max_length=MAX_RESEARCH_CRITERIA)
    # Minimized context. The UI lets users omit it before sending (SSD 6.6).
    decision_context: str | None = Field(default=None, max_length=500)
    user_research_interest: str | None = Field(default=None, max_length=500)
    locale: str = Field(default="zh-TW", max_length=16)
    prefer_official_sources: bool = True
    include_score_drafts: bool = True
    force_refresh: bool = False


# ---------- provider-independent search result ----------


class RawSource(BaseModel):
    """One web source as reported by the search provider's grounding metadata."""

    title: str | None = None
    url: str
    provider_reference: str | None = None
    # Only when the provider itself reports it; never guessed.
    published_at: str | None = None


class GroundedSegment(BaseModel):
    text: str
    source_indices: list[int]


class SearchResult(BaseModel):
    text: str
    sources: list[RawSource]
    segments: list[GroundedSegment]
    queries: list[str]
    provider: str
    model: str
    latency_ms: int


# ---------- LLM extraction output (validated, then normalized) ----------


class ExtractedClaim(BaseModel):
    ref: Annotated[str, _trunc(16)]
    claim_text: Annotated[str, _trunc(600), Field(min_length=1)]
    evidence_type: Literal["FACT", "INTERPRETATION", "ESTIMATE"] = "FACT"
    source_refs: Annotated[list[Annotated[str, _trunc(16)]], _cap(10)] = []
    relevance: Level | None = None
    confidence_note: Text | None = None
    conflicts_with: Annotated[list[Annotated[str, _trunc(16)]], _cap(10)] = []


class ExtractedScoreDraft(BaseModel):
    value: float = Field(ge=0, le=10)
    rationale: Text
    evidence_refs: Annotated[list[Annotated[str, _trunc(16)]], _cap(10)] = []
    limitations: Annotated[list[Text], _cap(5)] = []
    basis: Literal["SUBJECTIVE_FIT", "QUANTITATIVE"] = "SUBJECTIVE_FIT"


class ExtractedCriterionResult(BaseModel):
    criterion_id: Annotated[str, _trunc(64)]
    status: Literal["FOUND", "INSUFFICIENT", "NOT_FOUND", "CONFLICT"]
    summary: Text = ""
    limitations: Annotated[list[Text], _cap(5)] = []
    claims: Annotated[list[ExtractedClaim], _cap(8)] = []
    score_draft: ExtractedScoreDraft | None = None


class ExtractionOutput(BaseModel):
    results: Annotated[list[ExtractedCriterionResult], _cap(MAX_RESEARCH_CRITERIA)]


# ---------- response ----------


class SourceDocument(BaseModel):
    id: str
    provider: str
    provider_reference: str | None
    title: str | None
    url: str
    domain: str | None
    source_type: SourceType
    published_at: str | None = None  # never fabricated; the grounding API does not supply it
    retrieved_at: str
    raw_snippet: str | None = None
    content_summary: str | None = None


class EvidenceItem(BaseModel):
    id: str
    alternative_id: str
    criterion_id: str | None
    source_ids: list[str]
    claim_text: str
    evidence_type: EvidenceType
    status: EvidenceStatus
    relevance: Level | None
    source_quality: Level | None
    confidence_note: str | None
    extracted_by: str
    review_status: Literal["PENDING", "CONFIRMED", "REJECTED", "NEEDS_CLARIFICATION"] = "PENDING"
    created_at: str


class ScoreDraft(BaseModel):
    id: str
    alternative_id: str
    criterion_id: str
    value: float
    rationale: str
    evidence_ids: list[str]
    limitations: list[str]
    basis: Literal["SUBJECTIVE_FIT", "QUANTITATIVE"]
    score_origin: Literal["AI"] = "AI"
    review_status: Literal["PENDING"] = "PENDING"
    created_at: str


class CriterionResearchResult(BaseModel):
    criterion_id: str
    status: EvidenceStatus
    summary: str
    limitations: list[str]
    evidence: list[EvidenceItem]
    score_draft: ScoreDraft | None


class ResearchJob(BaseModel):
    id: str
    alternative_id: str
    requested_criteria: list[str]
    provider: str
    model: str
    status: JobStatus
    error_code: str | None = None
    error_message_safe: str | None = None
    retry_after_seconds: int | None = None
    started_at: str | None
    completed_at: str | None
    cached: bool = False
    retrieved_at: str | None = Field(default=None, description="When the provider was actually queried")


class ResearchResponse(BaseModel):
    job: ResearchJob
    alternative_id: str
    results: list[CriterionResearchResult]
    sources: list[SourceDocument]
    search_queries: list[str]
