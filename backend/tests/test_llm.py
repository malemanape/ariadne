import json

import httpx
import pytest

from app import llm, retry
from app.config import settings


def mock(monkeypatch, response: dict) -> list[httpx.Request]:
    """Route llm's HTTP client to a fake server; return the captured requests."""
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=response)

    monkeypatch.setattr(llm, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return seen


def test_gemini(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "llm_model", "gemini-x")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    seen = mock(monkeypatch, {"candidates": [{"content": {"parts": [{"text": "hi"}]}}]})

    assert llm.ask_llm("q", system="be brief") == "hi"
    req = seen[0]
    assert req.url.path.endswith("/models/gemini-x:generateContent")
    assert req.headers["x-goog-api-key"] == "g-key"
    body = json.loads(req.content)
    assert body["systemInstruction"]["parts"][0]["text"] == "be brief"
    assert body["contents"][0]["parts"][0]["text"] == "q"


def test_groq(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "llm_model", "llama-x")
    monkeypatch.setattr(settings, "groq_api_key", "q-key")
    seen = mock(monkeypatch, {"choices": [{"message": {"content": "hi"}}]})

    assert llm.ask_llm("q", system="s") == "hi"
    assert seen[0].headers["authorization"] == "Bearer q-key"
    assert json.loads(seen[0].content)["messages"] == [
        {"role": "system", "content": "s"},
        {"role": "user", "content": "q"},
    ]


def test_ollama_without_system(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    seen = mock(monkeypatch, {"message": {"content": "hi"}})

    assert llm.ask_llm("q") == "hi"
    assert seen[0].url.path == "/api/chat"
    assert json.loads(seen[0].content)["messages"] == [{"role": "user", "content": "q"}]


def test_missing_key_is_clear(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", None)
    with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
        llm.ask_llm("q")


def test_http_error_raises(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    monkeypatch.setattr(
        llm, "_client",
        httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))),
    )
    with pytest.raises(httpx.HTTPStatusError):
        llm.ask_llm("q")


@pytest.fixture
def sleeps(monkeypatch):
    """Record retry pauses instead of sleeping."""
    seen = []
    monkeypatch.setattr(retry.time, "sleep", seen.append)
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    return seen


def replies(monkeypatch, *responses):
    """Serve the given responses in order; the last one repeats."""
    calls = []

    def handler(request):
        calls.append(request)
        return responses[min(len(calls), len(responses)) - 1]

    monkeypatch.setattr(llm, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return calls


def test_503_is_retried(monkeypatch, sleeps):
    calls = replies(monkeypatch, httpx.Response(503), httpx.Response(200, json={"message": {"content": "hi"}}))
    assert llm.ask_llm("q") == "hi"
    assert len(calls) == 2 and sleeps == [1.0]


def test_429_gives_up_after_max_retries(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_max_retries", 2)
    calls = replies(monkeypatch, httpx.Response(429))
    with pytest.raises(httpx.HTTPStatusError):
        llm.ask_llm("q")
    assert len(calls) == 3 and sleeps == [1.0, 2.0]
