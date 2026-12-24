import json
from collections import defaultdict, deque

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main

ID = "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def api(monkeypatch):
    calls = {"tasks": [], "deleted": [], "created": []}
    state = {"existing": None}
    monkeypatch.setattr(main.indexer, "enqueue", lambda rid, url: calls["tasks"].append((rid, url)))
    monkeypatch.setattr(main.db, "find_repo", lambda url: state["existing"])
    monkeypatch.setattr(main.db, "delete_repo", lambda rid: calls["deleted"].append(rid))
    calls["opened"] = []
    monkeypatch.setattr(main.db, "touch_repo", calls["opened"].append)

    def create(url, owner, name):
        calls["created"].append(url)
        return {"id": ID, "url": url, "owner": owner, "name": name, "status": "pending"}

    monkeypatch.setattr(main.db, "create_repo", create)
    # Fresh limiter and cache per test.
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    cache = calls["cache"] = {}
    monkeypatch.setattr(main.db, "get_cached", lambda rid, key: cache.get((rid, key)))
    monkeypatch.setattr(main.db, "set_cached", lambda rid, key, value: cache.update({(rid, key): value}))
    return TestClient(main.app), calls, state


def test_bad_url_is_400(api):
    client, calls, _ = api
    assert client.post("/repos", json={"url": "https://gitlab.com/a/b"}).status_code == 400
    assert calls["created"] == []


def test_new_repo_starts_indexing(api):
    client, calls, _ = api
    r = client.post("/repos", json={"url": "github.com/o/r.git"})
    assert r.status_code == 202 and r.json()["status"] == "pending"
    assert calls["tasks"] == [(ID, "https://github.com/o/r")]


def test_one_folder_of_a_repo_is_its_own_city(api):
    client, calls, _ = api
    client.post("/repos", json={"url": "https://github.com/o/r/tree/HEAD/src/app"})
    assert calls["tasks"] == [(ID, "https://github.com/o/r/tree/HEAD/src/app")]


def test_existing_repo_is_returned_not_reindexed(api):
    client, calls, state = api
    state["existing"] = {"id": "old", "status": "ready"}
    assert client.post("/repos", json={"url": "https://github.com/o/r"}).json()["id"] == "old"
    assert calls["tasks"] == [] and calls["created"] == []
    assert calls["opened"] == ["old"]  # so the clean-up keeps it


def test_a_shared_link_opens_a_city_but_never_builds_one(api, monkeypatch):
    client, calls, state = api
    monkeypatch.setattr(main, "INDEX_LIMIT", (0, 3600))  # not even counted
    link = {"url": "https://github.com/o/r", "build": False}
    for existing in (None, {"id": "old", "status": "failed"}):
        state["existing"] = existing
        r = client.post("/repos", json=link, headers={"X-Gemini-Key": "AIza-visitor-0123456789"})
        assert r.status_code == 404 and r.json()["detail"] == main.NOT_BUILT
    assert calls["created"] == calls["deleted"] == calls["tasks"] == []
    state["existing"] = {"id": "old", "status": "ready"}
    assert client.post("/repos", json=link).json()["id"] == "old"


def test_failed_repo_is_recreated(api):
    client, calls, state = api
    state["existing"] = {"id": "old", "status": "failed"}
    assert client.post("/repos", json={"url": "https://github.com/o/r"}).json()["id"] == ID
    assert calls["deleted"] == ["old"] and len(calls["tasks"]) == 1


def test_a_repo_added_twice_at_once_is_indexed_once(api, monkeypatch):
    client, calls, state = api
    theirs = {"id": ID, "url": "https://github.com/octo/hello", "status": "pending"}

    def taken(url, owner, name):
        state["existing"] = theirs  # the other request's row, there now
        req = httpx.Request("POST", "http://localhost/rest/v1/repos")
        raise httpx.HTTPStatusError("409", request=req, response=httpx.Response(409, request=req))

    monkeypatch.setattr(main.db, "create_repo", taken)
    r = client.post("/repos", json={"url": "https://github.com/octo/hello"})
    assert r.status_code == 202 and r.json() == theirs and calls["tasks"] == []


def test_get_repo(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"} if rid == ID else None)
    assert client.get(f"/repos/{ID}").json()["status"] == "ready"
    assert client.get("/repos/22222222-2222-2222-2222-222222222222").status_code == 404
    assert client.get("/repos/not-a-uuid").status_code == 422


def test_events_stream_stages_until_ready(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "indexing", "error": None})
    stages = iter([{"stage": "embedding", "done": 0, "total": 9}, {"stage": "embedding", "done": 0, "total": 9}, {"stage": "ready"}])
    monkeypatch.setitem(main.indexer.PROGRESS, ID, {"stage": "fetching"})

    async def tick(_):  # each poll: the indexer moves on (one repeat, which must not be re-sent)
        main.indexer.PROGRESS[ID] = next(stages)

    monkeypatch.setattr(main.asyncio, "sleep", tick)
    r = client.get(f"/repos/{ID}/events")
    assert r.headers["content-type"].startswith("text/event-stream")
    assert r.text == (
        'data: {"stage": "fetching"}\n\n'
        'data: {"stage": "embedding", "done": 0, "total": 9}\n\n'
        'data: {"stage": "ready"}\n\n'
    )


def test_events_fall_back_to_db_status(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "failed", "error": "boom"})
    assert client.get(f"/repos/{ID}/events").text == 'data: {"stage": "failed", "error": "boom"}\n\n'


def test_events_read_progress_saved_by_another_process(api, monkeypatch):
    client, _, _ = api
    parts = [{"path": "src", "files": 30_000}]
    rows = iter([
        {"id": ID, "status": "indexing", "error": None, "progress": None},  # the 404 check
        {"id": ID, "status": "indexing", "error": None, "progress": {"stage": "embedding", "done": 20, "total": 80}},
        {"id": ID, "status": "failed", "error": "Too big", "progress": {"stage": "failed", "error": "Too big", "parts": parts}},
    ])
    monkeypatch.setattr(main.db, "get_repo", lambda rid: next(rows))

    async def tick(_): ...

    monkeypatch.setattr(main.asyncio, "sleep", tick)
    events = [json.loads(line.removeprefix("data: ")) for line in client.get(f"/repos/{ID}/events").text.split("\n\n") if line]
    assert events == [{"stage": "embedding", "done": 20, "total": 80}, {"stage": "failed", "error": "Too big", "parts": parts}]


def test_ask(api, monkeypatch):
    client, _, _ = api
    status = {"value": "ready"}
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": status["value"]})
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: {"answer": f"{rid}:{q}", "sources": []})
    assert client.post(f"/repos/{ID}/ask", json={"question": "why?"}).json()["answer"] == f"{ID}:why?"
    assert client.post(f"/repos/{ID}/ask", json={"question": ""}).status_code == 422
    status["value"] = "indexing"
    assert client.post(f"/repos/{ID}/ask", json={"question": "why?"}).status_code == 409


def test_identical_questions_are_cached_and_skip_the_limit(api, monkeypatch):
    client, _, _ = api
    asked = []
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: asked.append(q) or {"answer": "A", "sources": [], "node_ids": []})
    monkeypatch.setattr(main, "ASK_LIMIT", (1, 60))
    for q in ("How does X work?", "  how does x   WORK? "):
        assert client.post(f"/repos/{ID}/ask", json={"question": q}).json()["answer"] == "A"
    assert asked == ["How does X work?"]  # second one came from the cache, and the limit of 1 wasn't hit
    r = client.post(f"/repos/{ID}/ask", json={"question": "Something else?"})
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_looking_for_a_saved_answer_never_asks(api, monkeypatch):
    client, _, _ = api
    asked = []
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: asked.append(q) or {"answer": "A"})
    monkeypatch.setattr(main, "ASK_LIMIT", (1, 60))

    def saved(**more):
        return client.post(f"/repos/{ID}/saved-answer", json={"question": "how does X  work?"} | more)

    assert saved().status_code == 200 and saved().json() is None
    assert asked == []
    client.post(f"/repos/{ID}/ask", json={"question": "How does X work?"})  # looking hasn't used up the limit of 1
    assert saved().json() == {"answer": "A"} and saved(dev=True).json()["stats"]["from_cache"] is True
    assert saved(node_id=ID).json() is None  # about one piece of code: another question
    assert asked == ["How does X work?"]


def test_a_question_about_what_is_in_view_gets_that_node_and_its_own_cached_answer(api, monkeypatch):
    client, _, _ = api
    signer, other, elsewhere = (f"{i}" * 8 + "-1111-1111-1111-111111111111" for i in "234")
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    monkeypatch.setattr(main.db, "get_node", lambda n: {"id": n, "repo_id": ID if n != elsewhere else "another repo"})
    asked = []
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: asked.append(viewed and viewed["id"]) or {"answer": f"{len(asked)}"})

    def ask(**about):
        return client.post(f"/repos/{ID}/ask", json={"question": "What does this do?"} | about)

    replies = [ask(node_id=signer), ask(node_id=other), ask(), ask(node_id=signer), ask(node_id=None)]
    assert asked == [signer, other, None]  # the last two came from the cache
    assert [r.json()["answer"] for r in replies] == ["1", "2", "3", "1", "3"]
    assert ask(node_id=elsewhere).status_code == 404 and ask(node_id="signer.py").status_code == 422
    assert len(asked) == 3


def test_failed_answers_are_not_cached(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})

    def down(rid, q, viewed):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.retrieval, "answer", down)
    assert client.post(f"/repos/{ID}/ask", json={"question": "q"}).status_code == 503
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: {"answer": "ok", "sources": [], "node_ids": []})
    assert client.post(f"/repos/{ID}/ask", json={"question": "q"}).json()["answer"] == "ok"


def test_index_rate_limit_counts_new_repos_only(api, monkeypatch):
    client, calls, state = api
    monkeypatch.setattr(main, "INDEX_LIMIT", (1, 3600))
    assert client.post("/repos", json={"url": "https://github.com/o/a"}).status_code == 202
    state["existing"] = {"id": "old", "status": "ready"}
    assert client.post("/repos", json={"url": "https://github.com/o/a"}).status_code == 202  # known repo: free
    state["existing"] = None
    assert client.post("/repos", json={"url": "https://github.com/o/b"}).status_code == 429
    assert len(calls["tasks"]) == 1


def test_ask_provider_failure_is_clear_503(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})

    def overloaded(rid, q, viewed):
        req = httpx.Request("POST", "https://llm.test")
        raise httpx.HTTPStatusError("503", request=req, response=httpx.Response(503, request=req))

    monkeypatch.setattr(main.retrieval, "answer", overloaded)
    r = client.post(f"/repos/{ID}/ask", json={"question": "why?"})
    assert r.status_code == 503 and "Try again" in r.json()["detail"]

    def unreachable(rid, q, viewed):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.retrieval, "answer", unreachable)
    r = client.post(f"/repos/{ID}/ask", json={"question": "why?"})
    assert r.status_code == 503 and "Can't reach" in r.json()["detail"]


def test_graph(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    monkeypatch.setattr(main.db, "list_nodes", lambda rid, kind: [{"id": "f1", "kind": kind}])
    monkeypatch.setattr(main.db, "list_edges", lambda rid, kind: [{"source_id": "f1", "target_id": "f2", "kind": kind}])
    r = client.get(f"/repos/{ID}/graph?level=file")
    assert r.json() == {
        "nodes": [{"id": "f1", "kind": "skill"}, {"id": "f1", "kind": "file"}],
        "edges": [  # code imports, doc links, skills' uses
            {"source_id": "f1", "target_id": "f2", "kind": "imports"},
            {"source_id": "f1", "target_id": "f2", "kind": "links"},
            {"source_id": "f1", "target_id": "f2", "kind": "uses"},
        ],
    }
    functions = client.get(f"/repos/{ID}/graph?level=function").json()
    assert [n["kind"] for n in functions["nodes"]] == ["route", "function"]  # routes first, so they lead the layout
    assert [e["kind"] for e in functions["edges"]] == ["handles", "calls"]
    assert client.get(f"/repos/{ID}/graph?level=class").status_code == 422
    # A class shows among the functions only if a route leads to it.
    monkeypatch.setattr(main.db, "list_nodes", lambda rid, kind: [{"id": "f2", "kind": kind}, {"id": "f3", "kind": kind}] if kind == "class" else [])
    assert client.get(f"/repos/{ID}/graph?level=function").json()["nodes"] == [{"id": "f2", "kind": "class"}]


def test_node_summary(api, monkeypatch):
    client, _, _ = api
    nid = "33333333-1111-1111-1111-111111111111"
    monkeypatch.setattr(main.db, "get_node", lambda n: {"id": n, "repo_id": ID} if n == nid else None)
    monkeypatch.setattr(main.summaries, "summarize", lambda node, before_ai: f"About {node['id']}")
    assert client.get(f"/repos/{ID}/nodes/{nid}/summary").json() == {"summary": f"About {nid}"}
    assert client.get(f"/repos/{ID}/nodes/{ID}/summary").status_code == 404

    def busy(node, before_ai):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.summaries, "summarize", busy)
    assert client.get(f"/repos/{ID}/nodes/{nid}/summary").status_code == 503


def test_read_node_splits_links(api, monkeypatch):
    client, _, _ = api
    n1, n2, n3 = (f"{i}" * 8 + "-1111-1111-1111-111111111111" for i in (3, 4, 5))
    node = {"id": n1, "repo_id": ID, "kind": "file", "name": "a.py", "path": "a.py", "code": "import b"}
    monkeypatch.setattr(main.db, "get_node", lambda nid: dict(node) if nid == n1 else None)
    a, b, c = ({"id": i, "kind": "file", "name": p, "path": p} for i, p in ((n1, "a.py"), (n2, "b.py"), (n3, "c.py")))
    monkeypatch.setattr(main.db, "node_links", lambda nid: [
        {"kind": "imports", "source": a, "target": b},
        {"kind": "imports", "source": c, "target": a},
    ])
    r = client.get(f"/repos/{ID}/nodes/{n1}").json()
    assert [x["path"] for x in r["out"]] == ["b.py"] and [x["path"] for x in r["in"]] == ["c.py"]
    assert r["out"][0]["edge"] == "imports" and r["code"] == "import b"
    assert client.get(f"/repos/{ID}/nodes/{n2}").status_code == 404
    other_repo = "22222222-2222-2222-2222-222222222222"
    assert client.get(f"/repos/{other_repo}/nodes/{n1}").status_code == 404


def test_node_impact(api, monkeypatch):
    client, _, _ = api
    nid = "33333333-1111-1111-1111-111111111111"
    monkeypatch.setattr(main.db, "get_node", lambda n: {"id": n, "repo_id": ID} if n == nid else None)
    seen = {}

    def for_node(repo_id, node_id, hops):
        seen["args"] = (repo_id, node_id, hops)
        return {"node_id": node_id, "affected": []}

    monkeypatch.setattr(main.impact, "for_node", for_node)
    assert client.get(f"/repos/{ID}/nodes/{nid}/impact").json() == {"node_id": nid, "affected": []}
    assert seen["args"] == (ID, nid, main.impact.MAX_HOPS)
    client.get(f"/repos/{ID}/nodes/{nid}/impact?hops=2")
    assert seen["args"][2] == 2
    assert client.get(f"/repos/{ID}/nodes/{nid}/impact?hops=9").status_code == 422
    assert client.get(f"/repos/{ID}/nodes/{ID}/impact").status_code == 404


def test_node_impact_explain_adds_reasons(api, monkeypatch):
    client, _, _ = api
    nid = "33333333-1111-1111-1111-111111111111"
    monkeypatch.setattr(main.db, "get_node", lambda n: {"id": n, "repo_id": ID} if n == nid else None)
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    affected = [{"id": "g", "hops": 1}, {"id": "h", "hops": 2}]
    monkeypatch.setattr(main.impact, "for_node", lambda r, n, h: {"node_id": n, "affected": [dict(a) for a in affected]})
    monkeypatch.setattr(main.impact, "explain", lambda node, aff: {"g": "Calls it."})
    r = client.get(f"/repos/{ID}/nodes/{nid}/impact?explain=true").json()
    assert [a.get("reason") for a in r["affected"]] == ["Calls it.", None]
    assert "reason" not in client.get(f"/repos/{ID}/nodes/{nid}/impact").json()["affected"][0]

    def busy(node, aff):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.impact, "explain", busy)
    assert client.get(f"/repos/{ID}/nodes/{nid}/impact?explain=true").status_code == 503


def test_tour_is_built_once_and_cached(api, monkeypatch):
    client, _, _ = api
    status = {"value": "indexing"}
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": status["value"]})
    assert client.get(f"/repos/{ID}/tour").status_code == 409
    status["value"] = "ready"
    files = [{"id": "f1", "path": "pkg/__init__.py", "start_line": 1}, {"id": "f2", "path": "pkg/core.py", "start_line": 1}]
    monkeypatch.setattr(main.db, "list_nodes", lambda rid, kind: files)
    monkeypatch.setattr(main.db, "list_edges", lambda rid, kind: [{"source_id": "f1", "target_id": "f2", "kind": "imports"}])
    monkeypatch.setattr(main.db, "get_nodes", lambda ids: [{"id": i, "code": f"# {i}"} for i in ids])
    calls = []
    monkeypatch.setattr(main.tour, "blurbs", lambda stops: calls.append(stops) or {"f1": "The API."})
    r = client.get(f"/repos/{ID}/tour").json()
    assert r == {"stops": [
        {"node_id": "f1", "file_path": "pkg/__init__.py", "start_line": 1, "blurb": "The API."},
        {"node_id": "f2", "file_path": "pkg/core.py", "start_line": 1, "blurb": None},
    ]}
    assert calls[0][1]["code"] == "# f2"
    assert client.get(f"/repos/{ID}/tour").json() == r and len(calls) == 1  # cached: no second LLM call


def test_tour_provider_failure_is_503_and_not_cached(api, monkeypatch):
    client, calls, _ = api
    cached = calls["cache"]
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    monkeypatch.setattr(main.db, "list_nodes", lambda rid, kind: [{"id": "f1", "path": "a.py", "start_line": 1}])
    monkeypatch.setattr(main.db, "list_edges", lambda rid, kind: [])
    monkeypatch.setattr(main.db, "get_nodes", lambda ids: [{"id": "f1", "code": ""}])

    def busy(stops):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(main.tour, "blurbs", busy)
    assert client.get(f"/repos/{ID}/tour").status_code == 503
    assert cached == {}


def test_hotspots_are_cached_and_failures_are_503(api, monkeypatch):
    client, fixture_calls, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "url": "u", "owner": "o", "name": "r", "status": "ready"})
    calls = []
    out = {"commits": 2, "since": "a", "until": "b", "files": {"x.py": 2}}
    monkeypatch.setattr(main.github, "recent_changes", lambda owner, name: calls.append((owner, name)) or out)
    assert client.get(f"/repos/{ID}/hotspots").json() == out
    assert client.get(f"/repos/{ID}/hotspots").json() == out and calls == [("o", "r")]

    def limited(owner, name):
        req = httpx.Request("GET", "https://api.github.com")
        raise httpx.HTTPStatusError("403", request=req, response=httpx.Response(403, request=req))

    fixture_calls["cache"].clear()
    monkeypatch.setattr(main.github, "recent_changes", limited)
    r = client.get(f"/repos/{ID}/hotspots")
    assert r.status_code == 503 and "GitHub" in r.json()["detail"]

    def used_up(owner, name):
        raise main.github.RateLimited(main.github.time.time() + 600)

    monkeypatch.setattr(main.github, "recent_changes", used_up)
    r = client.get(f"/repos/{ID}/hotspots")
    assert r.status_code == 503 and "limit for Ariadne is used up. Try again in 10 minutes" in r.json()["detail"]


def test_uncached_hotspots_are_rate_limited(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "url": "u", "owner": "o", "name": "r", "status": "ready"})
    monkeypatch.setattr(main, "HOTSPOTS_LIMIT", (1, 3600))

    def busy(owner, name):
        raise ValueError("busy")

    monkeypatch.setattr(main.github, "recent_changes", busy)
    assert client.get(f"/repos/{ID}/hotspots").status_code == 503
    assert client.get(f"/repos/{ID}/hotspots").status_code == 429


def test_map_builds_from_nodes_and_edges(api, monkeypatch):
    client, _, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    asked = []
    monkeypatch.setattr(main.db, "list_nodes", lambda rid, kind: asked.append(kind) or [])
    monkeypatch.setattr(main.db, "list_edges", lambda rid, kind: asked.append(kind) or [])
    monkeypatch.setattr(main.db, "details", lambda rid: {"code": ["s1"]})
    out = client.get(f"/repos/{ID}/map").json()
    assert out == {"files": [], "routes": [], "code": ["s1"], "imports": [], "calls": [], "inherits": [], "links": [], "embeds": []}
    assert asked == ["section", "file", "class", "function", "contains", "imports", "calls", "inherits", "links", "embeds", "route", "handles"]


STREAM = {"Accept": "text/event-stream"}


def events(r) -> list[tuple[str, dict]]:
    """A server-sent event response -> [(event, data)]."""
    out = []
    for block in r.text.split("\n\n"):
        if block:
            name, data = block.split("\n")
            out.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out


@pytest.fixture
def streaming(api, monkeypatch):
    """A ready repo whose answers stream in the pieces in `pieces` (an exception in it is raised at that point)."""
    client, calls, _ = api
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready"})
    nodes = [{"id": f"n{i}", "kind": "function", "name": f"f{i}", "path": "a.py", "start_line": i, "end_line": i} for i in (1, 2)]
    state = {"pieces": ["Starts in [2], ", "ends in [1]."], "streams": 0}
    monkeypatch.setattr(main.retrieval, "prepare", lambda rid, q, viewed: main.retrieval.Asked(f"prompt {q}", nodes, nodes))

    def stream(asked):
        state["streams"] += 1
        for p in state["pieces"]:
            if isinstance(p, Exception):
                raise p
            yield p

    monkeypatch.setattr(main.retrieval, "stream", stream)
    return client, calls, state


def test_an_answer_streams_as_deltas_then_done_with_the_thread(streaming):
    client, calls, _ = streaming
    r = client.post(f"/repos/{ID}/ask", json={"question": "How?"}, headers=STREAM)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    got = events(r)
    assert got[:2] == [("delta", {"text": "Starts in [2], "}), ("delta", {"text": "ends in [1]."})]
    name, done = got[2]
    assert name == "done" and len(got) == 3
    assert done["answer"] == "Starts in [1], ends in [2]." and done["node_ids"] == ["n2", "n1"]  # renumbered, as the JSON route does
    assert list(calls["cache"].values()) == [done]


def test_a_cached_answer_is_one_delta_and_done_without_the_llm(streaming, monkeypatch):
    client, _, state = streaming
    monkeypatch.setattr(main, "ASK_LIMIT", (1, 60))
    first = events(client.post(f"/repos/{ID}/ask", json={"question": "How?"}, headers=STREAM))
    again = events(client.post(f"/repos/{ID}/ask", json={"question": "  how? "}, headers=STREAM))
    assert state["streams"] == 1  # and the limit of 1 wasn't hit
    assert again == [("delta", {"text": first[-1][1]["answer"]}), first[-1]]
    assert client.post(f"/repos/{ID}/ask", json={"question": "how?"}).json() == first[-1][1]  # the JSON route shares the cache


def test_what_an_answer_took_is_logged_and_sent_only_when_asked_for(streaming, monkeypatch, caplog):
    client, calls, _ = streaming
    caplog.set_level("INFO", logger="uvicorn.error")
    spent = {"embedding_ms": 200, "search_ms": 90, "input_tokens": 900}
    asked = main.retrieval.Asked("prompt", [], [], spent)
    monkeypatch.setattr(main.retrieval, "prepare", lambda rid, q, viewed: asked)

    def ask(question, headers=STREAM, **dev):
        return client.post(f"/repos/{ID}/ask", json={"question": question} | dev, headers=headers | {"X-Gemini-Key": "AIza-visitor-key"})

    stats = events(ask("Where is the zebra?", dev=True))[-1][1]["stats"]
    assert stats == spent | {"from_cache": False, "total_ms": stats["total_ms"]}
    again = events(ask("Where is the zebra?", dev=True))[-1][1]["stats"]
    assert set(again) == {"from_cache", "total_ms"} and again["from_cache"] is True  # not what the first one took
    monkeypatch.setattr(main.retrieval, "answer", lambda rid, q, viewed: {"answer": "A", "stats": dict(spent)})
    assert ask("Is it a zebra?", {}, dev=True).json()["stats"]["embedding_ms"] == 200
    assert "stats" not in ask("A zebra?", {}).json()
    assert "stats" not in events(ask("Where is the zebra?"))[-1][1]
    assert all("stats" not in cached for cached in calls["cache"].values())

    lines = [r.getMessage() for r in caplog.records if r.name == "uvicorn.error"]
    assert len(lines) == 5 and lines[0] == f"Answer: {json.dumps(stats)}"  # logged each time, asked for or not
    assert "zebra" not in caplog.text and "AIza" not in caplog.text


def test_limits_refuse_before_streaming_starts(streaming, monkeypatch):
    client, _, state = streaming
    monkeypatch.setattr(main, "ASK_LIMIT", (1, 60))
    client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM)
    r = client.post(f"/repos/{ID}/ask", json={"question": "b?"}, headers=STREAM)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0 and "detail" in r.json()
    assert client.post(f"/repos/{ID}/ask", json={"question": "x" * 501}, headers=STREAM).status_code == 422
    assert state["streams"] == 1


def test_the_free_question_quota_refuses_before_streaming_starts(streaming, monkeypatch):
    client, _, state = streaming
    monkeypatch.setattr(main.settings, "public_site", True)
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "status": "ready", "is_example": True})
    monkeypatch.setattr(main.db, "take_quota", lambda kind, who, limit: kind != "visitor questions")
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM)
    assert (r.status_code, r.json()["detail"]) == (429, main.FREE_QUESTIONS_USED)
    monkeypatch.setattr(main.db, "take_quota", lambda kind, who, limit: kind != "site questions")
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM)
    assert (r.status_code, r.json()["detail"]) == (429, main.SHARED_USED_UP)
    assert state["streams"] == 0


def test_a_failure_before_the_first_piece_is_the_json_routes_error(streaming):
    client, calls, state = streaming
    state["pieces"] = [httpx.ConnectError("refused")]
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM)
    assert r.status_code == 503 and "Can't reach" in r.json()["detail"]
    state["pieces"] = []
    r = client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM)
    assert (r.status_code, r.json()["detail"]) == (503, main.NO_ANSWER)
    assert calls["cache"] == {}


def test_a_reply_that_breaks_off_ends_in_an_error_and_is_not_cached(streaming):
    client, calls, state = streaming
    state["pieces"] = ["Half an ", httpx.ReadError("gone")]
    got = events(client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM))
    assert got[0] == ("delta", {"text": "Half an "})
    assert got[1][0] == "error" and "Can't reach" in got[1][1]["detail"] and len(got) == 2
    assert calls["cache"] == {}
    state["pieces"] = ["Whole."]
    assert events(client.post(f"/repos/{ID}/ask", json={"question": "a?"}, headers=STREAM))[-1][0] == "done"
