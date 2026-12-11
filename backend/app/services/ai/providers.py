"""LLM provider abstraction (SSD 5.4).

Providers only turn (system prompt, user prompt) into a JSON object. Prompt
building, validation, retries and fallback live in AIService so a provider can
be swapped without touching the decision engine or the API.
"""

from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from typing import Literal

import httpx

from app.core.config import Settings

ErrorKind = Literal["timeout", "rate_limit", "auth", "bad_response", "unavailable"]


class AIProviderError(Exception):
    def __init__(self, kind: ErrorKind, detail: str = ""):
        super().__init__(f"{kind}: {detail}")
        self.kind = kind
        self.detail = detail


def extract_json(text: str) -> dict:
    """Parse a JSON object, tolerating ```json fences or stray prose."""
    text = text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.DOTALL)
    if fenced:
        text = fenced.group(1)
    else:
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            text = text[start : end + 1]
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        raise AIProviderError("bad_response", "model did not return valid JSON") from exc
    if not isinstance(value, dict):
        raise AIProviderError("bad_response", "model returned JSON that is not an object")
    return value


def _raise_for_status(response: httpx.Response) -> None:
    if response.status_code == 429:
        raise AIProviderError("rate_limit", "provider rate limit or free-tier quota reached")
    if response.status_code in (401, 403):
        raise AIProviderError("auth", "provider rejected the API key")
    if response.status_code >= 400:
        raise AIProviderError("unavailable", f"provider returned HTTP {response.status_code}")


class AIProvider(ABC):
    name: str = "base"

    def __init__(self, settings: Settings):
        self.settings = settings

    @property
    def model(self) -> str:
        return self.settings.llm_model

    @abstractmethod
    async def generate_json(self, system: str, user: str) -> dict: ...

    async def _post(self, url: str, headers: dict, body: dict) -> dict:
        try:
            async with httpx.AsyncClient(timeout=self.settings.llm_timeout_seconds) as client:
                response = await client.post(url, headers=headers, json=body)
        except httpx.TimeoutException as exc:
            raise AIProviderError("timeout", "provider timed out") from exc
        except httpx.HTTPError as exc:
            raise AIProviderError("unavailable", type(exc).__name__) from exc
        _raise_for_status(response)
        try:
            return response.json()
        except ValueError as exc:
            raise AIProviderError("bad_response", "provider response is not JSON") from exc


class GeminiProvider(AIProvider):
    """Google Gemini API (has a free tier; key from Google AI Studio)."""

    name = "gemini"

    async def generate_json(self, system: str, user: str) -> dict:
        url = f"{self.settings.llm_base_url}/models/{self.model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0.3, "responseMimeType": "application/json"},
        }
        data = await self._post(url, {"x-goog-api-key": self.settings.llm_api_key}, body)
        try:
            text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("bad_response", "unexpected Gemini response shape") from exc
        return extract_json(text)


class OpenAICompatibleProvider(AIProvider):
    """Any OpenAI-compatible chat completions API (Groq, OpenRouter, ...)."""

    name = "openai_compat"

    async def generate_json(self, system: str, user: str) -> dict:
        url = f"{self.settings.llm_base_url}/chat/completions"
        body = {
            "model": self.model,
            "temperature": 0.3,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        data = await self._post(url, {"Authorization": f"Bearer {self.settings.llm_api_key}"}, body)
        try:
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("bad_response", "unexpected chat completion shape") from exc
        return extract_json(text or "")


def build_provider(settings: Settings) -> AIProvider | None:
    """Return the configured provider, or None for the offline assistant."""
    if settings.llm_provider == "gemini":
        return GeminiProvider(settings)
    if settings.llm_provider == "openai_compat":
        return OpenAICompatibleProvider(settings)
    return None
