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


@pytest.mark.parametrize("url", ["https://gitlab.com/a/b", "https://github.com/onlyowner", "not a url"])
def test_parse_repo_url_rejects(url):
    with pytest.raises(ValueError):
        github.parse_repo_url(url)


def blob(path, size=100):
    return {"path": path, "type": "blob", "size": size}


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
]


@pytest.fixture
def fake_github(monkeypatch):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        url = str(request.url)
        if url == "https://api.github.com/repos/octo/hello/git/trees/dev?recursive=1":
            return httpx.Response(200, json={"tree": TREE, "truncated": False})
        if url == "https://api.github.com/repos/octo/hello":
            return httpx.Response(200, json={"default_branch": "dev"})
        if url.startswith("https://raw.githubusercontent.com/octo/hello/dev/"):
            return httpx.Response(200, content=f"# {request.url.path}".encode())
        return httpx.Response(404)

    monkeypatch.setattr(github, "_client", httpx.Client(transport=httpx.MockTransport(handler)))
    return seen


def test_list_python_files_filters(fake_github):
    assert github.list_python_files("octo", "hello", "dev") == [
        "pkg/__init__.py",
        "pkg/core.py",
        "pkg/testing.py",
        "setup.py",
        "venv_tools.py",
    ]


def test_cap(fake_github, monkeypatch):
    monkeypatch.setattr(github, "MAX_FILES", 2)
    assert github.list_python_files("octo", "hello", "dev") == ["pkg/__init__.py", "pkg/core.py"]


def test_fetch_repo(fake_github):
    branch, files = github.fetch_repo("https://github.com/octo/hello")
    assert branch == "dev"
    assert files["pkg/core.py"] == "# /octo/hello/dev/pkg/core.py"
    assert len(files) == 5


def test_token_sent_when_set(fake_github, monkeypatch):
    monkeypatch.setattr(settings, "github_token", "ghp_x")
    github.get_default_branch("octo", "hello")
    assert fake_github[-1].headers["authorization"] == "Bearer ghp_x"


def test_no_token_header_by_default(fake_github, monkeypatch):
    monkeypatch.setattr(settings, "github_token", None)
    github.get_default_branch("octo", "hello")
    assert "authorization" not in fake_github[-1].headers


def test_missing_repo_is_clear(fake_github):
    with pytest.raises(ValueError, match="missing or private"):
        github.fetch_repo("https://github.com/octo/nope")
