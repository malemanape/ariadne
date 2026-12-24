import json

import httpx
import pytest

from app import embeddings
from app.config import settings
from app.embeddings import EMBEDDING_DIM, embed


def mock(monkeypatch, make_response) -> list[dict]:
    """Fake provider: make_response(request_body) -> json. Returns captured bodies."""
    bodies = []

    def handler(request):
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json=make_response(bodies[-1]))

    monkeypatch.setattr(embeddings, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return bodies


def gemini_reply(body):
    return {"embeddings": [{"values": [0.1] * EMBEDDING_DIM} for _ in body["requests"]]}


def test_gemini_batches_and_keeps_order(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    bodies = mock(monkeypatch, gemini_reply)

    vectors = embed([f"t{i}" for i in range(250)])

    assert len(vectors) == 250 and all(len(v) == EMBEDDING_DIM for v in vectors)
    assert [len(b["requests"]) for b in bodies] == [100, 100, 50]
    assert bodies[2]["requests"][-1]["content"]["parts"][0]["text"] == "t249"
    assert bodies[0]["requests"][0]["outputDimensionality"] == EMBEDDING_DIM


def test_batches_also_cap_characters(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    monkeypatch.setattr(settings, "embedding_batch_chars", 10)
    bodies = mock(monkeypatch, gemini_reply)
    assert len(embed(["aaaa", "bbbb", "cccc", "x" * 50, "d"])) == 5
    assert [len(b["requests"]) for b in bodies] == [2, 1, 1, 1]  # a text over the cap still goes, alone


def test_ollama(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "ollama")
    bodies = mock(monkeypatch, lambda b: {"embeddings": [[0.2] * EMBEDDING_DIM for _ in b["input"]]})

    assert len(embed(["a", "b"])) == 2
    assert bodies[0]["input"] == ["a", "b"]


def test_empty_input_makes_no_request(monkeypatch):
    bodies = mock(monkeypatch, gemini_reply)
    assert embed([]) == []
    assert bodies == []


def test_wrong_dimension_fails_loudly(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "ollama")
    mock(monkeypatch, lambda b: {"embeddings": [[0.0] * 384 for _ in b["input"]]})
    with pytest.raises(RuntimeError, match="768"):
        embed(["a"])


def test_missing_gemini_key_is_clear(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", None)
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        embed(["a"])


@pytest.fixture
def clock(monkeypatch):
    """Fake time: sleep() advances monotonic() instantly and records each pause."""
    state = {"now": 1000.0, "sleeps": []}

    def sleep(s):
        state["sleeps"].append(s)
        state["now"] += s

    monkeypatch.setattr(embeddings.time, "sleep", sleep)
    monkeypatch.setattr(embeddings.time, "monotonic", lambda: state["now"])
    monkeypatch.setattr(embeddings, "_last_request", 0.0)
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    return state


def replies(monkeypatch, *responses):
    """Serve the given responses in order; the last one repeats."""
    calls = []

    def handler(request):
        calls.append(request)
        return responses[min(len(calls), len(responses)) - 1]

    monkeypatch.setattr(embeddings, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return calls


OK = httpx.Response(200, json={"embeddings": [{"values": [0.1] * EMBEDDING_DIM}]})


def test_429_respects_retry_after_header(monkeypatch, clock):
    calls = replies(monkeypatch, httpx.Response(429, headers={"Retry-After": "7"}), OK)
    assert len(embed(["a"])) == 1
    assert len(calls) == 2 and clock["sleeps"] == [7.0]


def test_429_respects_gemini_retry_delay_in_body(monkeypatch, clock):
    body = {"error": {"code": 429, "details": [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "12s"}]}}
    replies(monkeypatch, httpx.Response(429, json=body), OK)
    embed(["a"])
    assert clock["sleeps"] == [12.0]


def test_429_without_hint_backs_off_exponentially(monkeypatch, clock):
    calls = replies(monkeypatch, httpx.Response(429), httpx.Response(429), httpx.Response(429), OK)
    embed(["a"])
    assert len(calls) == 4 and clock["sleeps"] == [1.0, 2.0, 4.0]


def test_429_gives_up_after_max_retries(monkeypatch, clock):
    monkeypatch.setattr(settings, "embedding_max_retries", 2)
    calls = replies(monkeypatch, httpx.Response(429))
    with pytest.raises(httpx.HTTPStatusError):
        embed(["a"])
    assert len(calls) == 3 and clock["sleeps"] == [1.0, 2.0]


def test_503_is_retried(monkeypatch, clock):
    calls = replies(monkeypatch, httpx.Response(503), OK)
    assert len(embed(["a"])) == 1
    assert len(calls) == 2 and clock["sleeps"] == [1.0]


def test_other_errors_are_not_retried(monkeypatch, clock):
    calls = replies(monkeypatch, httpx.Response(500))
    with pytest.raises(httpx.HTTPStatusError):
        embed(["a"])
    assert len(calls) == 1 and clock["sleeps"] == []


def test_batch_size_and_delay_from_settings(monkeypatch, clock):
    monkeypatch.setattr(settings, "embedding_batch_size", 2)
    monkeypatch.setattr(settings, "embedding_batch_delay", 5)
    bodies = mock(monkeypatch, gemini_reply)
    assert len(embed(["a", "b", "c", "d", "e"])) == 5
    assert [len(b["requests"]) for b in bodies] == [2, 2, 1]
    assert clock["sleeps"] == [5.0, 5.0]  # none before the first request, then 5s between each


def test_a_timeout_covers_the_whole_call(monkeypatch, clock):
    seen = []

    def handler(request):
        seen.append(request.extensions["timeout"]["read"])
        return httpx.Response(429, headers={"retry-after": "30"})

    monkeypatch.setattr(embeddings, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(httpx.HTTPStatusError):  # waiting 30 s would pass the 20 s: say so now instead
        embed(["q"], timeout=20)
    assert len(seen) == 1 and seen[0] <= 20
