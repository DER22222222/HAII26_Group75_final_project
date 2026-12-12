"""Shared helpers for the Decisio benchmarks (see docs/EVALUATION.md).

Live benchmarks read keys from the environment / repo-root .env through the
normal app settings. Keys are never printed or written to result files.
"""

from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from pydantic import ValidationError

from app.core.config import Settings, load_settings
from app.schemas.research import ExtractionOutput, ResearchRequest, SearchResult
from app.services.ai.providers import AIProvider, AIProviderError, build_provider
from app.services.evidence.normalize import build_sources, normalize
from app.services.research import prompts

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = BACKEND_DIR.parent
RESULTS_DIR = BACKEND_DIR / "benchmarks" / "results"
RECORDINGS_DIR = BACKEND_DIR / "benchmarks" / "recordings"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass
class BenchResult:
    id: str
    title: str
    passed: bool
    metrics: dict
    thresholds: dict
    notes: list[str] = field(default_factory=list)
    details: list[dict] = field(default_factory=list)
    mode: str = "offline"
    ran_at: str = field(default_factory=now_iso)

    def save(self) -> Path:
        RESULTS_DIR.mkdir(parents=True, exist_ok=True)
        path = RESULTS_DIR / f"{self.id}.json"
        path.write_text(json.dumps(self.__dict__, ensure_ascii=False, indent=2), encoding="utf-8")
        return path

    def summary(self) -> str:
        status = "PASS" if self.passed else "FAIL"
        lines = [f"[{status}] {self.id} {self.title} ({self.mode})"]
        for k, v in self.metrics.items():
            limit = self.thresholds.get(k)
            lines.append(f"    {k}: {v}" + (f"   (target {limit})" if limit is not None else ""))
        lines += [f"    note: {n}" for n in self.notes]
        return "\n".join(lines)


def live_settings() -> Settings:
    return load_settings()


def require_llm(settings: Settings) -> AIProvider:
    provider = build_provider(settings)
    if provider is None or not settings.ai_configured:
        raise SystemExit("This benchmark needs GEMINI_API_KEY (repo-root .env or environment).")
    return provider


class Pacer:
    """Keeps live calls under free-tier per-minute limits and retries 429s."""

    def __init__(self, min_interval: float = 4.0, retries: int = 3, backoff: float = 20.0):
        self.min_interval, self.retries, self.backoff = min_interval, retries, backoff
        self._last = 0.0
        self.calls = 0
        self.rate_limited = 0

    async def run(self, make_call):
        for attempt in range(self.retries + 1):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last = time.monotonic()
            self.calls += 1
            try:
                return await make_call()
            except AIProviderError as exc:
                if exc.kind not in ("rate_limit", "unavailable", "timeout") or attempt == self.retries:
                    raise
                self.rate_limited += 1
                await asyncio.sleep(self.backoff * (attempt + 1))
        raise RuntimeError("unreachable")


async def extract(llm: AIProvider, pacer: Pacer, req: ResearchRequest, search: SearchResult):
    """Run the production extraction prompt once (with one retry on invalid
    JSON, like ResearchService) and return (raw model output, validated
    output or None, normalized results)."""
    docs, ref_map = build_sources(search, req, now_iso())
    raw = None
    output = None
    for _ in range(2):
        raw = await pacer.run(lambda: llm.generate_json(prompts.extraction_system(req.locale), prompts.extraction_prompt(req, search)))
        try:
            output = ExtractionOutput.model_validate(raw)
            break
        except ValidationError:
            continue
    results = normalize(output, req, docs, ref_map, f"{llm.name}:{llm.model}", now_iso()) if output else None
    return raw, output, docs, results


# ---------- fixture research requests (fictional alternatives) ----------

CRITERIA = {
    "research_fit": {"name": "研究契合度", "description": "與我的研究興趣相符的實驗室與教授", "criterion_type": "BENEFIT",
                     "score_direction_note": "10 = 非常契合我的研究興趣"},
    "living_cost": {"name": "生活成本", "description": "宿舍、房租與日常生活開銷", "criterion_type": "COST",
                    "score_direction_note": "10 = 生活成本最低"},
    "career": {"name": "職涯發展", "description": "畢業生就業情況與產業連結", "criterion_type": "BENEFIT",
               "score_direction_note": "10 = 職涯發展最好"},
    "advising": {"name": "指導風格", "description": "教授的指導方式、與學生互動頻率", "criterion_type": "DESIRABILITY",
                 "score_direction_note": "10 = 最符合我希望的指導方式"},
}
INTEREST = "人機互動、大型語言模型"


def fixture_request(alt_name: str, criterion_ids: list[str], official_url: str | None = None, interest: str | None = INTEREST) -> ResearchRequest:
    return ResearchRequest.model_validate(
        {
            "alternative": {"id": "alt_x", "name": alt_name, "description": "", "official_url": official_url},
            "criteria": [{"id": cid, **CRITERIA[cid]} for cid in criterion_ids],
            "user_research_interest": interest,
        }
    )


def fixture_search(sections: dict[str, list[dict]]) -> SearchResult:
    """Build a SearchResult exactly as the Tavily provider would, from
    hand-written result items {title, url, content[, published_date]}."""
    from app.services.research.providers import parse_tavily

    queries = [(cid, f"{cid} fixture") for cid in sections]
    return parse_tavily(queries, [{"results": items} for items in sections.values()], "tavily-search", "fixture", 0)


def save_recording(name: str, payload: dict) -> Path:
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    path = RECORDINGS_DIR / f"{name}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    return path


def rate(num: int, den: int) -> float | None:
    return round(num / den, 4) if den else None
