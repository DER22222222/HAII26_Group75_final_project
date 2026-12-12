"""Disposable in-memory research cache (SSD v1.1 4.10, FR-21).

On a free host the cache disappears on restart; that is fine because user
data lives in the browser. Cached responses keep their original retrieval
time, are flagged `cached`, and are stored as immutable JSON so user edits on
the client can never mutate them.
"""

from __future__ import annotations

import hashlib
import json
import time

from app.schemas.research import ResearchRequest, ResearchResponse
from app.services.research.prompts import PROMPT_VERSION


def cache_key(req: ResearchRequest, provider: str, model: str) -> str:
    identity = {
        "alternative": req.alternative.name.strip().lower(),
        "official_url": str(req.alternative.official_url or ""),
        "criteria": sorted(
            (c.name.strip().lower(), c.description.strip().lower(), c.score_direction_note.strip().lower()) for c in req.criteria
        ),
        "context": (req.decision_context or "").strip().lower(),
        "interest": (req.user_research_interest or "").strip().lower(),
        "locale": req.locale,
        "official_first": req.prefer_official_sources,
        "drafts": req.include_score_drafts,
        "provider": provider,
        "model": model,
        "version": PROMPT_VERSION,
    }
    return hashlib.sha256(json.dumps(identity, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


class ResearchCache:
    def __init__(self, ttl_seconds: float, max_entries: int = 500):
        self.ttl = ttl_seconds
        self.max_entries = max_entries
        self._items: dict[str, tuple[float, str]] = {}

    def get(self, key: str) -> ResearchResponse | None:
        if self.ttl <= 0:
            return None
        item = self._items.get(key)
        if item is None:
            return None
        expires_at, payload = item
        if time.monotonic() > expires_at:
            self._items.pop(key, None)
            return None
        return ResearchResponse.model_validate_json(payload)

    def put(self, key: str, response: ResearchResponse) -> None:
        if self.ttl <= 0:
            return
        if len(self._items) >= self.max_entries:
            oldest = min(self._items, key=lambda k: self._items[k][0])
            self._items.pop(oldest, None)
        self._items[key] = (time.monotonic() + self.ttl, response.model_dump_json())
