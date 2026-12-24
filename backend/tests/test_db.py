import json
import re
import uuid

import httpx
import pytest

from app import db
from app.parser import Node


def mock(monkeypatch, reply) -> list[httpx.Request]:
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(200, json=reply)

    client = httpx.Client(base_url="http://sb/rest/v1", headers={"apikey": "k"}, transport=httpx.MockTransport(handler))
    monkeypatch.setattr(db, "_client", client)
    return seen


NODE = Node("function", "greet", "a.py", 1, 2, "def greet(): ...")


def test_insert_nodes_sends_client_made_uuids_in_order(monkeypatch):
    seen = mock(monkeypatch, [])
    other = Node("class", "Greeter", "a.py", 4, 9, "class Greeter: ...")
    ids = db.insert_nodes("r1", [NODE, other], [[0.5] * 768, [0.6] * 768])
    req = seen[0]
    assert req.method == "POST" and req.url.path == "/rest/v1/nodes"
    rows = json.loads(req.content)
    assert [r["id"] for r in rows] == ids and len(set(ids)) == 2
    assert all(str(uuid.UUID(i)) == i for i in ids)
    assert [r["name"] for r in rows] == ["greet", "Greeter"]
    assert rows[0]["repo_id"] == "r1" and rows[0]["imports"] == [] and len(rows[0]["embedding"]) == 768


def test_insert_nodes_rejects_length_mismatch(monkeypatch):
    seen = mock(monkeypatch, [])
    with pytest.raises(ValueError):
        db.insert_nodes("r1", [NODE], [])
    assert db.insert_nodes("r1", [], []) == []
    assert seen == []


def test_get_node(monkeypatch):
    seen = mock(monkeypatch, [{"id": "n7", "name": "greet"}])
    assert db.get_node("n7")["name"] == "greet"
    assert seen[0].url.params["id"] == "eq.n7"
    assert "embedding" not in seen[0].url.params["select"]


def test_fail_unfinished_leaves_ready_repos_alone(monkeypatch):
    seen = mock(monkeypatch, [])
    db.fail_unfinished("restarted")
    assert seen[0].method == "PATCH" and seen[0].url.params["status"] == "in.(pending,indexing)"
    assert json.loads(seen[0].content) == {"status": "failed", "error": "restarted"}


def test_cache_and_quota_requests(monkeypatch):
    seen = mock(monkeypatch, [{"value": {"answer": "A"}}])
    assert db.get_cached("r1", "ask:abc") == {"answer": "A"}
    db.set_cached("r1", "ask:abc", {"answer": "B"})
    assert seen[0].url.params["key"] == "eq.ask:abc" and seen[0].url.params["repo_id"] == "eq.r1"
    assert seen[1].headers["prefer"] == "resolution=merge-duplicates"  # two visitors may answer the same question at once
    seen = mock(monkeypatch, False)
    assert db.take_quota("site questions", "", 3) is False
    assert json.loads(seen[0].content) == {"p_bucket": "site questions", "p_visitor": "", "p_limit": 3}


def test_node_links_joins_both_ends(monkeypatch):
    seen = mock(monkeypatch, [])
    db.node_links("n7")
    p = seen[0].url.params
    assert p["or"] == "(source_id.eq.n7,target_id.eq.n7)" and "kind" not in p
    assert "source:nodes!source_id" in p["select"] and "target:nodes!target_id" in p["select"]


def test_get_node_missing(monkeypatch):
    mock(monkeypatch, [])
    assert db.get_node("n7") is None


def test_get_nodes_and_edges_touching(monkeypatch):
    seen = mock(monkeypatch, [])
    assert db.get_nodes([]) == [] and db.edges_touching([]) == [] and seen == []
    db.get_nodes(["a", "b"])
    db.edges_touching(["a", "b"])
    assert seen[0].url.params["id"] == "in.(a,b)" and "embedding" not in seen[0].url.params["select"]
    assert seen[1].url.params["or"] == "(source_id.in.(a,b),target_id.in.(a,b))"
    assert "source:nodes!source_id(kind)" in seen[1].url.params["select"]


def test_match_nodes_calls_rpc(monkeypatch):
    seen = mock(monkeypatch, [{"id": "n7", "similarity": 0.9}])
    assert db.match_nodes("r1", [0.1] * 768, k=3) == [{"id": "n7", "similarity": 0.9}]
    assert seen[0].url.path == "/rest/v1/rpc/match_nodes"
    body = json.loads(seen[0].content)
    assert body["match_repo_id"] == "r1" and body["match_count"] == 3


def test_nodes_with_words_quotes_its_patterns(monkeypatch):
    seen = mock(monkeypatch, [])
    db.nodes_with_words("r1", ["want_bytes", "signer.py"])
    p = seen[0].url.params
    assert p["repo_id"] == "eq.r1" and "code" not in p["select"] and "embedding" not in p["select"]
    names = "want_bytes|signer[.]py"
    # PostgREST reads \\ inside quotes as one backslash, so Postgres gets \y, a word boundary.
    assert p["or"] == rf'(name.match."(^|[./])({names})$",code.match."\\y({names})\\y")'


def test_http_errors_raise(monkeypatch):
    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb", transport=httpx.MockTransport(lambda r: httpx.Response(401))))
    with pytest.raises(httpx.HTTPStatusError):
        db.get_repo("r1")


def test_graph_queries_skip_code_and_embedding(monkeypatch):
    seen = mock(monkeypatch, [])
    db.list_nodes("r1", "file")
    db.list_edges("r1", "imports")
    nodes, edges = seen[0].url.params, seen[1].url.params
    assert nodes["kind"] == "eq.file" and "code" not in nodes["select"] and "embedding" not in nodes["select"]
    assert "summary" in nodes["select"]  # hover cards show the cached summary
    assert edges["kind"] == "eq.imports" and edges["repo_id"] == "eq.r1"


def test_details_ask_for_ids_only(monkeypatch):
    seen = mock(monkeypatch, [{"id": "s1"}])
    assert db.details("r1") == {"code": ["s1"], "documented": ["s1"], "decorated": ["s1"], "overloads": ["s1"], "declarations": ["s1"]}
    assert [r.url.params["kind"] for r in seen] == ["eq.section", "in.(function,class)", "in.(function,class)", "eq.function", "eq.class"]
    assert all(r.url.params["select"] == "id" for r in seen)


@pytest.mark.parametrize(("code", "has"), [
    ('def f(a: int) -> dict[str, int]:\n    """Doc."""\n', True),
    ("@app.get('/x')\nasync def f(\n    a,\n):  # note\n    r'doc'\n", True),
    ('class A(Base):\n\n    """Doc."""\n', True),
    ("def f():\n    return 'x'\n", False),
    ('def f():\n    x = 1\n    """not a docstring"""\n', False),
])
def test_docstring_pattern(code, has):
    assert bool(re.search(db.DOCSTRING, code)) is has


def test_graph_queries_page_past_the_row_cap(monkeypatch):
    seen = []
    rows = [{"source_id": str(i), "target_id": "t", "kind": "imports"} for i in range(5)]

    def handler(request: httpx.Request):
        seen.append(request)
        offset, limit = int(request.url.params["offset"]), int(request.url.params["limit"])
        return httpx.Response(200, json=rows[offset : offset + limit])

    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb/rest/v1", transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(db, "PAGE", 2)
    assert db.list_edges("r1", "imports") == rows
    assert [r.url.params["offset"] for r in seen] == ["0", "2", "4"]  # 2 + 2 + 1: the short page ends it
    assert all(r.url.params["order"] == "source_id,target_id" for r in seen)


@pytest.mark.parametrize(("code", "is_overload"), [
    ("@overload\ndef f(a: int) -> int: ...\n", True),
    ("    @staticmethod\n    @t.overload\n    def f(a): ...\n", True),
    ("@overloaded\ndef f(a): ...\n", False),
    ("def f(a):\n    # see\n    @overload\n    def g(): ...\n", False),
])
def test_overload_pattern(code, is_overload):
    assert bool(re.search(db.OVERLOAD, code)) is is_overload


@pytest.mark.parametrize(("code", "is_declaration"), [
    ("export interface Props {\n  a: string\n}", True),
    ("public enum Color { RED }", True),
    ("protocol Drawable {\n}", True),
    ("pub trait Shape {\n}", True),
    ("class Color(str, Enum):\n    RED = 1", True),
    ("class Reader(typing.Protocol):\n    def read(self): ...", True),
    ("export class Signer {\n}", False),
    ("class Signer(Base):\n    pass", False),
    ("class Enumerator:\n    pass", False),
])
def test_declaration_pattern(code, is_declaration):  # Python's re reads it as Postgres does here
    assert bool(re.search(db.DECLARATION, code)) is is_declaration
