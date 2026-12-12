"""Research workflow (SSD v1.1 4.1): search -> sources -> extraction -> validation.

Stateless: the response carries the job record, sources, evidence and score
drafts; the browser stores them and handles human review.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from pydantic import ValidationError

from app.core.config import Settings
from app.schemas.research import (
    CriterionResearchResult,
    ExtractionOutput,
    ResearchJob,
    ResearchRequest,
    ResearchResponse,
)
from app.services.ai.providers import AIProvider, AIProviderError, build_provider
from app.services.evidence.normalize import build_sources, error_results, new_id, normalize
from app.services.research import prompts
from app.services.research.cache import ResearchCache, cache_key
from app.services.research.providers import SearchResearchProvider, build_search_provider

log = logging.getLogger("decisio.research")

SAFE_MESSAGES = {
    "timeout": "搜尋服務回應逾時，請稍後重試。",
    "rate_limit": "搜尋或 AI 服務的免費額度暫時用完，或請求太頻繁。請稍後重試，或先手動新增證據。",
    "auth": "後端的 AI 金鑰設定有誤，請聯絡管理者。",
    "bad_response": "AI 回傳的資料格式無法驗證，請重試。",
    "unavailable": "搜尋服務暫時無法使用，請稍後重試。",
}
UNAVAILABLE = "後端未設定搜尋服務（需要 TAVILY_API_KEY，或可使用 Google 搜尋的 Gemini 金鑰）。你仍可手動新增證據與評分。"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ResearchService:
    def __init__(
        self,
        settings: Settings,
        search: SearchResearchProvider | None = None,
        extractor: AIProvider | None = None,
        cache: ResearchCache | None = None,
        use_default_providers: bool = True,
    ):
        self.settings = settings
        self.search = search if search is not None or not use_default_providers else build_search_provider(settings)
        self.extractor = extractor if extractor is not None or not use_default_providers else build_provider(settings)
        self.cache = cache or ResearchCache(settings.research_cache_ttl_hours * 3600)
        self.enabled = self.search is not None and self.extractor is not None
        self.score_drafts_enabled = settings.enable_score_drafts

    def _job(self, req: ResearchRequest, job_id: str, started: str, **kw) -> ResearchJob:
        return ResearchJob(
            id=job_id,
            alternative_id=req.alternative.id,
            requested_criteria=[c.id for c in req.criteria],
            provider=self.search.name if self.search else "none",
            model=self.search.model if self.search else "none",
            started_at=started,
            completed_at=now_iso(),
            **kw,
        )

    def _failed(self, req: ResearchRequest, job_id: str, started: str, code: str, message: str) -> ResearchResponse:
        rate_limited = code == "rate_limit"
        return ResearchResponse(
            job=self._job(
                req,
                job_id,
                started,
                status="RATE_LIMITED" if rate_limited else "FAILED",
                error_code=code.upper(),
                error_message_safe=message,
                retry_after_seconds=60 if rate_limited else None,
            ),
            alternative_id=req.alternative.id,
            results=error_results(req, message),
            sources=[],
            search_queries=[],
        )

    async def research(self, req: ResearchRequest) -> ResearchResponse:
        job_id = new_id("job")
        started = now_iso()
        if not self.score_drafts_enabled:
            req = req.model_copy(update={"include_score_drafts": False})
        if not self.enabled:
            return self._failed(req, job_id, started, "research_unavailable", UNAVAILABLE)

        key = cache_key(req, self.search.name, self.search.model)
        if not req.force_refresh:
            hit = self.cache.get(key)
            if hit is not None:
                # Same content, original retrieval time, clearly marked as cached.
                hit.job = hit.job.model_copy(update={"id": job_id, "cached": True, "started_at": started, "completed_at": now_iso()})
                return hit

        try:
            search = await self.search.search(prompts.search_system(req.locale), prompts.search_prompt(req), req)
        except AIProviderError as exc:
            log.warning("research search failed: %s", exc.kind)
            return self._failed(req, job_id, started, exc.kind, SAFE_MESSAGES[exc.kind])

        retrieved_at = now_iso()
        docs, ref_map = build_sources(search, req, retrieved_at)

        if not docs:
            # The search ran but returned nothing citable: NOT_FOUND, not ERROR.
            results = [
                CriterionResearchResult(
                    criterion_id=c.id,
                    status="NOT_FOUND",
                    summary="搜尋沒有找到可引用的公開來源。",
                    limitations=["「找不到」不代表該事實不存在，請自行補充資料。"],
                    evidence=[],
                    score_draft=None,
                )
                for c in req.criteria
            ]
        else:
            output = None
            error_kind = "bad_response"
            for attempt in range(2):
                try:
                    raw = await self.extractor.generate_json(
                        prompts.extraction_system(req.locale), prompts.extraction_prompt(req, search)
                    )
                    output = ExtractionOutput.model_validate(raw)
                    break
                except ValidationError:
                    log.warning("extraction output failed validation (attempt %d)", attempt + 1)
                except AIProviderError as exc:
                    error_kind = exc.kind
                    log.warning("extraction provider error: %s", exc.kind)
                    if exc.kind != "bad_response":
                        break
            if output is None:
                return self._failed(req, job_id, started, error_kind, SAFE_MESSAGES[error_kind])
            results = normalize(output, req, docs, ref_map, f"{self.extractor.name}:{self.extractor.model}", retrieved_at)

        response = ResearchResponse(
            job=self._job(req, job_id, started, status="COMPLETED", retrieved_at=retrieved_at),
            alternative_id=req.alternative.id,
            results=results,
            sources=docs,
            search_queries=search.queries[:10],
        )
        self.cache.put(key, response)
        return response
