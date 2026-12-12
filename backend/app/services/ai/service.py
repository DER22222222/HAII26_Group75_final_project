"""AI orchestration: prompt -> provider -> Pydantic validation -> fallback.

AI failures never touch user data: the backend is stateless and the browser
only applies AI output after the user confirms it (NFR-05).
"""

from __future__ import annotations

import logging
from typing import Callable, TypeVar

from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.schemas.ai import (
    AIMeta,
    ChatMessage,
    ChatResult,
    EvidenceRef,
    ExplainResult,
    ParseResult,
    SuggestCriteriaResult,
)
from app.schemas.decision import CalculationMode, CalculationResult, DecisionInput, SensitivityResult
from app.services.ai import offline, prompts
from app.services.ai.providers import AIProvider, AIProviderError, build_provider
from app.services.decision import DecisionError, calculate, sensitivity

log = logging.getLogger("decisio.ai")

T = TypeVar("T", bound=BaseModel)

FALLBACK_NOTICES = {
    "timeout": "AI 服務回應逾時，以下改用規則式備援內容。",
    "rate_limit": "AI 免費額度暫時用完或請求過於頻繁，以下改用規則式備援內容。",
    "auth": "AI 服務金鑰設定有誤，以下改用規則式備援內容。",
    "bad_response": "AI 回傳的格式無法驗證，以下改用規則式備援內容。",
    "unavailable": "AI 服務暫時無法使用，以下改用規則式備援內容。",
}
OFFLINE_NOTICE = "後端未設定 LLM API 金鑰，目前使用離線規則式助理。"


def safe_calculate(
    project: DecisionInput, mode: CalculationMode = "CONFIRMED_ONLY"
) -> tuple[CalculationResult | None, SensitivityResult | None]:
    try:
        calc = calculate(project, mode=mode)
    except DecisionError:
        return None, None
    try:
        sens = sensitivity(project, mode=mode)
    except DecisionError:
        sens = None
    return calc, sens


class AIService:
    def __init__(self, settings: Settings, provider: AIProvider | None = None, use_default_provider: bool = True):
        self.settings = settings
        self.provider = provider if provider is not None or not use_default_provider else build_provider(settings)

    def _meta(self, is_fallback: bool = False, notice: str | None = None) -> AIMeta:
        if self.provider is None:
            return AIMeta(provider="offline", model="rule-based", is_fallback=False, notice=OFFLINE_NOTICE)
        return AIMeta(provider=self.provider.name, model=self.provider.model, is_fallback=is_fallback, notice=notice)

    async def _run(
        self,
        language: str,
        user_prompt: str,
        model_cls: type[T],
        fallback: Callable[[], T],
        post_validate: Callable[[T], T] | None = None,
    ) -> tuple[T, AIMeta]:
        if self.provider is None:
            return fallback(), self._meta()
        system = prompts.system_prompt(language)
        error_kind = "bad_response"
        for attempt in range(2):  # one retry, only for malformed output
            try:
                raw = await self.provider.generate_json(system, user_prompt)
                result = model_cls.model_validate(raw)
                if post_validate is not None:
                    result = post_validate(result)
                return result, self._meta()
            except ValidationError:
                error_kind = "bad_response"
                log.warning("AI output failed validation (attempt %d, %s)", attempt + 1, model_cls.__name__)
            except AIProviderError as exc:
                error_kind = exc.kind
                # Log the error kind only: never the prompt, user content or key (NFR-09).
                log.warning("AI provider error: %s", exc.kind)
                if exc.kind != "bad_response":
                    break
        return fallback(), self._meta(is_fallback=True, notice=FALLBACK_NOTICES[error_kind])

    async def parse(self, description: str, language: str) -> tuple[ParseResult, AIMeta]:
        return await self._run(language, prompts.parse_prompt(description), ParseResult, lambda: offline.parse(description))

    async def suggest_criteria(self, project: DecisionInput, language: str) -> tuple[SuggestCriteriaResult, AIMeta]:
        existing = {c.name.strip().lower() for c in project.criteria}

        def drop_duplicates(result: SuggestCriteriaResult) -> SuggestCriteriaResult:
            result.criteria = [c for c in result.criteria if c.name.strip().lower() not in existing]
            return result

        return await self._run(
            language,
            prompts.suggest_criteria_prompt(project),
            SuggestCriteriaResult,
            lambda: offline.suggest_criteria(project),
            drop_duplicates,
        )

    async def explain(
        self,
        project: DecisionInput,
        language: str,
        mode: CalculationMode = "CONFIRMED_ONLY",
        evidence: list[EvidenceRef] | None = None,
    ) -> tuple[ExplainResult, CalculationResult | None, SensitivityResult | None, AIMeta]:
        calc, sens = safe_calculate(project, mode)
        facts = prompts.calculated_facts(calc, sens, project)
        result, meta = await self._run(
            language,
            prompts.explain_prompt(project, facts, prompts.evidence_facts(evidence or [], project)),
            ExplainResult,
            lambda: offline.explain(project, calc, sens),
        )
        return result, calc, sens, meta

    async def chat(
        self, project: DecisionInput, messages: list[ChatMessage], language: str, mode: CalculationMode = "CONFIRMED_ONLY"
    ) -> tuple[ChatResult, AIMeta]:
        calc, sens = safe_calculate(project, mode)
        facts = prompts.calculated_facts(calc, sens, project)
        valid_ids = {c.id for c in project.criteria if c.is_active}

        def keep_known_criteria(result: ChatResult) -> ChatResult:
            # The LLM may only *propose* weights for criteria that exist.
            result.weight_suggestions = [s for s in result.weight_suggestions if s.criterion_id in valid_ids]
            return result

        return await self._run(
            language,
            prompts.chat_prompt(project, facts, messages),
            ChatResult,
            lambda: offline.chat(project, calc, messages),
            keep_known_criteria,
        )
