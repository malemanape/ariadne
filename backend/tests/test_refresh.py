"""Refresh (10.2): only what changed is embedded, and the old city stays until the new one is complete."""

import json
from collections import defaultdict, deque
from contextvars import copy_context
from queue import SimpleQueue

import httpx
import pytest
from fastapi.testclient import TestClient

from app import db, indexer, main
from app.config import settings

ID = "11111111-1111-1111-1111-111111111111"
URL = "https://github.com/o/r"
# Ten files: util.py, eight that call it, and a doc that names it.
FILES = {
    "util.py": "def helper():\n    return 1\n",
    **{f"m{i}.py": f"from util import helper\n\ndef run{i}():\n    return helper()\n" for i in range(8)},
    "README.md": "# Hello\nSee [util](util.py).\n\n## Use\n`helper()`\n",
}


@pytest.fixture
def city(monkeypatch):
    """An indexed repo at commit c1 in a fake database; `github` is what GitHub has now, `embedded` every text sent."""
    state = {
        "repo": {"id": ID, "url": URL, "owner": "o", "name": "r", "status": "ready", "commit_sha": None},
        "github": ("c1", dict(FILES)), "nodes": [], "edges": [], "embedded": [], "statuses": [], "swaps": 0,
    }
    ids = iter(range(10_000))

    def embed(texts):
        state["embedded"] += texts
        return [[0.1]] * len(texts)

    def insert_nodes(repo_id, nodes, embeddings):
        rows = [vars(n) | {"id": f"n{next(ids)}", "repo_id": repo_id} for n in nodes]
        state["nodes"] += rows
        return [r["id"] for r in rows]

    def mine():
        return [n for n in state["nodes"] if n["repo_id"] == ID]

    def finish_refresh(repo_id, staging_id, commit, drop, edges):  # what migrations/012_refresh.sql does
        state["nodes"] = [n | {"repo_id": ID} for n in state["nodes"] if n["id"] not in drop]
        state["edges"] = edges
        state["repo"]["commit_sha"] = commit
        state["swaps"] += 1

    def drop_staging():
        state["nodes"] = mine()

    monkeypatch.setattr(indexer, "PROGRESS", {})
    monkeypatch.setattr(indexer, "embed", embed)
    monkeypatch.setattr(indexer, "latest_commit", lambda owner, repo: state["github"][0])
    monkeypatch.setattr(indexer, "fetch_repo", lambda url, commit=None, have=None: state["github"])
    fakes = {
        "get_repo": lambda rid: state["repo"], "insert_nodes": insert_nodes, "set_progress": lambda rid, p: None,
        "set_status": lambda rid, status, error=None: state["statuses"].append(status),
        "set_commit": lambda rid, commit: state["repo"].update(commit_sha=commit),
        "insert_edges": lambda rid, edges: state["edges"].extend(edges),
        "file_sources": lambda rid: {n["path"]: n["code"] for n in mine() if n["kind"] == "file"},
        "node_places": lambda rid: mine(),
        "create_staging": lambda repo: "staging", "drop_staging": drop_staging, "finish_refresh": finish_refresh,
    }
    for name, fake in fakes.items():
        monkeypatch.setattr(db, name, fake)
    indexer.index_repo(ID, URL)
    state["embedded"].clear()
    state["statuses"].clear()
    return state


def names(city) -> dict[str, str]:
    return {f"{n['kind']} {n['path']} {n['name']}": n["id"] for n in city["nodes"]}


def edges(city) -> set:
    name = {i: n for n, i in names(city).items()}
    return {(name[s], name[t], kind) for s, t, kind in city["edges"]}


def test_one_changed_file_of_ten_is_the_only_one_embedded(city):
    before = names(city)
    changed = "from util import helper\n\ndef run3():\n    return helper() + 1\n\ndef extra():\n    return run3()\n"
    city["github"] = ("c2", FILES | {"m3.py": changed})
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID] == {"stage": "ready", "changed": 1}
    assert sorted(t.split("\n")[0] for t in city["embedded"]) == [
        "file m3.py (m3.py)", "function extra (m3.py)", "function run3 (m3.py)",
    ]
    after = names(city)
    assert after.keys() == before.keys() | {"function m3.py extra"}
    assert {n for n in before if before[n] != after[n]} == {"file m3.py m3.py", "function m3.py run3"}
    assert ("function m3.py extra", "function m3.py run3", "calls") in edges(city)
    assert city["repo"]["commit_sha"] == "c2" and city["statuses"] == []  # it was `ready` all along


def test_deleted_files_go_and_new_ones_come(city):
    files = {p: s for p, s in FILES.items() if p != "util.py"} | {"new.py": "def fresh(): ...\n"}
    city["github"] = ("c2", files)
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID] == {"stage": "ready", "changed": 2}
    assert {n["path"] for n in city["nodes"]} == set(files)
    assert [t.split("\n")[0] for t in city["embedded"]] == ["file new.py (new.py)", "function fresh (new.py)"]
    assert not [e for e in edges(city) if e[2] in ("imports", "calls", "links")]  # they all led to util.py


def test_a_refreshed_city_is_the_same_as_a_new_one(city):
    files = FILES | {"util.py": "def helper():\n    return 2\n", "a.py": "import m1\n", "skill/SKILL.md": "---\nname: Hello\n---\n# Hello\n## Sub\n"}
    city["github"] = ("c2", files)
    indexer.refresh_repo(ID)
    refreshed = names(city).keys(), edges(city)
    city.update(nodes=[], edges=[])
    indexer.index_repo(ID, URL)
    assert refreshed == (names(city).keys(), edges(city))


def test_a_changed_mount_renames_the_routes_of_the_file_it_leads_to(city):
    urls = "from django.urls import include, path\nurlpatterns = [path('%s/', include('blog.urls'))]\n"
    files = FILES | {
        "blog/urls.py": "from django.urls import path\nfrom . import views\nurlpatterns = [path('new/', views.new)]\n",
        "blog/views.py": "def new(request): ...\n",
    }
    for commit, prefix in ("c2", "blog"), ("c3", "news"):
        city["github"] = (commit, files | {"urls.py": urls % prefix})
        city["embedded"].clear()
        indexer.refresh_repo(ID)
        route = f"route blog/urls.py ANY /{prefix}/new/"
        assert [n for n in names(city) if n.startswith("route")] == [route]
        assert (route, "function blog/views.py new", "handles") in edges(city)
    # blog/urls.py itself didn't change, but its route did.
    assert indexer.PROGRESS[ID] == {"stage": "ready", "changed": 2}
    assert not any("views.py" in t.split("\n")[0] for t in city["embedded"])


def test_nothing_is_done_when_the_commit_is_the_same(city):
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID] == {"stage": "ready", "changed": 0}
    assert city["embedded"] == [] and city["swaps"] == 0


def test_a_city_from_before_commits_were_kept_is_compared_file_by_file(city):
    city["repo"]["commit_sha"] = None
    # Indexed by an older parser: no sections.
    city["nodes"] = [n for n in city["nodes"] if n["kind"] != "section"]
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID] == {"stage": "ready", "changed": 1}
    assert {t.split("(")[1].split(")")[0] for t in city["embedded"]} == {"README.md"}
    assert city["repo"]["commit_sha"] == "c1"


@pytest.mark.parametrize("fails", ["fetch", "embed", "swap"])
def test_a_refresh_that_fails_leaves_the_old_city(city, monkeypatch, fails):
    before = json.dumps([city["nodes"], city["edges"]])
    city["github"] = ("c2", {"m3.py": "def other(): ...\n"})

    def down(*args, **kwargs):
        if fails == "swap":
            assert any(n["repo_id"] == "staging" for n in city["nodes"])
        raise httpx.ConnectError("refused")

    target = {"fetch": (indexer, "fetch_repo"), "embed": (indexer, "embed"), "swap": (db, "finish_refresh")}[fails]
    monkeypatch.setattr(*target, down)
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID]["stage"] == "failed" and "Try again" in indexer.PROGRESS[ID]["error"]
    assert json.dumps([city["nodes"], city["edges"]]) == before  # nothing left in staging either
    assert city["repo"]["commit_sha"] == "c1" and city["statuses"] == []


def test_a_repo_with_nothing_left_to_read_keeps_its_city(city):
    city["github"] = ("c2", {})
    indexer.refresh_repo(ID)
    assert indexer.PROGRESS[ID] == {"stage": "failed", "error": indexer.NOTHING_TO_READ}
    assert len({n["path"] for n in city["nodes"]}) == 10


@pytest.fixture
def api(monkeypatch):
    repo = {"id": ID, "status": "ready", "commit_sha": "c1"}
    monkeypatch.setattr(db, "get_repo", lambda rid: repo)
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    monkeypatch.setattr(indexer, "PROGRESS", {})
    queued = []
    monkeypatch.setattr(indexer, "_jobs", type("Queue", (), {"put": lambda self, job: queued.append(job[1:])})())
    return TestClient(main.app), repo, queued


def test_refresh_is_queued_once_and_followed_on_events(api, monkeypatch):
    client, _, queued = api
    monkeypatch.setattr(main, "INDEX_LIMIT", (1, 3600))
    indexer.PROGRESS[ID] = {"stage": "ready"}  # from when it was built
    assert client.post(f"/repos/{ID}/refresh").status_code == 202
    assert indexer.PROGRESS[ID] == {"stage": "pending"}
    assert client.post(f"/repos/{ID}/refresh").status_code == 202  # joins the one that is waiting, for free
    assert queued == [(ID, None)]

    async def tick(_):
        indexer.PROGRESS[ID] = {"stage": "ready", "changed": 3}

    monkeypatch.setattr(main.asyncio, "sleep", tick)
    assert client.get(f"/repos/{ID}/events").text == 'data: {"stage": "pending"}\n\ndata: {"stage": "ready", "changed": 3}\n\n'
    r = client.post(f"/repos/{ID}/refresh")  # the same limit as building
    assert r.status_code == 429 and len(queued) == 1


def test_refresh_needs_a_key_on_the_public_site(api, monkeypatch):
    client, _, queued = api
    monkeypatch.setattr(settings, "public_site", True)
    r = client.post(f"/repos/{ID}/refresh")
    assert r.status_code == 403 and "Gemini key" in r.json()["detail"] and queued == []
    assert client.post(f"/repos/{ID}/refresh", headers={"X-Gemini-Key": "AIza-visitor_0123456789"}).status_code == 202


def test_refresh_needs_a_finished_city_and_the_migration(api):
    client, repo, queued = api
    repo["status"] = "indexing"
    assert client.post(f"/repos/{ID}/refresh").status_code == 409
    repo["status"] = "ready"
    del repo["commit_sha"]  # a database without 012
    r = client.post(f"/repos/{ID}/refresh")
    assert r.status_code == 503 and r.json()["detail"] == main.NO_REFRESH
    assert queued == []


def test_the_worker_refreshes_when_a_job_has_no_url(monkeypatch):
    done = []
    monkeypatch.setattr(indexer, "index_repo", lambda rid, url: done.append(("index", rid, url)))
    monkeypatch.setattr(indexer, "refresh_repo", lambda rid: done.append(("refresh", rid)))

    jobs = SimpleQueue()
    jobs.put((copy_context(), "a", "u"))
    jobs.put((copy_context(), "b", None))
    jobs.put(())  # not a job: ends the worker's endless loop
    with pytest.raises(ValueError, match="unpack"):
        indexer._work(jobs)
    assert done == [("index", "a", "u"), ("refresh", "b")]


def test_the_swap_is_one_database_call(monkeypatch):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(204)

    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb/rest/v1", transport=httpx.MockTransport(handler)))
    db.finish_refresh("r1", None, "c2", ["n1"], [("a", "b", "calls")])
    db.drop_staging()
    assert seen[0].url.path == "/rest/v1/rpc/finish_refresh"
    assert json.loads(seen[0].content) == {
        "p_repo_id": "r1", "p_staging_id": None, "p_commit": "c2", "p_drop": ["n1"],
        "p_edges": [{"source_id": "a", "target_id": "b", "kind": "calls"}],
    }
    assert seen[1].method == "DELETE" and seen[1].url.params["url"] == "like.refresh:*"  # never a real city
