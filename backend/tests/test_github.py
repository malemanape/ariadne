import httpx
import pytest

from app import github
from app.config import settings


@pytest.mark.parametrize(
    "url",
    [
        "https://github.com/octo/hello-world",
        "https://github.com/octo/hello-world/",
        "https://github.com/octo/hello-world.git",
        "http://www.github.com/octo/hello-world/tree/main/src",
        "github.com/octo/hello-world",
        "  https://github.com/octo/hello-world  ",
    ],
)
def test_parse_repo_url(url):
    assert github.parse_repo_url(url) == ("octo", "hello-world")


@pytest.mark.parametrize(
    "url",
    ["https://gitlab.com/a/b", "https://github.com/onlyowner", "not a url", "https://github.com/../user", "github.com/o/.."],
)
def test_parse_repo_url_rejects(url):
    with pytest.raises(ValueError):
        github.parse_repo_url(url)


@pytest.mark.parametrize(
    "url, part",
    [
        ("https://github.com/o/r", ""),
        ("https://github.com/o/r/tree/HEAD/src/app/", "src/app"),
        ("https://github.com/o/r/tree/main/src", ""),  # a pasted link still means the whole repo
    ],
)
def test_part_of(url, part):
    assert github.part_of(url) == part


def blob(path, size=100):
    return {"path": path, "type": "blob", "size": size, "sha": f"hash of {path}"}


TREE = [
    {"path": "pkg", "type": "tree"},
    blob("pkg/__init__.py"),
    blob("pkg/core.py"),
    blob("README.md"),
    blob("setup.py"),
    blob("big.py", size=200_001),
    blob("venv/lib/x.py"),
    blob("src/.venv/y.py"),
    blob("pkg/__pycache__/z.py"),
    blob("app/migrations/0001.py"),
    blob("node_modules/n.py"),
    blob("venv_tools.py"),  # name only looks like a skipped dir; it's kept
    blob("tests/test_core.py"),
    blob("pkg/tests/helpers.py"),
    blob("pkg/test_core.py"),
    blob("pkg/testing.py"),  # only "test_" files are skipped; kept
    blob("docs/guide.md"),
    blob("logo.png"),  # a binary: listed last, as a marker
    blob("tool.exe"),  # unknown: skipped
    {"path": "vendor/lib", "type": "commit", "sha": "s9"},  # a submodule: listed last, as a marker
    blob("package-lock.json"),  # generated
    blob("web/app.min.js"),  # generated
    blob("Dockerfile"),
    blob("id_test.go"),  # tests, by each language's convention
    blob("web/app.spec.ts"),
    blob("web/app.test.jsx"),
    blob("web/latest.ts"),  # kept
]


@pytest.fixture
def fake_github(monkeypatch):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        url = str(request.url)
        if url in (f"https://api.github.com/repos/octo/hello/git/trees/{ref}?recursive=1" for ref in ("dev", "c1")):
            return httpx.Response(200, json={"tree": TREE, "truncated": False})
        if url.startswith("https://api.github.com/repos/octo/hello/commits?"):
            day = {"c1": "2026-03-03", "c2": "2026-02-02", "c3": "2026-01-01"}
            return httpx.Response(200, json=[{"sha": s, "commit": {"committer": {"date": f"{d}T00:00:00Z"}}} for s, d in day.items()])
        if url.startswith("https://api.github.com/repos/octo/hello/commits/"):
            sha = url.rsplit("/", 1)[1]
            files = {"c1": ["pkg/core.py", "README.md"], "c2": ["pkg/core.py"], "c3": ["pkg/core.py", "pkg/core.py"]}[sha]
            return httpx.Response(200, json={"sha": sha, "files": [{"filename": f} for f in files]})
        if url.startswith("https://raw.githubusercontent.com/octo/hello/c1/"):
            return httpx.Response(200, content=f"# {request.url.path}".encode())
        return httpx.Response(404)

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return seen


def test_list_files_filters_and_puts_python_first(fake_github):
    files = github.list_files("octo", "hello", "dev")
    assert files["pkg/core.py"] == "hash of pkg/core.py"
    assert list(files) == [
        "pkg/__init__.py",
        "pkg/core.py",
        "pkg/testing.py",
        "setup.py",
        "venv_tools.py",
        "Dockerfile",
        "README.md",
        "docs/guide.md",
        "web/latest.ts",
        "logo.png",
        "vendor/lib/",
    ]


def test_cap(fake_github, monkeypatch):
    monkeypatch.setattr(github, "MAX_FILES", 2)
    assert list(github.list_files("octo", "hello", "dev")) == ["pkg/__init__.py", "pkg/core.py"]


def test_the_cap_keeps_the_files_imports_need(monkeypatch):
    tree = [blob("a.ts"), blob("src/b.ts"), blob("tsconfig.json"), blob("go.mod"), blob("pkg/tsconfig.json"), blob("x.py")]
    monkeypatch.setattr(github, "_tree", lambda *_: tree)
    monkeypatch.setattr(github, "MAX_FILES", 5)
    assert list(github.list_files("o", "r", "dev")) == ["x.py", "go.mod", "tsconfig.json", "a.ts", "pkg/tsconfig.json"]


def test_a_huge_repo_names_its_parts(fake_github, monkeypatch):
    monkeypatch.setattr(github, "TOO_MANY_FILES", 20)
    with pytest.raises(github.TooBig, match="Too big for one city") as e:
        github.list_files("octo", "hello", "dev")
    assert e.value.parts[:2] == [{"path": "pkg", "files": 6}, {"path": "web", "files": 4}]  # biggest first
    assert not {"venv", "README.md"} & {p["path"] for p in e.value.parts}


def test_one_folder_of_a_repo(monkeypatch):
    trees = {
        "dev": [{"path": "src", "type": "tree", "sha": "s1"}, blob("src2")],
        "s1": [{"path": "app", "type": "tree", "sha": "s2"}],
        "s2?recursive=1": [blob("main.py"), blob("ui/x.py")],
    }

    def handler(request):
        key = str(request.url).partition("/git/trees/")[2]
        return httpx.Response(200, json={"tree": trees[key]}) if key in trees else httpx.Response(404)

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    assert list(github.list_files("o", "r", "dev", "src/app")) == ["src/app/main.py", "src/app/ui/x.py"]
    with pytest.raises(ValueError, match="Folder not found"):
        github.list_files("o", "r", "dev", "src/nope")


def test_fetch_repo(fake_github):
    commit, files = github.fetch_repo("https://github.com/octo/hello")
    assert commit == "c1"  # the default branch's latest: files are read at that commit, never from the moving branch
    assert files["pkg/core.py"] == "# /octo/hello/c1/pkg/core.py"
    assert len(files) == 11
    assert files["vendor/lib/"] == ""  # never fetched
    assert files["logo.png"] == ""  # never downloaded
    assert not any("logo.png" in str(r.url) for r in fake_github)


def test_fetch_repo_downloads_only_files_whose_hash_changed(fake_github, monkeypatch):
    text = "what is up, doc?"  # the Pro Git book's example, so this checks our hash against git's own
    same = blob("pkg/core.py") | {"sha": "bd9dbf5aae1a3862dd1526723246b20206e5fc37"}
    monkeypatch.setitem(globals(), "TREE", [same, blob("setup.py"), blob("new.py")])
    have = {"pkg/core.py": text, "setup.py": "old", "gone.py": "x"}
    commit, files = github.fetch_repo("https://github.com/octo/hello", "c1", have)
    assert commit == "c1" and files["pkg/core.py"] == text
    assert sorted(files) == ["new.py", "pkg/core.py", "setup.py"]
    assert sorted(r.url.path for r in fake_github if "raw." in r.url.host) == ["/octo/hello/c1/new.py", "/octo/hello/c1/setup.py"]


def test_token_sent_when_set(fake_github, monkeypatch):
    monkeypatch.setattr(settings, "github_token", "ghp_x")
    github.latest_commit("octo", "hello")
    assert fake_github[-1].headers["authorization"] == "Bearer ghp_x"


def test_no_token_header_by_default(fake_github, monkeypatch):
    monkeypatch.setattr(settings, "github_token", None)
    github.latest_commit("octo", "hello")
    assert "authorization" not in fake_github[-1].headers


def test_missing_repo_is_clear(fake_github):
    with pytest.raises(ValueError, match="missing or private"):
        github.fetch_repo("https://github.com/octo/nope")


def test_a_used_up_limit_is_said_and_not_asked_again_until_it_resets(monkeypatch):
    monkeypatch.setattr(github, "_limited_until", 0.0)
    reset = int(github.time.time()) + 1200
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(reset)})

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    with pytest.raises(github.RateLimited, match="Try again in 20 minutes"):
        github.recent_changes("octo", "hello")
    with pytest.raises(github.RateLimited):
        github.latest_commit("octo", "hello")
    assert len(calls) == 1


def test_other_refusals_are_not_taken_for_the_limit(monkeypatch):
    monkeypatch.setattr(github, "_limited_until", 0.0)
    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(403))))
    with pytest.raises(httpx.HTTPStatusError):
        github.latest_commit("octo", "hello")
    assert github._limited_until == 0.0


def test_recent_changes_counts_commits_per_file(fake_github):
    out = github.recent_changes("octo", "hello", max_commits=3)
    assert out == {
        "commits": 3,
        "since": "2026-01-01T00:00:00Z",
        "until": "2026-03-03T00:00:00Z",
        "files": {"pkg/core.py": 3, "README.md": 1},  # a file listed twice in one commit counts once
    }
    assert "per_page=3" in str(fake_github[0].url)


def test_recent_changes_respects_the_commit_cap(fake_github):
    out = github.recent_changes("octo", "hello", max_commits=1)
    assert out["commits"] == 1 and out["files"] == {"pkg/core.py": 1, "README.md": 1}


def test_fetch_repo_downloads_in_parallel_and_keeps_paths_matched(fake_github, monkeypatch):
    import threading
    import time

    active, peak, lock = [0], [0], threading.Lock()
    real = github.download_file

    def slow_download(owner, repo, branch, path):
        with lock:
            active[0] += 1
            peak[0] = max(peak[0], active[0])
        time.sleep(0.05)
        with lock:
            active[0] -= 1
        return real(owner, repo, branch, path)

    monkeypatch.setattr(github, "download_file", slow_download)
    _, files = github.fetch_repo("https://github.com/octo/hello")
    assert peak[0] > 1  # more than one download at a time
    assert all(src == f"# /octo/hello/c1/{path}" for path, src in files.items() if path not in ("logo.png", "vendor/lib/"))
