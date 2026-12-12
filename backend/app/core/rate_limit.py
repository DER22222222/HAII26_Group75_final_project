"""In-memory sliding-window rate limits (SSD v1.1 FR-26, 6.5).

- AI endpoints: N requests per minute per client.
- Research: N requests per hour per client (each job costs search quota).

Per process, which is enough for one free container instance. The
deterministic engine is never limited.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque
from dataclasses import dataclass

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse


@dataclass(frozen=True)
class Rule:
    path_prefix: str
    limit: int
    window_seconds: int
    message: str


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, rules: list[Rule]):
        super().__init__(app)
        # Most specific prefix first, so /research is not also counted as /ai.
        self.rules = sorted(rules, key=lambda r: -len(r.path_prefix))
        self.hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    @staticmethod
    def _client_id(request: Request) -> str:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            # Right-most entry is added by the host's own proxy; the left-most
            # can be spoofed by the client.
            return forwarded.split(",")[-1].strip()
        return request.client.host if request.client else "unknown"

    async def dispatch(self, request: Request, call_next):
        if request.method == "POST":
            rule = next((r for r in self.rules if request.url.path.startswith(r.path_prefix)), None)
            if rule is not None and rule.limit > 0:
                now = time.monotonic()
                window = self.hits[(rule.path_prefix, self._client_id(request))]
                while window and now - window[0] > rule.window_seconds:
                    window.popleft()
                if len(window) >= rule.limit:
                    retry_after = max(1, int(rule.window_seconds - (now - window[0])) + 1)
                    return JSONResponse(
                        status_code=429,
                        content={"code": "RATE_LIMITED", "message": rule.message, "retry_after_seconds": retry_after},
                        headers={"Retry-After": str(retry_after)},
                    )
                window.append(now)
                if len(self.hits) > 10_000:  # bound memory
                    self.hits.clear()
        return await call_next(request)
