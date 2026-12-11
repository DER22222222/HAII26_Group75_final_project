"""Configuration from environment variables only (NFR-08)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

APP_VERSION = "0.1.0"

DEFAULT_MODELS = {
    # Free-tier friendly defaults. Check the provider's current model list
    # and override with LLM_MODEL if a default is retired.
    "gemini": "gemini-2.5-flash",
    "openai_compat": "llama-3.3-70b-versatile",  # e.g. Groq free tier
}
DEFAULT_BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "openai_compat": "https://api.groq.com/openai/v1",
}


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    llm_provider: str
    llm_api_key: str
    llm_model: str
    llm_base_url: str
    llm_timeout_seconds: float
    cors_origins: list[str]
    rate_limit_per_minute: int

    @property
    def ai_configured(self) -> bool:
        return self.llm_provider != "mock"


def load_settings() -> Settings:
    key = os.getenv("LLM_API_KEY", "").strip()
    provider = os.getenv("LLM_PROVIDER", "").strip().lower() or ("gemini" if key else "mock")
    if provider not in ("gemini", "openai_compat", "mock"):
        provider = "mock"
    if not key:
        # Without a key the app still works with the offline rule-based assistant.
        provider = "mock"
    return Settings(
        llm_provider=provider,
        llm_api_key=key,
        llm_model=os.getenv("LLM_MODEL", "").strip() or DEFAULT_MODELS.get(provider, "offline"),
        llm_base_url=(os.getenv("LLM_BASE_URL", "").strip() or DEFAULT_BASE_URLS.get(provider, "")).rstrip("/"),
        llm_timeout_seconds=float(os.getenv("LLM_TIMEOUT_SECONDS", "25")),
        cors_origins=_split(os.getenv("CORS_ORIGINS", "http://localhost:5173")),
        rate_limit_per_minute=int(os.getenv("RATE_LIMIT_PER_MINUTE", "20")),
    )


@lru_cache
def get_settings() -> Settings:
    return load_settings()
