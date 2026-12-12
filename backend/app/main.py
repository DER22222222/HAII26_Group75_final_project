from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.research_routes import router as research_router
from app.api.routes import health, router
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.rate_limit import RateLimitMiddleware, Rule
from app.repositories.projects import ProjectRepository
from app.services.ai.service import AIService
from app.services.decision import DecisionError
from app.services.research.service import ResearchService

API_PREFIX = "/api/v1"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def create_app(
    settings: Settings | None = None,
    ai: AIService | None = None,
    research: ResearchService | None = None,
    projects: ProjectRepository | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(
        title="Decisio API",
        version=APP_VERSION,
        description=(
            "Decision engine, search-grounded research and AI assistant for Decisio. "
            "Scores and rankings come only from the deterministic engine; AI output is a draft until the user reviews it."
        ),
    )
    app.state.settings = settings
    app.state.ai = ai or AIService(settings)
    app.state.research = research or ResearchService(settings)
    if projects is None and settings.sqlite_path:
        projects = ProjectRepository(settings.sqlite_path)
    app.state.projects = projects

    app.add_middleware(
        RateLimitMiddleware,
        rules=[
            Rule(f"{API_PREFIX}/ai/", settings.rate_limit_per_minute, 60, "AI 請求太頻繁，請稍候一分鐘再試。決策計算不受影響。"),
            Rule(
                f"{API_PREFIX}/research",
                settings.research_max_requests_per_hour,
                3600,
                "每小時的研究次數已達上限，請稍後再試，或先手動新增證據。",
            ),
        ],
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type"],
        expose_headers=["Retry-After"],
    )

    @app.exception_handler(DecisionError)
    async def decision_error_handler(_request: Request, exc: DecisionError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"code": exc.code, "message": exc.message})

    app.include_router(router, prefix=API_PREFIX)
    app.include_router(research_router, prefix=API_PREFIX)
    app.add_api_route("/health", health, methods=["GET"], include_in_schema=False)

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {"name": "Decisio API", "version": APP_VERSION, "docs": "/docs", "health": "/health"}

    return app


app = create_app()
