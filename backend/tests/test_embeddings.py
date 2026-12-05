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
