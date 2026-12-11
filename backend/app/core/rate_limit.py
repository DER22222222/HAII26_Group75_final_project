"""Tiny in-memory sliding-window rate limiter for AI endpoints.

Protects the free-tier LLM quota from a single client. It is per process,
which is enough for one free container instance.
"""

from __future__ import annotations

import time
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, limit_per_minute: int, path_prefix: str):
        super().__init__(app)
        self.limit = limit_per_minute
        self.prefix = path_prefix
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    @staticmethod
    def _client_id(request: Request) -> str:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            # Right-most entry is added by the host's own proxy; the left-most
            # can be spoofed by the client.
            return forwarded.split(",")[-1].strip()
        return request.client.host if request.client else "unknown"

    async def dispatch(self, request: Request, call_next):
        if self.limit > 0 and request.method == "POST" and request.url.path.startswith(self.prefix):
            now = time.monotonic()
            window = self.hits[self._client_id(request)]
            while window and now - window[0] > 60:
                window.popleft()
            if len(window) >= self.limit:
                return JSONResponse(
                    status_code=429,
                    content={"code": "RATE_LIMITED", "message": "AI 請求太頻繁，請稍候一分鐘再試。決策計算不受影響。"},
                    headers={"Retry-After": "60"},
                )
            window.append(now)
            if len(self.hits) > 10_000:  # bound memory
                self.hits.clear()
        return await call_next(request)
