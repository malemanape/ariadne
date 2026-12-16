"""The example repos script, and the clean-up that spares them."""

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from app import db, indexer
from app.config import settings
from scripts import index_examples


def test_examples_match_the_start_screen():
    screens = (Path(__file__).parents[2] / "frontend" / "src" / "Screens.tsx").read_text(encoding="utf-8")
    listed = re.search(r"const EXAMPLES = \[(.*?)\]", screens).group(1)
    assert tuple(re.findall(r"'([^']+)'", listed)) == index_examples.EXAMPLES


@pytest.fixture
def repos(monkeypatch):
    """An in-memory stand-in for the repos table and the cache."""
    rows, cache, log = {}, {}, []

    def create(url, owner, name):
        rows[url] = {"id": url, "url": url, "status": "pending", "error": None}
        return rows[url]

    def index(repo_id, url):
        log.append(("index", url))
        rows[url]["status"] = "ready"

    monkeypatch.setattr(db, "find_repo", rows.get)
    monkeypatch.setattr(db, "get_repo", rows.get)
    monkeypatch.setattr(db, "create_repo", create)
    monkeypatch.setattr(db, "delete_repo", rows.pop)
    monkeypatch.setattr(db, "mark_example", lambda rid: rows[rid].update(is_example=True))
    monkeypatch.setattr(db, "get_cached", lambda rid, key: cache.get((rid, key)))
    monkeypatch.setattr(db, "set_cached", lambda rid, key, value: cache.update({(rid, key): value}))
    monkeypatch.setattr(indexer, "index_repo", index)
    monkeypatch.setattr(index_examples.tour, "build", lambda rid: log.append(("tour", rid)) or {"stops": []} | {"of": rid})
    return rows, log


def test_indexes_each_example_once_with_its_tour(repos):
    rows, log = repos
    failed = f"https://github.com/{index_examples.EXAMPLES[0]}"
    rows[failed] = {"id": failed, "url": failed, "status": "failed", "error": "rate-limited"}
    assert index_examples.main() == 0
    assert len(rows) == 3 and all(r["is_example"] and r["status"] == "ready" for r in rows.values())
    assert [kind for kind, _ in log] == ["index", "tour"] * 3
    log.clear()
    assert index_examples.main() == 0 and log == []  # again: nothing left to do


def test_a_failed_example_is_reported_and_not_marked(repos, monkeypatch, capsys):
    rows, _ = repos
    monkeypatch.setattr(indexer, "index_repo", lambda rid, url: rows[url].update(status="failed", error="GitHub isn't answering"))
    assert index_examples.main() == 1
    assert "GitHub isn't answering" in capsys.readouterr().out
    assert not any(r.get("is_example") for r in rows.values())


def test_clean_up_deletes_unopened_repos_but_never_examples(monkeypatch):
    seen = []

    def supabase(request: httpx.Request):
        seen.append(request)
        return httpx.Response(200, json=[{"id": "old"}] if request.method == "GET" else [])

    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb", transport=httpx.MockTransport(supabase)))
    indexer.clean_up()
    assert seen == []  # only on the public site: a local database is yours to keep

    monkeypatch.setattr(settings, "public_site", True)
    indexer.clean_up()
    find, delete, usage = seen
    for request in (find, delete):  # the delete checks again, in case the repo was opened in between
        assert request.url.params["is_example"] == "is.false"
        before = datetime.fromisoformat(request.url.params["opened_at"].removeprefix("lt."))
        assert timedelta(days=29, hours=23) < datetime.now(UTC) - before < timedelta(days=30, hours=1)
    assert delete.method == "DELETE" and delete.url.params["id"] == "eq.old"
    assert usage.method == "DELETE" and usage.url.path == "/daily_usage"


def test_clean_up_survives_a_db_that_is_down(monkeypatch):
    monkeypatch.setattr(settings, "public_site", True)

    def down(before):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(db, "delete_unopened", down)
    indexer.clean_up()
