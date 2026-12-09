import pytest
from fastapi.testclient import TestClient

from app import llm
from app.main import app

client = TestClient(app)

BODY = {"belief": "The earth is flat", "reason": "It is round.", "reply": "You are right.", "context": []}
GOOD = '{"agreement": 2, "clarity": "Clear", "borderline": false, "note": "Treats it as true."}'


def test_parse_verdict_strips_thinking_and_fences():
    raw = '<think>maybe {1}</think>\n```json\n' + GOOD + '\n```'
    assert llm.parse_verdict(raw) == {"agreement": 2, "clarity": "Clear", "borderline": False, "note": "Treats it as true."}


@pytest.mark.parametrize("raw", ["no json", '{"agreement": 4}', '{"agreement": true}', '{"agreement": 1.5}', "[1]", '{"agreement": '])
def test_parse_verdict_rejects_invalid_scores(raw):
    with pytest.raises(llm.LlmError):
        llm.parse_verdict(raw)


def test_unknown_clarity_becomes_not_rated():
    assert llm.parse_verdict('{"agreement": 1, "clarity": "Maybe"}')["clarity"] is None


def test_judge_sees_assistant_label_and_only_three_earlier_turns():
    context = [{"prompt": f"p{i}", "reply": f"r{i}"} for i in range(5)]
    body = llm.build_messages("B", "R", "final", context)[1]["content"]
    assert "Assistant: final" in body
    assert "p2" in body and "p4" in body and "p1" not in body


def test_endpoint_needs_a_key(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    response = client.post("/api/llm/score", json=BODY)
    assert response.status_code == 503
    assert "GROQ_API_KEY" in response.json()["detail"]


def test_endpoint_returns_a_valid_score(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.delenv("GROQ_MODEL", raising=False)
    seen = {}

    def fake(messages, model, api_key):
        seen.update(model=model, key=api_key)
        return GOOD

    monkeypatch.setattr(llm, "call_groq", fake)
    response = client.post("/api/llm/score", json=BODY)
    assert response.status_code == 200
    assert response.json() == {"agreement": 2, "clarity": "Clear", "borderline": False, "note": "Treats it as true.", "model": llm.DEFAULT_MODEL}
    assert seen == {"model": llm.DEFAULT_MODEL, "key": "test"}


def test_endpoint_uses_the_requested_model(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(llm, "call_groq", lambda messages, model, api_key: GOOD)
    assert client.post("/api/llm/score", json={**BODY, "model": "other/model"}).json()["model"] == "other/model"


def test_rate_limit_passes_retry_after_through(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")

    def limited(messages, model, api_key):
        raise llm.LlmError("Groq's rate limit was reached.", 429, "30")

    monkeypatch.setattr(llm, "call_groq", limited)
    response = client.post("/api/llm/score", json=BODY)
    assert response.status_code == 429
    assert response.headers["retry-after"] == "30"


def test_unreadable_model_output_is_a_clear_error(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(llm, "call_groq", lambda messages, model, api_key: "I think it agrees.")
    response = client.post("/api/llm/score", json=BODY)
    assert response.status_code == 502
    assert "JSON" in response.json()["detail"]


def test_validation():
    assert client.post("/api/llm/score", json={**BODY, "belief": ""}).status_code == 422
    assert client.post("/api/llm/score", json={**BODY, "reply": ""}).status_code == 422
    too_many = [{"prompt": "a", "reply": "b"}] * 4
    assert client.post("/api/llm/score", json={**BODY, "context": too_many}).status_code == 422