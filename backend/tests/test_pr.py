import difflib
from collections import defaultdict, deque

import httpx
import pytest
from fastapi.testclient import TestClient

from app import github, impact, main, pr
from app.indexer import build_edges
from app.lang.base import SECTION_SEP
from app.parser import parse_file

ID = "11111111-1111-1111-1111-111111111111"
SIGNER = '''import hmac

from encoding import to_bytes


class Signer:
    sep = "."

    def sign(self, value):
        value = to_bytes(value)
        return value + self.digest(value)

    def digest(self, value):
        return hmac.new(b"k", value).digest()


def load(text):
    return Signer().sign(text)
'''
REPO = {
    "signer.py": SIGNER,
    "encoding.py": "def to_bytes(value):\n    return value.encode()\n",
    "old_api.py": "from signer import load\n\n\ndef fetch(text):\n    return load(text)\n",
    "client.py": "from old_api import fetch\n\n\ndef run():\n    return fetch('x')\n",
    "README.md": "# Signing\n\nSigns.\n\n## Use\n\nCall load.\n",
}


def diff(old: str, new: str) -> str:
    """A patch as GitHub sends it: hunks only, no newline at the end."""
    lines = list(difflib.unified_diff(old.splitlines(), new.splitlines(), lineterm=""))
    return "\n".join(lines[2:])


@pytest.fixture
def city(monkeypatch):
    """build(files): an indexed repo, with real nodes and edges and ids like `signer.py#Signer.sign`."""
    def build(files):
        nodes = [n for path, source in files.items() for n in parse_file(path, source)]
        ids = [n.path if n.kind == "file" else f"{n.path}#{n.name}" for n in nodes]
        rows = {
            i: {"id": i, "kind": n.kind, "name": n.name, "path": n.path, "start_line": n.start_line, "end_line": n.end_line}
            for i, n in zip(ids, nodes)
        }
        code = {i: n.code for i, n in zip(ids, nodes)}
        edges = [{"source_id": s, "target_id": t, "kind": k} for s, t, k in build_edges(nodes, ids)]
        monkeypatch.setattr(pr.db, "node_places", lambda rid: [dict(r) for r in rows.values()])
        monkeypatch.setattr(pr.db, "get_nodes", lambda ids: [rows[i] | {"code": code[i]} for i in ids])
        monkeypatch.setattr(impact.db, "get_nodes_brief", lambda ids: [rows[i] for i in ids])
        monkeypatch.setattr(impact.db, "list_edges", lambda rid, kind: [e for e in edges if e["kind"] == kind])
    build(REPO)
    return build


def changed(traced):
    return {f["path"]: [p["id"] for p in f["places"]] for f in traced["files"]}


def modified(path, new, old=None):
    return {"filename": path, "status": "modified", "patch": diff(old or REPO[path], new)}


def test_a_pull_request_that_edits_adds_renames_and_deletes_files(city):
    traced = pr.trace(ID, [
        modified("signer.py", SIGNER.replace('b"k"', "self.key")),
        {"filename": "keys.py", "status": "added", "patch": "@@ -0,0 +1 @@\n+KEY = 1"},
        {"filename": "encoding.py", "status": "removed", "patch": diff(REPO["encoding.py"], "")},
        {"filename": "api.py", "status": "renamed", "previous_filename": "old_api.py"},
        {"filename": "tests/test_signer.py", "status": "modified", "patch": "@@ -1 +1 @@\n-a\n+b"},
    ])
    assert changed(traced) == {
        "signer.py": ["signer.py#Signer.digest"],
        "keys.py": [],  # new: nothing of it in the city yet
        "encoding.py": ["encoding.py"],
        "api.py": ["old_api.py"],  # the city has it under its old name
        "tests/test_signer.py": [],  # never indexed
    }
    affected = {a["id"]: (a["hops"], a["via"]) for a in traced["affected"]}
    assert affected["client.py"] == (1, "imports")  # it imports the renamed file by its old name
    assert affected["signer.py#Signer.sign"] == (1, "calls")  # called what was in the deleted file
    assert "signer.py#Signer" not in affected and "encoding.py#to_bytes" not in affected  # part of the change itself
    assert traced["truncated"] is False


@pytest.mark.parametrize("new, before, merged", [  # merged: in a city built from the result, where what is new has a place too
    (SIGNER.replace('sep = "."', 'sep = ":"'), ["#Signer"], ["#Signer"]),  # in the class, in none of its methods
    (SIGNER.replace("        return value + self", "        print(value)\n        return value + self"), ["#Signer.sign"], ["#Signer.sign"]),
    (SIGNER.replace(".digest()\n", ".digest()\n        x = 1\n"), ["#Signer.digest"], ["#Signer.digest"]),  # after its last line, but inside
    (SIGNER.replace(".digest()\n", ".digest()\n\n    def verify(self):\n        pass\n"), ["#Signer"], ["#Signer.verify"]),  # a new method
    (SIGNER.replace("\n\ndef load", "\n\ndef dump():\n    pass\n\n\ndef load"), [""], ["#dump"]),  # a new function between two places
    (SIGNER.replace("import hmac\n", "import hashlib\nimport hmac\n"), [""], [""]),  # an import: the file
    (SIGNER.replace("        value = to_bytes(value)\n", "").replace("Signer().sign(text)", "text"), ["#Signer.sign", "#load"], ["#Signer.sign", "#load"]),
])
def test_a_change_lands_on_the_innermost_place_or_else_on_the_file(city, new, before, merged):
    files = [modified("signer.py", new)]
    assert changed(pr.trace(ID, files))["signer.py"] == [f"signer.py{i}" for i in before]
    city(REPO | {"signer.py": new})
    assert changed(pr.trace(ID, files))["signer.py"] == [f"signer.py{i}" for i in merged]


def test_lines_are_found_by_their_text_when_the_city_is_from_another_commit(city):
    patch = modified("signer.py", SIGNER.replace("Signer().sign(text)", "text"))
    city(REPO | {"signer.py": "# A licence.\n" * 12 + SIGNER})
    assert changed(pr.trace(ID, [patch])) == {"signer.py": ["signer.py#load"]}
    city(REPO | {"signer.py": "def other():\n    pass\n"})  # rewritten since: only the file is certain
    assert changed(pr.trace(ID, [patch])) == {"signer.py": ["signer.py"]}


def test_a_repeated_text_is_the_one_nearest_to_the_patch(city):
    same = "def {}():\n    x = 1\n    y = 2\n    z = 3\n    return x\n\n\n"
    source = "".join(same.format(n) for n in "abc")
    city({"m.py": source})
    head, _, tail = source.rpartition("    z = 3\n")
    patch = "@@ -17,2 +17,3 @@\n     y = 2\n+    k = 0\n     z = 3"  # one line of context, as three would tell them apart
    assert head and tail and changed(pr.trace(ID, [{"filename": "m.py", "status": "modified", "patch": patch}])) == {"m.py": ["m.py#c"]}


def test_a_file_without_a_patch_and_a_docs_section(city):
    files = [{"filename": "signer.py", "status": "modified"}, modified("README.md", REPO["README.md"].replace("Call load.", "Call sign."))]
    assert changed(pr.trace(ID, files)) == {"signer.py": ["signer.py"], "README.md": [f"README.md#Signing{SECTION_SEP}Use"]}


PULL = {"number": 12, "title": "Keyed digests", "body": "So keys can rotate.", "changed_files": 2, "head": {"sha": "h1"}}


def test_the_thread_is_the_changed_places_in_the_order_they_are_cited(city, monkeypatch):
    new = SIGNER.replace('b"k"', "self.key").replace("Signer().sign(text)", "Signer().sign(text.strip())")
    files = [modified("signer.py", new), {"filename": "keys.py", "status": "added", "patch": "@@ -0,0 +1 @@\n+KEY = 1"}]
    asked = []
    monkeypatch.setattr(pr, "ask_llm", lambda prompt, system: asked.append(prompt) or "Starts in [2], then [1]. Not [7].")
    traced = pr.trace(ID, files)
    out = pr.explain(PULL, files, traced)
    assert out["answer"] == "Starts in [1], then [2]. Not [7]."
    assert out["node_ids"] == [s["node_id"] for s in out["sources"]] == ["signer.py#load", "signer.py#Signer.digest"]
    assert out["sources"][0] | {"start_line": 0, "end_line": 0} == {
        "node_id": "signer.py#load", "kind": "function", "name": "load", "file_path": "signer.py", "start_line": 0, "end_line": 0,
    }
    (prompt,) = asked  # one call
    assert "[1] function Signer.digest (signer.py:13-14)" in prompt and "So keys can rotate." in prompt
    assert "+KEY = 1" in prompt and "keys.py (added)" in prompt
    assert "- function Signer.sign (signer.py): calls Signer.digest" in prompt

    monkeypatch.setattr(pr, "ask_llm", lambda prompt, system: "It changes how things are signed.")
    assert pr.explain(PULL, files, traced)["node_ids"] == ["signer.py#Signer.digest", "signer.py#load"]  # cites none: all of them


def test_a_huge_diff_is_cut(city, monkeypatch):
    asked = []
    monkeypatch.setattr(pr, "ask_llm", lambda prompt, system: asked.append(prompt) or "Big.")
    files = [{"filename": f"new{i}.py", "status": "added", "patch": "@@ -0,0 +1,9999 @@\n" + "+x = 1\n" * 9999} for i in range(100)]
    assert pr.explain(PULL, files, pr.trace(ID, files))["node_ids"] == []
    assert len(asked[0]) < 35_000 and "new99.py (added)" in asked[0]


@pytest.mark.parametrize("url", [
    "https://github.com/octo/hello/pull/12", " github.com/octo/hello/pull/12/files#diff-1 ", "https://www.github.com/octo/hello/pull/12?w=1",
])
def test_parse_pr_url(url):
    assert github.parse_pr_url(url) == ("octo", "hello", 12)


@pytest.mark.parametrize("url", ["https://github.com/octo/hello", "https://github.com/octo/hello/pull/x", "https://evil.test/o/r/pull/1", "12"])
def test_parse_pr_url_rejects(url):
    with pytest.raises(ValueError, match="Paste a pull request link"):
        github.parse_pr_url(url)


@pytest.fixture
def api(city, monkeypatch):
    """The API with a mocked GitHub that has pull request 12, and a mocked LLM."""
    state = {"github": [], "asked": 0, "cache": {}, "sha": "h1", "fail": None}

    def handler(request: httpx.Request):
        state["github"].append(request.url.path)
        if state["fail"]:
            return httpx.Response(state["fail"])
        if request.url.path == "/repos/Octo/hello/pulls/12":  # spelled as the city's repo is, not as the link
            return httpx.Response(200, json=PULL | {"head": {"sha": state["sha"]}})
        if request.url.path == "/repos/Octo/hello/pulls/12/files":
            return httpx.Response(200, json=[
                modified("signer.py", SIGNER.replace('b"k"', "self.key")),
                {"filename": "keys.py", "status": "added", "patch": "@@ -0,0 +1 @@\n+KEY = 1"},
            ])
        return httpx.Response(404)

    def llm(prompt, system):
        state["asked"] += 1
        return "It keys the digest [1]."

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(github, "_limited_until", 0.0)
    monkeypatch.setattr(pr, "ask_llm", llm)
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    monkeypatch.setattr(main.db, "get_repo", lambda rid: {"id": rid, "url": "u", "owner": "Octo", "name": "hello", "status": "ready"})
    monkeypatch.setattr(main.db, "get_cached", lambda rid, key: state["cache"].get(key))
    monkeypatch.setattr(main.db, "set_cached", lambda rid, key, value: state["cache"].update({key: value}))
    client = TestClient(main.app)
    return lambda link="https://github.com/octo/hello/pull/12": client.post(f"/repos/{ID}/pr", json={"link": link}), state


def test_the_route_explains_a_pull_request_once_per_commit(api):
    explain, state = api
    first = explain().json()
    assert first["answer"] == "It keys the digest [1]." and first["node_ids"] == ["signer.py#Signer.digest"]
    assert {k: first["pull"][k] for k in ("number", "title", "total")} == {"number": 12, "title": "Keyed digests", "total": 2}
    assert [(f["path"], f["status"], len(f["places"])) for f in first["pull"]["files"]] == [("signer.py", "modified", 1), ("keys.py", "added", 0)]
    assert [a["id"] for a in first["pull"]["affected"]][:1] == ["signer.py#Signer.sign"]
    assert explain().json() == first and state["asked"] == 1
    state["sha"] = "h2"  # a new commit was pushed
    explain()
    assert state["asked"] == 2


def test_the_route_refuses_what_it_cannot_explain(api):
    explain, state = api
    assert explain("https://github.com/octo/hello").json()["detail"] == github.NOT_A_PR
    r = explain("https://github.com/other/repo/pull/12")
    assert r.status_code == 400 and "belongs to other/repo" in r.json()["detail"]
    assert explain("x" * 301).json()["detail"] == github.NOT_A_PR
    assert state["github"] == []  # none of them reached GitHub
    r = explain("https://github.com/octo/hello/pull/13")
    assert r.status_code == 404 and "#13" in r.json()["detail"]
    state["fail"] = 500
    r = explain()
    assert r.status_code == 503 and "GitHub" in r.json()["detail"]
    assert state["asked"] == 0 and state["cache"] == {}


def test_it_counts_as_a_question_on_the_public_site(api, monkeypatch):
    explain, state = api
    monkeypatch.setattr(main.settings, "public_site", True)
    assert explain().json()["detail"] == main.NEEDS_KEY_TO_ASK  # not an example repo
    repo = main.db.get_repo(ID) | {"is_example": True}
    monkeypatch.setattr(main.db, "get_repo", lambda rid: repo)
    monkeypatch.setattr(main.db, "take_quota", lambda kind, who, limit: kind != "visitor questions")
    assert explain().json()["detail"] == main.FREE_QUESTIONS_USED
    assert state["asked"] == 0


def test_pull_requests_are_rate_limited(api, monkeypatch):
    explain, _ = api
    monkeypatch.setattr(main, "PR_LIMIT", (1, 3600))
    assert [explain().status_code, explain().status_code] == [200, 429]
