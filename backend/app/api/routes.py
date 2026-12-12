from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.core.config import APP_VERSION
from app.schemas.ai import (
    AIStatus,
    ChatRequest,
    ChatResponse,
    ExplainResponse,
    ParseRequest,
    ParseResponse,
    ProjectRequest,
    SuggestCriteriaResponse,
)
from app.schemas.decision import CalculateRequest, CalculationResult, SensitivityRequest, SensitivityResult
from app.services.ai.service import AIService
from app.services.decision import calculate, sensitivity

router = APIRouter()


def get_ai(request: Request) -> AIService:
    return request.app.state.ai


@router.get("/health", tags=["system"])
def health() -> dict:
    return {"status": "ok", "version": APP_VERSION}


@router.get("/ai/status", response_model=AIStatus, tags=["ai"])
def ai_status(ai: AIService = Depends(get_ai)) -> AIStatus:
    if ai.provider is None:
        return AIStatus(provider="offline", model="rule-based", configured=False)
    return AIStatus(provider=ai.provider.name, model=ai.provider.model, configured=True)


@router.post("/calculate", response_model=CalculationResult, tags=["decision"])
def calculate_ranking(body: CalculateRequest) -> CalculationResult:
    return calculate(body, overrides=body.weights, mode=body.mode)


@router.post("/sensitivity", response_model=SensitivityResult, tags=["decision"])
def run_sensitivity(body: SensitivityRequest) -> SensitivityResult:
    return sensitivity(body, mode=body.mode)


@router.post("/ai/parse", response_model=ParseResponse, tags=["ai"])
async def ai_parse(body: ParseRequest, ai: AIService = Depends(get_ai)) -> ParseResponse:
    draft, meta = await ai.parse(body.description, body.language)
    return ParseResponse(draft=draft, meta=meta)


@router.post("/ai/suggest-criteria", response_model=SuggestCriteriaResponse, tags=["ai"])
async def ai_suggest_criteria(body: ProjectRequest, ai: AIService = Depends(get_ai)) -> SuggestCriteriaResponse:
    suggestions, meta = await ai.suggest_criteria(body.project, body.language)
    return SuggestCriteriaResponse(suggestions=suggestions, meta=meta)


@router.post("/ai/explain", response_model=ExplainResponse, tags=["ai"])
async def ai_explain(body: ProjectRequest, ai: AIService = Depends(get_ai)) -> ExplainResponse:
    explanation, calc, sens, meta = await ai.explain(body.project, body.language, body.mode, body.evidence)
    return ExplainResponse(explanation=explanation, calculation=calc, sensitivity=sens, meta=meta)


@router.post("/ai/chat", response_model=ChatResponse, tags=["ai"])
async def ai_chat(body: ChatRequest, ai: AIService = Depends(get_ai)) -> ChatResponse:
    result, meta = await ai.chat(body.project, body.messages, body.language, body.mode)
    return ChatResponse(result=result, meta=meta)
