import asyncio
import os
import sys
from pathlib import Path

import httpx
import pytest
from mcp import Client, StdioServerParameters

from app import db, impact, mcp_server, retrieval

TOOLS = {"list_repos", "search", "read_node", "callers_and_callees", "blast_radius"}
REPO = {"id": "00000000-0000-0000-0000-00000000000a", "url": "https://github.com/o/r"}
BUILDING = "00000000-0000-0000-0000-00000000000b"
MISSING = "00000000-0000-0000-0000-00000000000c"


def node(number, kind, name, code="..."):
    return {
        "id": f"00000000-0000-0000-0000-{number:012}", "repo_id": REPO["id"], "kind": kind, "name": name,
        "path": "signer.py", "start_line": number, "end_line": number + 5, "code": code,
    }


FILE = node(1, "file", "signer.py", "x" * (mcp_server.MAX_CODE_CHARS + 1))
SIGN, HELPER, VIEW = node(2, "function", "sign", "def sign(): ..."), node(3, "function", "want_bytes"), node(4, "function", "view")
NODES = {n["id"]: n for n in (FILE, SIGN, HELPER, VIEW)}
EDGES = [(FILE, SIGN, "contains"), (SIGN, HELPER, "calls"), (VIEW, SIGN, "calls")]


def database(request: httpx.Request) -> httpx.Response:
    """Just enough of Supabase's REST API. Anything that could write fails the test."""
    path, p = request.url.path.removeprefix("/rest/v1"), request.url.params
    if path == "/rpc/match_nodes":  # a POST, but it only reads
        return httpx.Response(200, json=[n | {"similarity": 0.9} for n in (SIGN, FILE)])
    assert request.method == "GET", f"{request.method} {path}"
    wanted = p.get("id", "").removeprefix("eq.").removeprefix("in.(").removesuffix(")").split(",")
    if path == "/repos":
        if "status" in p:
            assert p["status"] == "eq.ready"
            return httpx.Response(200, json=[REPO])
        repos = [REPO | {"status": "ready"}, {"id": BUILDING, "status": "indexing"}]
        return httpx.Response(200, json=[r for r in repos if r["id"] in wanted])
    if path == "/nodes":
        return httpx.Response(200, json=[HELPER] if "or" in p else [n for i, n in NODES.items() if i in wanted])
    assert path == "/edges"
    if "or" in p:
        return httpx.Response(200, json=[{"source": s, "target": t, "kind": k} for s, t, k in EDGES if SIGN in (s, t)])
    rows = [{"source_id": s["id"], "target_id": t["id"], "kind": k} for s, t, k in EDGES]
    return httpx.Response(200, json=[r for r in rows if p["kind"] == f"eq.{r['kind']}"])


def use(monkeypatch, handler):
    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://localhost/rest/v1", transport=httpx.MockTransport(handler)))


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    use(monkeypatch, database)
    monkeypatch.setattr(mcp_server, "embed", lambda texts, timeout: [[0.1] * 768 for _ in texts])
    for module in (retrieval, impact):
        monkeypatch.setattr(module, "ask_llm", lambda *a: pytest.fail("called the LLM"))


def call(tool, **arguments):
    async def run():
        async with Client(mcp_server.mcp) as client:
            return await client.call_tool(tool, arguments)

    return asyncio.run(run())


def ok(tool, **arguments):
    result = call(tool, **arguments)
    assert not result.is_error, result.content
    return result.structured_content


def refused(tool, **arguments) -> str:
    result = call(tool, **arguments)
    assert result.is_error
    return result.content[0].text


def names(nodes):
    return [n["name"] for n in nodes]


def test_every_tool_is_listed_as_read_only():
    async def run():
        async with Client(mcp_server.mcp) as client:
            return (await client.list_tools()).tools

    tools = asyncio.run(run())
    assert {t.name for t in tools} == TOOLS
    assert all(t.annotations.read_only_hint and t.description for t in tools)


def test_it_starts_over_stdio():
    server = StdioServerParameters(
        command=sys.executable, args=["-m", "app.mcp_server"], cwd=Path(__file__).parents[1], env=dict(os.environ),
    )

    async def run():
        async with Client(server) as client:
            return (await client.list_tools()).tools

    assert {t.name for t in asyncio.run(run())} == TOOLS


def test_list_repos():
    assert ok("list_repos") == {"repos": [REPO]}


def test_search_gives_places_without_code():
    found = ok("search", repo_id=REPO["id"], query="Where is want_bytes used?")["nodes"]
    assert set(names(found)) == {"sign", "signer.py", "want_bytes"}  # by meaning, and by name
    assert all(set(n) == {"id", "kind", "name", "path", "start_line", "end_line"} for n in found)


def test_search_refuses_what_it_cannot_search(monkeypatch):
    for repo_id in (MISSING, BUILDING):
        assert "list_repos has the ids" in refused("search", repo_id=repo_id, query="sign")
    refused("search", repo_id="o/r", query="sign")
    refused("search", repo_id=REPO["id"], query="")
    refused("search", repo_id=REPO["id"], query="x" * (mcp_server.MAX_QUERY + 1))

    def no_key(texts, timeout):
        raise RuntimeError("needs GEMINI_API_KEY in .env")

    monkeypatch.setattr(mcp_server, "embed", no_key)
    assert "needs GEMINI_API_KEY in .env" in refused("search", repo_id=REPO["id"], query="sign")


def test_read_node():
    assert ok("read_node", node_id=SIGN["id"]) == SIGN | {"truncated": False}
    long = ok("read_node", node_id=FILE["id"])
    assert long["truncated"] and len(long["code"]) == mcp_server.MAX_CODE_CHARS


def test_callers_and_callees():
    links = ok("callers_and_callees", node_id=SIGN["id"])
    assert {side: names(nodes) for side, nodes in links.items()} == {
        "callers": ["view"], "callees": ["want_bytes"], "linked_from": ["signer.py"], "links_to": [],
    }
    assert links["linked_from"][0]["edge"] == "contains"


def test_blast_radius():
    affected = ok("blast_radius", node_id=HELPER["id"])["affected"]
    assert [(n["name"], n["hops"], n["via"]) for n in affected] == [("sign", 1, "calls"), ("signer.py", 2, "contains"), ("view", 2, "calls")]
    assert names(ok("blast_radius", node_id=HELPER["id"], hops=1)["affected"]) == ["sign"]
    refused("blast_radius", node_id=HELPER["id"], hops=6)


@pytest.mark.parametrize("tool", ["read_node", "callers_and_callees", "blast_radius"])
def test_a_node_that_is_gone(tool):
    assert "no node with this id" in refused(tool, node_id=MISSING)


def test_a_database_failure_is_said_in_plain_words(monkeypatch):
    use(monkeypatch, lambda request: httpx.Response(500))
    message = refused("list_repos")
    assert "database isn't answering" in message and "localhost" not in message
