from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import health, router
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.rate_limit import RateLimitMiddleware
from app.services.ai.service import AIService
from app.services.decision import DecisionError

API_PREFIX = "/api/v1"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def create_app(settings: Settings | None = None, ai: AIService | None = None) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title="Decisio API",
        version=APP_VERSION,
        description="Stateless decision engine and AI assistant for Decisio. Scores and rankings come only from the deterministic engine.",
    )
    app.state.ai = ai or AIService(settings)

    app.add_middleware(RateLimitMiddleware, limit_per_minute=settings.rate_limit_per_minute, path_prefix=f"{API_PREFIX}/ai/")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.exception_handler(DecisionError)
    async def decision_error_handler(_request: Request, exc: DecisionError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"code": exc.code, "message": exc.message})

    app.include_router(router, prefix=API_PREFIX)
    app.add_api_route("/health", health, methods=["GET"], include_in_schema=False)

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {"name": "Decisio API", "docs": "/docs", "health": "/health"}

    return app


app = create_app()
