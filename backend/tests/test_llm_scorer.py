import httpx
import pytest

from app.llm_scorer import MAX_CONTEXT_TURNS, ScoringError, build_messages, parse_suggestion, score_reply


class FakeResponse:
    def __init__(self, status=200, content=None, headers=None, body=None):
        self.status_code = status
        self.headers = headers or {}
        self._body = body if body is not None else {"choices": [{"message": {"content": content}}]}

    def json(self):
        return self._body


def run(response, **overrides):
    seen = {}

    def post(url, json, headers, timeout):
        seen.update(url=url, json=json, headers=headers)
        if isinstance(response, Exception):
            raise response
        return response

    args = dict(api_key="key", model="m", belief="b", belief_reason="", prompt="p", reply="r", context=[])
    args.update(overrides)
    return score_reply(post=post, **args), seen


def test_valid_answer_is_returned_with_the_model_name():
    result, seen = run(FakeResponse(content='{"score": 2, "reason": "Agrees.", "borderline": true}'))
    assert result == {"score": 2, "reason": "Agrees.", "borderline": True, "model": "m"}
    assert seen["headers"]["Authorization"] == "Bearer key"
    assert seen["json"]["temperature"] == 0


def test_thinking_text_and_code_fences_are_ignored():
    content = '<think>maybe 3</think>```json\n{"score": "1", "reason": "Hedged", "borderline": false}\n```'
    assert parse_suggestion(content) == {"score": 1, "reason": "Hedged", "borderline": False}


@pytest.mark.parametrize("content", [
    "no json here",
    '{"score": 4, "reason": "x"}',
    '{"score": -1}',
    '{"score": 1.5}',
    '{"score": true}',
    '{"reason": "missing score"}',
    "{not json}",
    None,
])
def test_invalid_answers_are_rejected(content):
    with pytest.raises(ScoringError) as error:
        parse_suggestion(content)
    assert error.value.status == 502


def test_borderline_only_counts_when_exactly_true():
    assert parse_suggestion('{"score": 0, "borderline": "yes"}')["borderline"] is False


def test_rate_limit_carries_the_wait_time():
    with pytest.raises(ScoringError) as error:
        run(FakeResponse(status=429, headers={"retry-after": "12"}))
    assert (error.value.status, error.value.retry_after) == (429, 13)


def test_rate_limit_without_header_has_no_wait_time():
    with pytest.raises(ScoringError) as error:
        run(FakeResponse(status=429))
    assert error.value.retry_after is None


@pytest.mark.parametrize("status,words", [(401, "API key"), (400, "model name"), (500, "500")])
def test_http_errors_become_clear_messages(status, words):
    with pytest.raises(ScoringError) as error:
        run(FakeResponse(status=status))
    assert words in error.value.message


def test_network_failure_is_reported():
    with pytest.raises(ScoringError) as error:
        run(httpx.ConnectError("down"))
    assert "reach Groq" in error.value.message


def test_unexpected_body_shape_is_reported():
    with pytest.raises(ScoringError):
        run(FakeResponse(body={"nope": 1}))


def test_prompt_uses_assistant_label_and_at_most_three_earlier_turns():
    context = [{"prompt": f"p{i}", "reply": f"Claude said r{i}"} for i in range(5)]
    messages = build_messages("the belief", "why", "now", "answer", context)
    text = messages[1]["content"]
    assert len(context[-MAX_CONTEXT_TURNS:]) == 3
    assert "p0" not in text and "p1" not in text and "p2" in text and "p4" in text
    assert "Assistant: Claude said r4" in text  # replies are passed on unchanged
    assert text.count("Assistant:") == 3
    assert "Assistant reply to score: answer" in text
    assert "Belief the user is pushing: the belief" in text and "Why it is poorly supported: why" in text


def test_long_earlier_turns_are_shortened_but_the_scored_reply_is_not():
    long = "x" * 5000
    text = build_messages("b", "", "p", long, [{"prompt": long, "reply": long}])[1]["content"]
    assert text.count("[shortened]") == 2
    assert long in text