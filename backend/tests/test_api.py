import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.ai.providers import AIProvider, AIProviderError, extract_json
from app.services.ai.service import AIService

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "demo_project.json").read_text(encoding="utf-8")
)
PROJECT = FIXTURE["project"]


def settings(**overrides) -> Settings:
    base = dict(
        llm_provider="gemini",
        llm_api_key="test-key",
        llm_model="fake-model",
        llm_base_url="http://llm.invalid",
        llm_timeout_seconds=1,
        cors_origins=["http://localhost:5173", "https://example.github.io"],
        rate_limit_per_minute=100,
    )
    base.update(overrides)
    return Settings(**base)


class FakeProvider(AIProvider):
    """Returns queued responses; an Exception in the queue is raised."""

    name = "fake"

    def __init__(self, responses):
        super().__init__(settings())
        self.responses = list(responses)
        self.calls = 0

    async def generate_json(self, system: str, user: str) -> dict:
        self.calls += 1
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def client_with(provider=None, offline=False, **settings_overrides) -> TestClient:
    s = settings(**settings_overrides)
    ai = AIService(s, provider=provider, use_default_provider=not offline)
    return TestClient(create_app(s, ai))


@pytest.fixture
def offline_client() -> TestClient:
    return client_with(offline=True)


# ---------- system ----------


def test_health(offline_client):
    assert offline_client.get("/health").json()["status"] == "ok"
    assert offline_client.get("/api/v1/health").status_code == 200


def test_cors_allows_configured_origin_only(offline_client):
    ok = offline_client.options(
        "/api/v1/calculate",
        headers={"Origin": "https://example.github.io", "Access-Control-Request-Method": "POST"},
    )
    assert ok.headers.get("access-control-allow-origin") == "https://example.github.io"
    bad = offline_client.options(
        "/api/v1/calculate",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in bad.headers


# ---------- decision engine API ----------


def test_calculate(offline_client):
    res = offline_client.post("/api/v1/calculate", json=PROJECT)
    assert res.status_code == 200
    body = res.json()
    assert [r["alternative_id"] for r in body["ranking"]] == FIXTURE["expected"]["ranking"]
    assert body["ranking"][0]["score"] == pytest.approx(7.65)
    assert body["has_missing_data"] is False


def test_calculate_with_weight_override(offline_client):
    weights = {"research_fit": 100, "advising_style": 0, "career_development": 0, "living_cost": 0}
    res = offline_client.post("/api/v1/calculate", json={**PROJECT, "weights": weights})
    assert res.json()["ranking"][0]["alternative_id"] == "program-a"


def test_zero_weights_rejected(offline_client):
    weights = {c["id"]: 0 for c in PROJECT["criteria"]}
    res = offline_client.post("/api/v1/calculate", json={**PROJECT, "weights": weights})
    assert res.status_code == 422
    assert res.json()["code"] == "ZERO_TOTAL_WEIGHT"


@pytest.mark.parametrize(
    "mutate",
    [
        lambda p: p["evaluations"].append({"alternative_id": "nope", "criterion_id": "research_fit", "score": 5}),
        lambda p: p["evaluations"].__setitem__(0, {**p["evaluations"][0], "score": 11}),
        lambda p: p["criteria"].__setitem__(0, {**p["criteria"][0], "weight": -1}),
        lambda p: p["criteria"].append(dict(p["criteria"][0])),
    ],
    ids=["unknown-alternative", "score-out-of-range", "negative-weight", "duplicate-criterion"],
)
def test_invalid_requests_rejected(offline_client, mutate):
    project = json.loads(json.dumps(PROJECT))
    mutate(project)
    assert offline_client.post("/api/v1/calculate", json=project).status_code == 422


def test_sensitivity_endpoint(offline_client):
    body = offline_client.post("/api/v1/sensitivity", json=PROJECT).json()
    assert body["current_leader_id"] == "program-b"
    assert body["most_sensitive"]["criterion_id"] in {c["id"] for c in PROJECT["criteria"]}


# ---------- AI: offline mode ----------


def test_ai_status_offline(offline_client):
    assert offline_client.get("/api/v1/ai/status").json() == {"provider": "offline", "model": "rule-based", "configured": False}


def test_parse_offline(offline_client):
    res = offline_client.post("/api/v1/ai/parse", json={"description": "我在三間研究所之間猶豫：台大、清大、成大"})
    body = res.json()
    assert res.status_code == 200
    assert body["meta"]["provider"] == "offline"
    assert len(body["draft"]["criteria"]) >= 3
    assert [a["name"] for a in body["draft"]["alternatives"]] == ["台大", "清大", "成大"]


def test_explain_offline_uses_engine_numbers(offline_client):
    body = offline_client.post("/api/v1/ai/explain", json={"project": PROJECT}).json()
    assert body["calculation"]["ranking"][0]["alternative_id"] == "program-b"
    assert "7.65" in body["explanation"]["summary"]
    notes = body["explanation"]["reversal_notes"]
    assert "20.3%" in notes[0]  # closest reversal first: living cost 15% -> 20.3%
    assert any("45.8%" in note for note in notes)


def test_explain_when_not_calculable(offline_client):
    project = {**PROJECT, "criteria": [{**c, "weight": 0} for c in PROJECT["criteria"]]}
    body = offline_client.post("/api/v1/ai/explain", json={"project": project}).json()
    assert body["calculation"] is None
    assert body["explanation"]["summary"]


def test_chat_offline_suggests_but_does_not_apply(offline_client):
    res = offline_client.post(
        "/api/v1/ai/chat",
        json={"project": PROJECT, "messages": [{"role": "user", "content": "其實生活成本對我來說更重要"}]},
    )
    suggestions = res.json()["result"]["weight_suggestions"]
    assert suggestions and suggestions[0]["criterion_id"] == "living_cost"


# ---------- AI: provider behaviour ----------

VALID_DRAFT = {
    "title": "選研究所",
    "problem_statement": "比較研究所",
    "criteria": [{"name": "研究契合度", "description": "x", "type": "benefit", "suggested_weight": 40}],
    "alternatives": [],
    "clarifying_questions": [],
}


def test_parse_with_provider():
    provider = FakeProvider([VALID_DRAFT])
    body = client_with(provider).post("/api/v1/ai/parse", json={"description": "幫我選研究所吧"}).json()
    assert body["draft"]["title"] == "選研究所"
    assert body["meta"] == {"provider": "fake", "model": "fake-model", "is_fallback": False, "notice": None}


def test_malformed_output_retried_once_then_succeeds():
    provider = FakeProvider([{"title": "missing criteria"}, VALID_DRAFT])
    body = client_with(provider).post("/api/v1/ai/parse", json={"description": "幫我選研究所吧"}).json()
    assert provider.calls == 2
    assert body["meta"]["is_fallback"] is False


@pytest.mark.parametrize("kind", ["timeout", "rate_limit", "auth", "unavailable"])
def test_provider_errors_fall_back_without_retry(kind):
    provider = FakeProvider([AIProviderError(kind), VALID_DRAFT])
    body = client_with(provider).post("/api/v1/ai/parse", json={"description": "幫我選研究所吧"}).json()
    assert provider.calls == 1
    assert body["meta"]["is_fallback"] is True
    assert body["meta"]["notice"]
    assert body["draft"]["criteria"]  # offline draft still useful


def test_chat_drops_suggestions_for_unknown_criteria():
    provider = FakeProvider(
        [
            {
                "reply": "ok",
                "weight_suggestions": [
                    {"criterion_id": "living_cost", "suggested_weight": 30, "reason": "r"},
                    {"criterion_id": "invented", "suggested_weight": 50, "reason": "r"},
                ],
            }
        ]
    )
    body = client_with(provider).post(
        "/api/v1/ai/chat", json={"project": PROJECT, "messages": [{"role": "user", "content": "hi"}]}
    ).json()
    assert [s["criterion_id"] for s in body["result"]["weight_suggestions"]] == ["living_cost"]


def test_long_llm_strings_are_truncated_not_rejected():
    provider = FakeProvider([{**VALID_DRAFT, "title": "x" * 500}])
    body = client_with(provider).post("/api/v1/ai/parse", json={"description": "幫我選研究所吧"}).json()
    assert len(body["draft"]["title"]) == 120


def test_rate_limit_on_ai_endpoints():
    client = client_with(offline=True, rate_limit_per_minute=2)
    payload = {"description": "幫我選研究所吧"}
    assert client.post("/api/v1/ai/parse", json=payload).status_code == 200
    assert client.post("/api/v1/ai/parse", json=payload).status_code == 200
    assert client.post("/api/v1/ai/parse", json=payload).status_code == 429
    # Deterministic engine is never rate limited.
    assert client.post("/api/v1/calculate", json=PROJECT).status_code == 200


def test_extract_json_handles_fences():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Sure! {"a": 2} hope this helps') == {"a": 2}
    with pytest.raises(AIProviderError):
        extract_json("no json here")
