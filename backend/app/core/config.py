"""Configuration from environment variables only (NFR-08, SSD v1.1 12.3).

SSD v1.1 names (AI_PROVIDER, GEMINI_API_KEY, GEMINI_MODEL) are preferred;
the v1.0 names (LLM_PROVIDER, LLM_API_KEY, LLM_MODEL) still work.
"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

APP_VERSION = "0.2.0"

DEFAULT_MODELS = {
    # Must support the Google Search tool for research. Model ids change:
    # check the provider's current list and override with GEMINI_MODEL.
    "gemini": "gemini-3.5-flash-lite",
    "openai_compat": "llama-3.3-70b-versatile",  # e.g. Groq free tier (no search grounding)
}
DEFAULT_BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "openai_compat": "https://api.groq.com/openai/v1",
}


def _env(*names: str, default: str = "") -> str:
    for name in names:
        value = os.getenv(name, "").strip()
        if value:
            return value
    return default


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def _bool(value: str) -> bool:
    return value.strip().lower() in ("1", "true", "yes", "on")


def sqlite_path(database_url: str) -> str | None:
    """sqlite:////data/decisio.db -> /data/decisio.db ; anything else -> None."""
    prefix = "sqlite:///"
    if database_url.startswith(prefix):
        return database_url[len(prefix):] or None
    return None


@dataclass(frozen=True)
class Settings:
    llm_provider: str
    llm_api_key: str
    llm_model: str
    llm_base_url: str
    llm_timeout_seconds: float
    cors_origins: list[str]
    rate_limit_per_minute: int
    research_timeout_seconds: float = 60
    research_max_requests_per_hour: int = 10
    research_cache_ttl_hours: float = 24
    enable_score_drafts: bool = True
    database_url: str = ""
    # Web search for research: "auto" uses Tavily when TAVILY_API_KEY is set,
    # otherwise Gemini's built-in Google Search grounding.
    search_provider: str = "auto"
    tavily_api_key: str = ""
    tavily_base_url: str = "https://api.tavily.com"

    @property
    def ai_configured(self) -> bool:
        return self.llm_provider != "mock"

    @property
    def sqlite_path(self) -> str | None:
        return sqlite_path(self.database_url)


def load_dotenv_files() -> None:
    """Local development convenience: read KEY=value lines from the repo-root
    .env (and backend/.env). Real environment variables always win, and the
    values are never logged. Docker Compose and Hugging Face Spaces supply
    the environment themselves, so they do not depend on this.
    """
    if "pytest" in sys.modules:  # keep tests hermetic
        return
    backend_dir = Path(__file__).resolve().parents[2]
    for path in (backend_dir.parent / ".env", backend_dir / ".env"):
        if not path.is_file():
            continue
        for raw in path.read_text(encoding="utf-8-sig").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, _, value = line.partition("=")
            name = name.removeprefix("export ").strip()
            value = value.split(" #", 1)[0].strip().strip('"').strip("'")
            if name and value and name not in os.environ:
                os.environ[name] = value


def load_settings() -> Settings:
    load_dotenv_files()
    key = _env("GEMINI_API_KEY", "LLM_API_KEY")
    provider = _env("AI_PROVIDER", "LLM_PROVIDER").lower() or ("gemini" if key else "mock")
    if provider not in ("gemini", "openai_compat", "mock") or not key:
        # Without a key the app still works with the offline rule-based assistant.
        provider = "mock"
    return Settings(
        llm_provider=provider,
        llm_api_key=key,
        llm_model=_env("GEMINI_MODEL", "LLM_MODEL") or DEFAULT_MODELS.get(provider, "offline"),
        llm_base_url=(_env("LLM_BASE_URL") or DEFAULT_BASE_URLS.get(provider, "")).rstrip("/"),
        llm_timeout_seconds=float(_env("LLM_TIMEOUT_SECONDS", default="25")),
        cors_origins=_split(_env("CORS_ORIGINS", default="http://localhost:5173")),
        rate_limit_per_minute=int(_env("RATE_LIMIT_PER_MINUTE", default="20")),
        research_timeout_seconds=float(_env("RESEARCH_TIMEOUT_SECONDS", default="60")),
        research_max_requests_per_hour=int(_env("RESEARCH_MAX_REQUESTS_PER_HOUR", default="10")),
        research_cache_ttl_hours=float(_env("RESEARCH_CACHE_TTL_HOURS", default="24")),
        enable_score_drafts=_bool(_env("ENABLE_SCORE_DRAFTS", default="true")),
        database_url=_env("DATABASE_URL"),
        search_provider=_env("SEARCH_PROVIDER", default="auto").lower(),
        tavily_api_key=_env("TAVILY_API_KEY"),
        tavily_base_url=_env("TAVILY_BASE_URL", default="https://api.tavily.com").rstrip("/"),
    )


@lru_cache
def get_settings() -> Settings:
    return load_settings()
