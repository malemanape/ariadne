import httpx
import pytest

from app import summaries

NODE = {"id": "n1", "kind": "function", "path": "a.py", "start_line": 3, "code": "def f(): ..."}


def http_error(status: int) -> httpx.HTTPStatusError:
    req = httpx.Request("GET", "http://sb/nodes")
    return httpx.HTTPStatusError(str(status), request=req, response=httpx.Response(status, request=req))


@pytest.fixture
def fake(monkeypatch):
    calls = {"llm": [], "saved": []}
    monkeypatch.setattr(summaries, "ask_llm", lambda p, s: calls["llm"].append(p) or " Does f. ")
    monkeypatch.setattr(summaries.db, "set_summary", lambda nid, text: calls["saved"].append((nid, text)))
    return calls


def test_cached_summary_skips_llm(monkeypatch, fake):
    monkeypatch.setattr(summaries.db, "get_summary", lambda nid: "Cached.")
    assert summaries.summarize(NODE) == "Cached."
    assert fake["llm"] == [] and fake["saved"] == []


def test_missing_summary_is_generated_and_cached(monkeypatch, fake):
    monkeypatch.setattr(summaries.db, "get_summary", lambda nid: None)
    assert summaries.summarize(NODE) == "Does f."
    assert "function (a.py:3)" in fake["llm"][0] and fake["saved"] == [("n1", "Does f.")]


def test_db_without_summary_column_still_summarizes(monkeypatch, fake):
    def no_column(nid):
        raise http_error(400)

    monkeypatch.setattr(summaries.db, "get_summary", no_column)
    assert summaries.summarize(NODE) == "Does f."
    assert fake["saved"] == []


def test_failed_cache_write_still_returns_summary(monkeypatch, fake):
    monkeypatch.setattr(summaries.db, "get_summary", lambda nid: None)

    def broken(nid, text):
        raise http_error(500)

    monkeypatch.setattr(summaries.db, "set_summary", broken)
    assert summaries.summarize(NODE) == "Does f."
