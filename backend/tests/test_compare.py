from collections import defaultdict, deque
from urllib.parse import unquote

import httpx
import pytest
from fastapi.testclient import TestClient

from app import github, main

ID = "11111111-1111-1111-1111-111111111111"


def blob(path, text="same", size=100):
    return {"path": path, "type": "blob", "sha": f"hash of {text}", "size": size}


def folder(path):
    return {"path": path, "type": "tree", "sha": f"tree {path}"}


OLD = [
    blob("app.py"), blob("signer.py", "v1"), blob("legacy.py"), blob("old_name.py", "moved"), blob("README.md", "v1"), blob("logo.png", "v1"),
    blob("tests/test_app.py", "v1"), blob("package-lock.json", "v1"), blob("grown.py", "v1"),
    {"path": "vendor/lib", "type": "commit", "sha": "s1"}, folder("pkg"), blob("pkg/a.py"),
]
NEW = [
    blob("app.py"), blob("signer.py", "v2"), blob("keys.py"), blob("new_name.py", "moved"), blob("README.md", "v2"), blob("logo.png", "v2"),
    blob("tests/test_app.py", "v2"), blob("package-lock.json", "v2"), blob("grown.py", "v2", size=200_001),
    {"path": "vendor/lib", "type": "commit", "sha": "s2"}, folder("pkg"), blob("pkg/a.py"), blob("pkg/b.py"),
]
VERSIONS = {"v1.0": "c1", "feat/keys": "c2", "c2": "c2"}
TREES = {"c1": OLD, "c2": NEW}


@pytest.fixture
def api(monkeypatch):
    """The API with a mocked GitHub that has VERSIONS. Reading a file, the database's nodes, the LLM or embeddings fails."""
    state = {"github": [], "fail": {}, "repo": {"id": ID, "url": "https://github.com/octo/hello", "owner": "octo", "name": "hello", "status": "ready"}}

    def handler(request: httpx.Request):
        path = request.url.raw_path.decode().removeprefix("/repos/octo/hello/").partition("?")[0]
        state["github"].append(path)
        assert request.url.host == "api.github.com"
        what, _, ref = path.partition("/")
        if status := state["fail"].get(what):
            return httpx.Response(status, headers={"retry-after": "120"} if status == 429 else {})
        if path == "branches":
            return httpx.Response(200, json=[{"name": "main"}, {"name": "feat/keys"}])
        if path == "commits":
            return httpx.Response(200, json=[{"sha": "c2", "commit": {"message": "Rotate keys\n\nWhy.", "committer": {"date": "2026-03-03T00:00:00Z"}}}])
        if what == "commits":
            if "/" in ref or (sha := VERSIONS.get(unquote(ref))) is None:
                return httpx.Response(422 if ref == "nope" else 404)
            return httpx.Response(200, json={"sha": sha, "commit": {"committer": {"date": "2026-01-01T00:00:00Z"}}, "files": []})
        sha = path.removeprefix("git/trees/")
        if sha.startswith("tree%20"):
            return httpx.Response(200, json={"tree": [blob("a.py")]})
        return httpx.Response(200, json={"tree": TREES[sha]})

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    monkeypatch.setattr(github, "_limited_until", 0.0)
    monkeypatch.setattr(main.ratelimit, "_hits", defaultdict(deque))
    monkeypatch.setattr(main.db, "_send", lambda *a, **k: pytest.fail("it needs no database beyond the repo's row"))
    monkeypatch.setattr(main.db, "get_repo", lambda rid: state["repo"])
    client = TestClient(main.app)
    return lambda old="v1.0", new="feat/keys": client.get(f"/repos/{ID}/compare", params={"old": old, "new": new}), state, client


def test_two_trees_give_the_three_lists(api):
    compare, state, _ = api
    out = compare().json()
    assert out["added"] == ["keys.py", "new_name.py", "pkg/b.py"]
    assert out["removed"] == ["grown.py", "legacy.py", "old_name.py"]  # grown.py is too big for a city now
    assert out["changed"] == ["README.md", "logo.png", "signer.py", "vendor/lib/"]  # not the tests or the lock file
    assert out["old"] == {"ref": "v1.0", "sha": "c1", "date": "2026-01-01T00:00:00Z"} and out["new"]["sha"] == "c2"
    assert state["github"] == ["commits/v1.0", "commits/feat%2Fkeys", "git/trees/c1", "git/trees/c2"]  # the commits, not the moving names
    back = compare("feat/keys", " v1.0 ").json()
    assert (back["added"], back["removed"], back["changed"]) == (out["removed"], out["added"], out["changed"])


def test_the_same_version_twice_has_no_differences(api):
    compare, _, _ = api
    out = compare("feat/keys", "c2").json()
    assert out["added"] == out["removed"] == out["changed"] == []


def test_the_cap_of_a_city_invents_no_differences(api, monkeypatch):
    compare, _, _ = api
    whole = compare().json()
    monkeypatch.setattr(github, "MAX_FILES", 2)
    monkeypatch.setattr(github, "TOO_MANY_FILES", 2)
    assert compare().json() == whole


def test_a_city_of_one_folder_compares_that_folder(api, monkeypatch):
    compare, state, _ = api
    state["repo"] |= {"url": "https://github.com/octo/hello/tree/HEAD/pkg"}
    assert compare().json()["added"] == []
    monkeypatch.setitem(TREES, "c1", [blob("app.py")])  # the folder came later: all of it is new
    assert compare().json()["added"] == ["pkg/a.py"]
    monkeypatch.setitem(TREES, "c2", [blob("app.py")])
    r = compare()
    assert r.status_code == 404 and "pkg" in r.json()["detail"]


@pytest.mark.parametrize("name", ["nope", "gone", "..", "../../../user", " "])
def test_an_unknown_name_is_said(api, name):
    compare, state, _ = api
    r = compare(new=name)
    assert r.status_code == 404 and r.json()["detail"] == f"GitHub has no branch, tag or commit called “{name.strip()}” in this repo."
    assert not [p for p in state["github"] if p.startswith("git/")]


def test_missing_names_and_github_trouble(api):
    compare, state, _ = api
    assert "Name two versions" in compare(old="").json()["detail"]
    assert state["github"] == []
    state["fail"] = {"git": 500}
    r = compare()
    assert r.status_code == 503 and "GitHub" in r.json()["detail"]
    state["fail"] = {"commits": 429}
    r = compare()
    assert r.status_code == 503 and "Try again in 2 minutes" in r.json()["detail"]


def test_the_versions_to_pick_from(api):
    _, _, client = api
    assert client.get(f"/repos/{ID}/versions").json() == {
        "branches": ["main", "feat/keys"], "commits": [{"sha": "c2", "title": "Rotate keys", "date": "2026-03-03T00:00:00Z"}],
    }


def test_comparing_is_rate_limited(api, monkeypatch):
    compare, _, client = api
    monkeypatch.setattr(main, "COMPARE_LIMIT", (1, 3600))
    assert [compare().status_code, compare().status_code] == [200, 429]
    assert client.get(f"/repos/{ID}/versions").status_code == 200  # opening the form doesn't use up a comparison
