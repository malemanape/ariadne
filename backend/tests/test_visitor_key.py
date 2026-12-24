"""Bring your own key: whose key pays, and that a visitor's key never leaks."""

import json
import logging
from collections import defaultdict, deque

import httpx
import pytest
from fastapi.testclient import TestClient

from app import db, embeddings, errors, indexer, llm, main, visitor
from app.config import settings

ID = "11111111-1111-1111-1111-111111111111"
KEY = "AIza-visitor_Secret.0123456789"
HEADERS = {"X-Gemini-Key": KEY}


@pytest.fixture
def site(monkeypatch):
    """The public site on Gemini, with a fake Gemini and a fake Supabase that record what they're sent."""
    monkeypatch.setattr(settings, "public_site", True)
    monkeypatch.setattr(settings, "llm_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "owner-key")
    monkeypatch.setattr(settings, "llm_max_retries", 0)
    monkeypatch.setattr(settings, "embedding_max_retries", 0)
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    seen = {
        "repo": {"id": ID, "url": "https://github.com/o/r", "owner": "o", "name": "r", "status": "ready", "is_example": False},
        "gemini_keys": [], "db": [], "gemini": None,
        "stream": b'data: {"candidates": [{"content": {"parts": [{"text": "It signs."}]}}]}\r\n\r\n',
    }

    def gemini(request: httpx.Request):
        seen["gemini_keys"].append(request.headers["x-goog-api-key"])
        if seen["gemini"]:
            return seen["gemini"]
        if request.url.path.endswith(":batchEmbedContents"):
            n = len(json.loads(request.content)["requests"])
            return httpx.Response(200, json={"embeddings": [{"values": [0.1] * 768}] * n})
        if request.url.path.endswith(":streamGenerateContent"):
            stream = seen["stream"]
            return stream if isinstance(stream, httpx.Response) else httpx.Response(200, content=stream)
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "It signs."}]}}]})

    def supabase(request: httpx.Request):
        seen["db"].append(f"{request.method} {request.url} {dict(request.headers)} {request.content.decode()}")
        if request.url.path.endswith("/take_quota"):
            return httpx.Response(200, json=True)
        if request.url.path.endswith("/repos") and request.method == "GET":
            return httpx.Response(200, json=[] if "url" in request.url.params else [seen["repo"]])
        return httpx.Response(200, json=[seen["repo"]] if request.url.path.endswith("/repos") else [])

    client = httpx.Client(transport=httpx.MockTransport(gemini))
    monkeypatch.setattr(llm, "_client", client)
    monkeypatch.setattr(embeddings, "_client", client)
    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb/rest/v1", transport=httpx.MockTransport(supabase)))
    return TestClient(main.app), seen


def refuse(status: int, reason: str = "") -> httpx.Response:
    return httpx.Response(status, json={"error": {"message": f"refused {KEY}", "details": [{"reason": reason}]}})


def test_a_visitors_key_is_used_for_that_request_only(site):
    client, seen = site
    seen["repo"]["is_example"] = True
    ask = f"/repos/{ID}/ask"
    assert client.post(ask, json={"question": "a?"}, headers=HEADERS).status_code == 200
    assert client.post(ask, json={"question": "b?"}).status_code == 200
    assert seen["gemini_keys"] == [KEY, KEY, "owner-key", "owner-key"]  # embed + answer, each time


def test_without_a_key_only_the_examples_can_be_asked_about(site):
    client, seen = site
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"})
    assert r.status_code == 403 and "Gemini key" in r.json()["detail"]
    r = client.post("/repos", json={"url": "https://github.com/o/new"})
    assert r.status_code == 403 and "Gemini key" in r.json()["detail"]
    assert seen["gemini_keys"] == []


def test_locally_no_key_is_asked_for(site, monkeypatch):
    client, seen = site
    monkeypatch.setattr(settings, "public_site", False)
    assert client.post(f"/repos/{ID}/ask", json={"question": "a?"}).status_code == 200
    assert seen["gemini_keys"] == ["owner-key"] * 2


def test_indexing_runs_on_the_visitors_key(site, monkeypatch):
    client, seen = site
    monkeypatch.setattr(indexer, "fetch_repo", lambda url: ("main", {"a.py": "def f():\n    pass\n"}))
    assert client.post("/repos", json={"url": "https://github.com/o/new"}, headers=HEADERS).status_code == 202
    context, repo_id, url = indexer._jobs.get(timeout=1)
    context.run(indexer.index_repo, repo_id, url)  # what the worker does
    assert set(seen["gemini_keys"]) == {KEY}
    assert indexer.PROGRESS[ID] == {"stage": "ready"}
    assert not visitor.has_key()


def test_a_key_that_runs_out_fails_the_build_instead_of_leaving_half_a_city(site, monkeypatch):
    _, seen = site
    real = embeddings._embed_batch

    def runs_out_at_the_chunks(texts, deadline):
        if any(t.startswith("chunk") for t in texts):
            seen["gemini"] = refuse(429)
        return real(texts, deadline)

    monkeypatch.setattr(embeddings, "_embed_batch", runs_out_at_the_chunks)
    monkeypatch.setattr(indexer, "fetch_repo", lambda url: ("main", {"README.txt": "word " * 3000}))
    token = visitor._key.set(KEY)
    try:
        indexer.index_repo(ID, "u")
    finally:
        visitor._key.reset(token)
    assert indexer.PROGRESS[ID] == {"stage": "failed", "error": errors.KEY_USED_UP}


def test_a_new_key_is_checked_and_said_to_be_bad(site):
    client, seen = site
    assert client.post("/key/check", headers=HEADERS).json() == {"ok": True}
    seen["gemini"] = refuse(400, "API_KEY_INVALID")
    r = client.post("/key/check", headers=HEADERS)
    assert r.status_code == 400 and r.json()["detail"] == visitor.BAD_KEY
    assert client.post("/key/check").status_code == 400  # none sent: the owner's key isn't tried
    assert seen["gemini_keys"] == [KEY, KEY]


def test_running_out_is_said_in_plain_words(site):
    client, seen = site
    seen["repo"]["is_example"] = True
    seen["gemini"] = refuse(429)
    theirs = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=HEADERS)
    shared = client.post(f"/repos/{ID}/ask", json={"question": "a?"})
    assert (theirs.status_code, theirs.json()["detail"]) == (429, errors.KEY_USED_UP)
    assert (shared.status_code, shared.json()["detail"]) == (429, errors.SHARED_USED_UP)


@pytest.mark.parametrize("answer", [None, refuse(400, "API_KEY_INVALID"), refuse(403), refuse(429), refuse(500), httpx.Response(200, json={})])
def test_the_key_never_reaches_logs_responses_or_the_database(site, monkeypatch, caplog, answer):
    client, seen = site
    caplog.set_level(logging.DEBUG)
    seen["gemini"] = answer
    monkeypatch.setattr(indexer, "fetch_repo", lambda url: ("main", {"a.py": "def f():\n    pass\n"}))
    responses = [
        client.post("/key/check", headers=HEADERS),
        client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=HEADERS),
        client.post(f"/repos/{ID}/ask", json={"nonsense": 1}, headers=HEADERS),
        client.post("/repos", json={"url": "https://github.com/o/new"}, headers=HEADERS),
        client.get("/nowhere", headers=HEADERS),
    ]
    context, repo_id, url = indexer._jobs.get(timeout=1)
    context.run(indexer.index_repo, repo_id, url)
    assert KEY in seen["gemini_keys"]  # it was really used
    said = [r.text + str(r.headers) for r in responses] + [json.dumps(indexer.PROGRESS[ID])]
    for text in (caplog.text, *said, *seen["db"]):
        assert KEY not in text


@pytest.mark.parametrize("bad", ["short", "x" * 300, "has a space in it 0123", "quote\"0123456789", "café-0123456789".encode()])
def test_a_key_that_cannot_be_one_is_refused_without_repeating_it(site, bad):
    client, seen = site
    r = client.post("/key/check", headers={"X-Gemini-Key": bad})
    assert r.status_code == 400 and r.json() == {"detail": visitor.BAD_KEY}
    assert seen["gemini_keys"] == []


def test_the_browser_may_send_the_key_header():
    r = TestClient(main.app).options("/repos", headers={
        "Origin": "https://ariadne.test", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-gemini-key",
    })
    assert r.status_code == 200 and "X-Gemini-Key" in r.headers["access-control-allow-headers"]


def _mid_stream_refusal():
    yield b'data: {"candidates": [{"content": {"parts": [{"text": "It "}]}}]}\r\n\r\n'
    request = httpx.Request("POST", f"https://{errors.GEMINI_HOST}/v1beta/models/x:streamGenerateContent")
    raise httpx.HTTPStatusError("429 Too Many Requests", request=request, response=httpx.Response(429, request=request))


@pytest.mark.parametrize("failure", [
    None, refuse(400, "API_KEY_INVALID"), refuse(429),
    f'data: {{"candidates": [{{"content": {{"parts": [{{"text": "It "}}]}}}}]}}\n\ndata: {{"error": {{"message": "refused {KEY}"}}}}\n\n'.encode(),
    "mid-stream refusal",
])
def test_a_streamed_answer_uses_the_visitors_key_and_never_repeats_it(site, caplog, failure):
    client, seen = site
    caplog.set_level(logging.DEBUG)
    if isinstance(failure, (httpx.Response, bytes)):  # only the answer is refused: the embedding worked
        seen["stream"] = failure
    elif failure:
        seen["stream"] = _mid_stream_refusal()
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=HEADERS | {"Accept": "text/event-stream"})
    assert seen["gemini_keys"] == [KEY, KEY]  # embed + answer
    if failure is None:
        assert '"answer": "It signs."' in r.text and "event: done" in r.text
    elif isinstance(failure, httpx.Response):  # refused before the first piece: the JSON route's words and status
        assert r.json()["detail"] in (visitor.BAD_KEY, errors.KEY_USED_UP) and r.status_code in (400, 429)
    else:
        assert "event: error" in r.text and "event: done" not in r.text
    if failure == "mid-stream refusal":  # the stream still knows whose key was refused
        assert errors.KEY_USED_UP in r.text
    for text in (caplog.text, r.text, str(r.headers), *seen["db"]):
        assert KEY not in text
