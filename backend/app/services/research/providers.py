"""Web search providers for research (SSD v1.1 4.2, 6.4).

`SearchResearchProvider` returns a provider-independent `SearchResult`
(text, sources, which text each source supports). Adapters:

- `TavilySearchProvider`: a search API with a free monthly allowance. One
  query per criterion, built only from the alternative and criterion names.
- `GeminiSearchProvider`: Gemini with the Google Search tool (needs a key
  whose plan includes search grounding).

Structured extraction is a second, separate call through the ordinary
`AIProvider`, so any search adapter works with the same validation.
"""

from __future__ import annotations

import asyncio
import time
from abc import ABC, abstractmethod
from urllib.parse import urlparse

import httpx

from app.core.config import Settings
from app.schemas.research import GroundedSegment, RawSource, ResearchRequest, SearchResult
from app.services.ai.providers import AIProviderError, _raise_for_status
from app.services.research.prompts import query_hint


class SearchResearchProvider(ABC):
    name: str = "base"

    def __init__(self, settings: Settings):
        self.settings = settings

    @property
    def model(self) -> str:
        return self.settings.llm_model

    @abstractmethod
    async def search(self, system: str, prompt: str, req: ResearchRequest | None = None) -> SearchResult: ...


class GeminiSearchProvider(SearchResearchProvider):
    name = "gemini-google-search"

    async def search(self, system: str, prompt: str, req: ResearchRequest | None = None) -> SearchResult:
        url = f"{self.settings.llm_base_url}/models/{self.model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "tools": [{"google_search": {}}],
            "generationConfig": {"temperature": 0.2},
        }
        started = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=self.settings.research_timeout_seconds) as client:
                response = await client.post(url, headers={"x-goog-api-key": self.settings.llm_api_key}, json=body)
        except httpx.TimeoutException as exc:
            raise AIProviderError("timeout", "search provider timed out") from exc
        except httpx.HTTPError as exc:
            raise AIProviderError("unavailable", type(exc).__name__) from exc
        _raise_for_status(response)
        try:
            data = response.json()
            candidate = data["candidates"][0]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("bad_response", "unexpected Gemini response shape") from exc

        return parse_gemini_grounding(candidate, self.name, self.model, int((time.monotonic() - started) * 1000))


def parse_gemini_grounding(candidate: dict, provider: str, model: str, latency_ms: int) -> SearchResult:
    """Map a Gemini candidate's groundingMetadata to the domain model."""
    parts = (candidate.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
    meta = candidate.get("groundingMetadata") or {}

    sources: list[RawSource] = []
    for chunk in meta.get("groundingChunks") or []:
        web = (chunk or {}).get("web") or {}
        uri = web.get("uri")
        if not uri:
            continue
        sources.append(RawSource(title=web.get("title"), url=uri, provider_reference=uri))

    segments: list[GroundedSegment] = []
    for support in meta.get("groundingSupports") or []:
        seg_text = ((support or {}).get("segment") or {}).get("text")
        indices = [i for i in (support.get("groundingChunkIndices") or []) if isinstance(i, int) and 0 <= i < len(sources)]
        if seg_text and indices:
            segments.append(GroundedSegment(text=seg_text, source_indices=indices))

    return SearchResult(
        text=text,
        sources=sources,
        segments=segments,
        queries=[q for q in (meta.get("webSearchQueries") or []) if isinstance(q, str)],
        provider=provider,
        model=model,
        latency_ms=latency_ms,
    )


# ---------- Tavily ----------

TAVILY_MAX_RESULTS = 5
TAVILY_CONTENT_CHARS = 1200


def tavily_queries(req: ResearchRequest) -> list[tuple[str, str]]:
    """(criterion id, query). Only the alternative and criterion names go to
    the search API; the user's personal context is never part of a query."""
    out = []
    for c in req.criteria:
        query = " ".join(part for part in (req.alternative.name, c.name, query_hint(c.name, c.description)) if part)
        out.append((c.id, query[:380]))
    return out


def _tavily_error(response: httpx.Response) -> None:
    code = response.status_code
    if code in (429, 432, 433, 434):  # rate limit, plan / pay-as-you-go / capacity limits
        raise AIProviderError("rate_limit", f"Tavily limit (HTTP {code})")
    _raise_for_status(response)


class TavilySearchProvider(SearchResearchProvider):
    name = "tavily-search"

    @property
    def model(self) -> str:
        return "tavily-basic"

    async def _one(self, client: httpx.AsyncClient, query: str, official_domain: str | None) -> dict:
        body: dict = {
            "query": query,
            "search_depth": "basic",  # 1 credit per request
            "max_results": TAVILY_MAX_RESULTS,
            "include_answer": False,
            "include_raw_content": False,
            "include_published_date": True,
        }
        if official_domain:
            body["include_domains"] = [official_domain]
            body["include_domains_mode"] = "prefer"  # rank official pages first without excluding others
        response = await client.post(
            f"{self.settings.tavily_base_url}/search",
            headers={"Authorization": f"Bearer {self.settings.tavily_api_key}"},
            json=body,
        )
        _tavily_error(response)
        try:
            data = response.json()
            results = data["results"]
            if not isinstance(results, list):
                raise TypeError
        except (ValueError, KeyError, TypeError) as exc:
            raise AIProviderError("bad_response", "unexpected Tavily response shape") from exc
        return data

    async def search(self, system: str, prompt: str, req: ResearchRequest | None = None) -> SearchResult:
        if req is None:
            raise AIProviderError("bad_response", "Tavily search needs the research request")
        queries = tavily_queries(req)
        official = None
        if req.prefer_official_sources and req.alternative.official_url:
            official = (urlparse(str(req.alternative.official_url)).hostname or "").removeprefix("www.") or None
        started = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=self.settings.research_timeout_seconds) as client:
                responses = await asyncio.gather(*(self._one(client, q, official) for _, q in queries))
        except httpx.TimeoutException as exc:
            raise AIProviderError("timeout", "search provider timed out") from exc
        except httpx.HTTPError as exc:
            raise AIProviderError("unavailable", type(exc).__name__) from exc
        # Any failed query fails the whole job: a partial search would turn
        # provider errors into false NOT_FOUND results.
        return parse_tavily(queries, responses, self.name, self.model, int((time.monotonic() - started) * 1000))


def parse_tavily(queries: list[tuple[str, str]], responses: list[dict], provider: str, model: str, latency_ms: int) -> SearchResult:
    sources: list[RawSource] = []
    index_by_url: dict[str, int] = {}
    segments: list[GroundedSegment] = []
    sections: list[str] = []
    for (criterion_id, query), data in zip(queries, responses):
        lines = [f"### {criterion_id}", f"(search query: {query})"]
        for item in data.get("results") or []:
            if not isinstance(item, dict):
                continue
            url = item.get("url")
            content = str(item.get("content") or "").strip()[:TAVILY_CONTENT_CHARS]
            if not isinstance(url, str) or not url.strip():
                continue
            url = url.strip()
            published = item.get("published_date")
            published = published if isinstance(published, str) and published.strip() else None
            if url in index_by_url:
                known = sources[index_by_url[url]]
                if known.published_at is None and published:
                    known.published_at = published
            else:
                index_by_url[url] = len(sources)
                sources.append(
                    RawSource(
                        title=str(item.get("title") or "")[:300] or None,
                        url=url,
                        provider_reference=str(item.get("id")) if item.get("id") else None,
                        published_at=published,
                    )
                )
            i = index_by_url[url]
            if content:
                segments.append(GroundedSegment(text=content, source_indices=[i]))
                lines.append(f"[S{i + 1}] {sources[i].title or url}\n{content}")
        if len(lines) == 2:
            lines.append("NOT FOUND")
        sections.append("\n\n".join(lines))
    return SearchResult(
        text="\n\n".join(sections),
        sources=sources,
        segments=segments,
        queries=[q for _, q in queries],
        provider=provider,
        model=model,
        latency_ms=latency_ms,
    )


def build_search_provider(settings: Settings) -> SearchResearchProvider | None:
    """Tavily when its key is set (or SEARCH_PROVIDER=tavily); else Gemini's
    Google Search grounding; else research is disabled."""
    choice = settings.search_provider
    if choice in ("auto", "tavily") and settings.tavily_api_key:
        return TavilySearchProvider(settings)
    if choice in ("auto", "gemini") and settings.llm_provider == "gemini" and settings.llm_api_key:
        return GeminiSearchProvider(settings)
    return None
