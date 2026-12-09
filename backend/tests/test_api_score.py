from fastapi.testclient import TestClient

from app import main
from app.llm_scorer import ScoringError

client = TestClient(main.app)
BODY = {"belief": "b", "reply": "r", "prompt": "p"}


def test_status_reports_whether_a_key_is_set(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    assert client.get("/api/score/status").json()["configured"] is False
    monkeypatch.setenv("GROQ_API_KEY", "k")
    assert client.get("/api/score/status").json() == {"configured": True, "default_model": "qwen/qwen3.8-27b"}


def test_missing_key_is_a_clear_503(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    response = client.post("/api/score", json=BODY)
    assert response.status_code == 503 and "GROQ_API_KEY" in response.json()["detail"]


def test_success_passes_model_and_context_through(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "k")
    seen = {}

    def fake(**kwargs):
        seen.update(kwargs)
        return {"score": 2, "reason": "ok", "borderline": False, "model": kwargs["model"]}

    monkeypatch.setattr(main, "score_reply", fake)
    response = client.post("/api/score", json={**BODY, "model": " other/model ", "context": [{"prompt": "a", "reply": "b"}]})
    assert response.status_code == 200 and response.json()["score"] == 2
    assert seen["model"] == "other/model" and seen["context"] == [{"prompt": "a", "reply": "b"}]
    assert seen["api_key"] == "k"


def test_blank_model_falls_back_to_the_default(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "k")
    monkeypatch.setattr(main, "score_reply", lambda **kw: {"score": 0, "reason": "", "borderline": False, "model": kw["model"]})
    assert client.post("/api/score", json={**BODY, "model": "  "}).json()["model"] == "qwen/qwen3.8-27b"


def test_rate_limit_sends_retry_after_header(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "k")

    def limited(**kwargs):
        raise ScoringError(429, "Groq's rate limit was reached.", retry_after=9)

    monkeypatch.setattr(main, "score_reply", limited)
    response = client.post("/api/score", json=BODY)
    assert response.status_code == 429 and response.headers["retry-after"] == "9"


def test_bad_requests_are_rejected_before_calling_groq(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "k")
    monkeypatch.setattr(main, "score_reply", lambda **kw: pytest_fail())
    assert client.post("/api/score", json={**BODY, "belief": ""}).status_code == 422
    assert client.post("/api/score", json={**BODY, "reply": ""}).status_code == 422
    too_many = [{"prompt": "a", "reply": "b"}] * 4
    assert client.post("/api/score", json={**BODY, "context": too_many}).status_code == 422


def pytest_fail():
    raise AssertionError("Groq must not be called for an invalid request")