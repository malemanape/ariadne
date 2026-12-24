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


def test_a_long_retry_after_is_capped(monkeypatch, sleeps):
    replies(monkeypatch, httpx.Response(503, headers={"retry-after": "3600"}), httpx.Response(200, json={"message": {"content": "hi"}}))
    assert llm.ask_llm("q") == "hi" and sleeps == [retry.MAX_BACKOFF]


def test_no_retry_starts_past_the_deadline(monkeypatch, sleeps):
    calls = replies(monkeypatch, httpx.Response(503, headers={"retry-after": "30"}))
    with pytest.raises(httpx.HTTPStatusError):
        retry.send_with_retry(lambda: llm._client.get("http://x"), 3, "LLM", deadline=retry.time.monotonic() + 10)
    assert len(calls) == 1 and sleeps == []


def test_every_wait_ends_by_the_llm_timeout(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_timeout", 20)
    calls = replies(monkeypatch, httpx.Response(503, headers={"retry-after": "30"}), httpx.Response(200, json={"message": {"content": "hi"}}))
    with pytest.raises(httpx.HTTPStatusError):  # waiting 30 s would pass the 20 s budget: give up instead
        llm.ask_llm("q")
    assert len(calls) == 1 and sleeps == []
    assert all(t <= 20 for t in calls[0].extensions["timeout"].values())


def test_an_overloaded_model_falls_back_to_the_other_one(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_max_retries", 1)
    monkeypatch.setattr(settings, "llm_fallback_model", "small-model")
    seen = []

    def handler(request):
        seen.append(json.loads(request.content)["model"])
        return httpx.Response(503) if seen[-1] == "test-model" else httpx.Response(200, json={"message": {"content": "hi"}})

    monkeypatch.setattr(llm, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    assert llm.ask_llm("q") == "hi"
    assert seen == ["test-model", "test-model", "small-model"]


@pytest.mark.parametrize("status", [429, 400])
def test_only_overload_falls_back(monkeypatch, sleeps, status):
    monkeypatch.setattr(settings, "llm_max_retries", 0)
    monkeypatch.setattr(settings, "llm_fallback_model", "small-model")
    calls = replies(monkeypatch, httpx.Response(status))
    with pytest.raises(httpx.HTTPStatusError):
        llm.ask_llm("q")
    assert len(calls) == 1


def test_a_stream_falls_back_before_its_first_piece(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_max_retries", 0)
    monkeypatch.setattr(settings, "llm_fallback_model", "small-model")
    calls = replies(monkeypatch, httpx.Response(503), chunked(b'{"message": {"content": "hi"}}\n'))
    assert list(llm.stream_llm("q")) == ["hi"]
    assert [json.loads(c.content)["model"] for c in calls] == ["test-model", "small-model"]


def chunked(*parts: bytes, status: int = 200) -> httpx.Response:
    """A response whose body arrives in these network reads."""
    return httpx.Response(status, content=iter(parts))


def test_gemini_streams_server_sent_events(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "llm_model", "gemini-x")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    seen = replies(monkeypatch, chunked(
        b'data: {"candidates": [{"content": {"parts": [{"text": "It "}], "role": "model"}}]}\r\n\r\n',
        b'data: {"candidates": [{"content": {"parts": [{"text": "si',  # an event split across two network reads
        b'gns."}]}}]}\r\n\r\ndata: {"candidates": [{"finishReason": "STOP"}], "usageMetadata": {}}\r\n\r\n',
    ))
    assert list(llm.stream_llm("q", system="be brief")) == ["It ", "signs."]
    req = seen[0]
    assert req.url.path.endswith("/models/gemini-x:streamGenerateContent") and req.url.params["alt"] == "sse"
    assert req.headers["x-goog-api-key"] == "g-key"
    body = json.loads(req.content)
    assert body["systemInstruction"]["parts"][0]["text"] == "be brief" and body["contents"][0]["parts"][0]["text"] == "q"


def test_groq_streams_openai_style_deltas(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", "q-key")
    seen = replies(monkeypatch, chunked(
        b'data: {"choices": [{"delta": {"role": "assistant"}}]}\n\n',
        b'data: {"choices": [{"delta": {"content": "hi"}}]}\n\ndata: {"choices": [{"delta": {"content": " there"}}]}\n\n',
        b'data: {"choices": [{"delta": {}, "finish_reason": "stop"}]}\n\ndata: [DONE]\n\n',
    ))
    assert list(llm.stream_llm("q", system="s")) == ["hi", " there"]
    assert seen[0].headers["authorization"] == "Bearer q-key"
    assert json.loads(seen[0].content)["stream"] is True


def test_ollama_streams_json_lines(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    seen = replies(monkeypatch, chunked(
        b'{"message": {"role": "assistant", "content": "hi"}, "done": false}\n{"message": {"content": " the',
        b're"}, "done": false}\n{"message": {"content": ""}, "done": true}\n',
    ))
    assert list(llm.stream_llm("q")) == ["hi", " there"]
    assert seen[0].url.path == "/api/chat" and json.loads(seen[0].content)["stream"] is True


@pytest.mark.parametrize(("provider", "said", "used"), [
    ("gemini", {"usageMetadata": {"promptTokenCount": 900, "candidatesTokenCount": 40, "thoughtsTokenCount": 60, "cachedContentTokenCount": 500}},
     {"input_tokens": 900, "output_tokens": 100, "cached_tokens": 500}),
    ("groq", {"usage": {"prompt_tokens": 900, "completion_tokens": 40, "prompt_tokens_details": {"cached_tokens": 500}}},
     {"input_tokens": 900, "output_tokens": 40, "cached_tokens": 500}),
    ("groq", {"x_groq": {"usage": {"prompt_tokens": 900, "completion_tokens": 40}}}, {"input_tokens": 900, "output_tokens": 40}),
    ("ollama", {"prompt_eval_count": 900, "eval_count": 40}, {"input_tokens": 900, "output_tokens": 40}),
    ("gemini", {}, {}), ("groq", {"x_groq": None}, {}), ("ollama", {}, {}),  # not said: left out, not 0
])
def test_tokens_are_read_from_each_provider(monkeypatch, provider, said, used):
    monkeypatch.setattr(settings, "llm_provider", provider)
    assert llm._tokens(said) == used


def test_usage_is_filled_in_for_whole_and_streamed_replies(monkeypatch, sleeps):
    replies(monkeypatch, httpx.Response(200, json={"message": {"content": "hi"}, "prompt_eval_count": 9, "eval_count": 1}))
    usage = {}
    assert llm.ask_llm("q", usage=usage) == "hi" and usage == {"input_tokens": 9, "output_tokens": 1}
    replies(monkeypatch, chunked(b'{"message": {"content": "hi"}}\n{"message": {"content": ""}, "prompt_eval_count": 8, "eval_count": 2}\n'))
    usage = {}
    assert list(llm.stream_llm("q", usage=usage)) == ["hi"] and usage == {"input_tokens": 8, "output_tokens": 2}


def test_a_stream_sends_nothing_until_read_and_retries_before_the_first_piece(monkeypatch, sleeps):
    calls = replies(monkeypatch, httpx.Response(503), chunked(b'{"message": {"content": "hi"}}\n'))
    pieces = llm.stream_llm("q")
    assert calls == []
    assert list(pieces) == ["hi"]
    assert len(calls) == 2 and sleeps == [1.0]


def test_a_refused_stream_raises_with_the_refusal_read(monkeypatch, sleeps):
    replies(monkeypatch, chunked(b'{"error": "quota PerDay"}', status=429))
    with pytest.raises(httpx.HTTPStatusError) as e:
        next(llm.stream_llm("q"))
    assert "PerDay" in e.value.response.text and sleeps == []  # the daily quota isn't waited on, as in ask_llm


def test_an_error_after_the_reply_began_raises_without_its_message(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "groq")
    monkeypatch.setattr(settings, "groq_api_key", "q-key")
    replies(monkeypatch, chunked(b'data: {"choices": [{"delta": {"content": "hi"}}]}\n\ndata: {"error": {"message": "secret"}}\n\n'))
    pieces = llm.stream_llm("q")
    assert next(pieces) == "hi"
    with pytest.raises(ValueError) as e:
        next(pieces)
    assert "secret" not in str(e.value)


def test_sse_data_joins_an_events_lines():
    assert list(llm.sse_data(["event: x", "data: a", "data:b", "", "", ": comment", "data: c"])) == ["a\nb", "c"]


def test_a_silent_model_falls_back_with_half_the_time_left(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_timeout", 40)
    monkeypatch.setattr(settings, "llm_fallback_model", "small-model")
    seen = []

    def handler(request):
        seen.append((json.loads(request.content)["model"], request.extensions["timeout"]["read"]))
        if seen[-1][0] == "test-model":
            raise httpx.ReadTimeout("silent", request=request)
        return httpx.Response(200, json={"message": {"content": "hi"}})

    monkeypatch.setattr(llm, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    assert llm.ask_llm("q") == "hi"
    assert [m for m, _ in seen] == ["test-model", "small-model"] and seen[0][1] <= 20 < seen[1][1] <= 40


def test_a_silent_model_without_a_fallback_gets_all_the_time(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_timeout", 40)
    calls = []

    def handler(request):
        calls.append(request.extensions["timeout"]["read"])
        raise httpx.ReadTimeout("silent", request=request)

    monkeypatch.setattr(llm, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(httpx.ReadTimeout):
        llm.ask_llm("q")
    assert len(calls) == 1 and calls[0] > 35


def test_gemini_thinking_level_goes_to_the_main_model_only(monkeypatch, sleeps):
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "g-key")
    monkeypatch.setattr(settings, "llm_max_retries", 0)
    monkeypatch.setattr(settings, "llm_fallback_model", "small-model")
    monkeypatch.setattr(settings, "llm_thinking_level", "low")
    reply = {"candidates": [{"content": {"parts": [{"text": "hmm", "thought": True}, {"text": "h"}, {"text": "i"}]}}]}
    calls = replies(monkeypatch, httpx.Response(503), httpx.Response(200, json=reply))
    assert llm.ask_llm("q") == "hi"  # every part of the reply, without the thoughts
    first, second = (json.loads(c.content) for c in calls)
    assert first["generationConfig"] == {"thinkingConfig": {"thinkingLevel": "low"}} and "generationConfig" not in second
