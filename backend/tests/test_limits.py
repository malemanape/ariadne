"""The public site's limits: free questions per visitor, site-wide caps, and request sizes."""

from collections import Counter, defaultdict, deque

import httpx
import pytest
from fastapi.testclient import TestClient

from app import errors, main
from app.config import settings

ID = "11111111-1111-1111-1111-111111111111"
NODE = "33333333-1111-1111-1111-111111111111"
KEY = {"X-Gemini-Key": "AIza-visitor-0123456789"}


@pytest.fixture
def site(monkeypatch):
    used, cache = Counter(), {}

    def take_quota(bucket, visitor, limit):  # what the SQL function does
        if used[bucket, visitor] >= limit:
            return False
        used[bucket, visitor] += 1
        return True

    monkeypatch.setattr(settings, "public_site", True)
    monkeypatch.setattr(settings, "client_ip_header", "X-Test-IP")
    monkeypatch.setattr(main, "ASK_LIMIT", (1000, 60))
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    monkeypatch.setattr(main.db, "take_quota", take_quota)
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready", "is_example": True})
    monkeypatch.setattr(main.db, "get_cached", lambda rid, key: cache.get(key))
    monkeypatch.setattr(main.db, "set_cached", lambda rid, key, value: cache.update({key: value}))
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: {"answer": q})
    return TestClient(main.app), used


def ask(client, question, ip="203.0.113.1", headers=None):
    return client.post(f"/repos/{ID}/ask", json={"question": question}, headers={"X-Test-IP": ip} | (headers or {}))


def test_five_free_questions_a_day_per_visitor_then_a_key(site):
    client, used = site
    assert [ask(client, f"q{i}").status_code for i in range(6)] == [200] * 5 + [429]
    assert ask(client, "one more").json()["detail"] == main.FREE_QUESTIONS_USED
    assert ask(client, "Q0 ").status_code == 200  # asked before: from the cache, free
    assert ask(client, "one more", ip="203.0.113.2").status_code == 200  # someone else has their own five
    assert ask(client, "with a key", headers=KEY).status_code == 200
    assert used["site questions", ""] == 6  # the keyed question isn't on the owner
    assert not any("203.0.113" in visitor for _, visitor in used)  # no IPs stored


def test_a_site_wide_cap_protects_the_owners_key(site, monkeypatch):
    client, _ = site
    monkeypatch.setattr(settings, "daily_question_cap", 2)
    replies = [ask(client, f"q{i}", ip=f"203.0.113.{i}") for i in range(3)]
    assert [r.status_code for r in replies] == [200, 200, 429]
    assert replies[2].json()["detail"] == errors.SHARED_USED_UP


def test_summaries_have_their_own_cap_and_cached_ones_are_free(site, monkeypatch):
    client, _ = site
    monkeypatch.setattr(settings, "daily_extras_cap", 0)
    monkeypatch.setattr(main.db, "get_node", lambda n: {"id": n, "repo_id": ID, "kind": "file", "path": "a.py", "start_line": 1, "code": ""})
    monkeypatch.setattr(main.db, "get_summary", lambda n: "Cached.")
    assert client.get(f"/repos/{ID}/nodes/{NODE}/summary").json() == {"summary": "Cached."}
    monkeypatch.setattr(main.db, "get_summary", lambda n: None)
    assert client.get(f"/repos/{ID}/nodes/{NODE}/summary").status_code == 429
    assert ask(client, "q").status_code == 200  # questions aren't held up by it


def test_no_free_ride_when_the_quota_cannot_be_checked(site, monkeypatch):
    client, _ = site

    def down(*_):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.db, "take_quota", down)
    r = ask(client, "q")
    assert (r.status_code, r.json()["detail"]) == (503, errors.DATABASE_DOWN)


def test_a_cache_that_is_down_costs_only_the_cache(site, monkeypatch):
    client, _ = site

    def down(*_):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.db, "get_cached", down)
    monkeypatch.setattr(main.db, "set_cached", down)
    assert ask(client, "q").json() == {"answer": "q"}


def test_long_questions_and_big_bodies_are_refused_in_plain_words(site):
    client, _ = site
    assert ask(client, "x" * 500).status_code == 200
    r = ask(client, "x" * 501)
    assert r.status_code == 422 and r.json() == {"detail": "Ask a question of up to 500 characters."}
    assert client.post("/repos", json={}).json() == {"detail": "Paste a GitHub repo link, like https://github.com/owner/repo."}
    assert ask(client, "x" * 20_000).status_code == 413
    chunks = client.post(f"/repos/{ID}/ask", content=(b"x" * 1000 for _ in range(20)), headers={"Content-Type": "application/json"})
    assert chunks.status_code == 413  # counted as it arrives: no Content-Length to trust
