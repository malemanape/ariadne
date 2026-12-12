import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import httpx

from app.config import settings
from app.languages import language_of

API = "https://api.github.com"
RAW = "https://raw.githubusercontent.com"
# Tests are skipped so they don't crowd real code out of retrieval's top-k.
SKIP_DIRS = {"venv", ".venv", "node_modules", "__pycache__", "migrations", "tests"}
# Test files by each language's convention: test_x.py, x_test.go, x.test.js / x.spec.ts.
TEST_FILE = re.compile(r"^test_|_test\.go$|\.(test|spec)\.[cm]?[jt]sx?$")
MAX_FILE_BYTES = 200_000
MARKERS = ("binary", "submodule")  # listed as nodes, never downloaded
MAX_FILES = 300
DOWNLOAD_WORKERS = 8  # parallel raw-file downloads; raw.githubusercontent.com isn't API rate-limited
# Each commit's file list costs one API request, so hotspots look at the latest commits only (not a date
# window: quiet, stable repos would show nothing): ~30 requests per repo, well under GitHub's 60/hour
# unauthenticated limit (5000/hour with GITHUB_TOKEN).
HOTSPOT_COMMITS = 30

_client = httpx.Client(timeout=30, follow_redirects=True)

_URL_RE = re.compile(r"^(?:https?://)?(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:/.*)?$")


def parse_repo_url(url: str) -> tuple[str, str]:
    """'https://github.com/owner/repo[.git][/tree/...]' -> ('owner', 'repo')."""
    m = _URL_RE.match(url.strip())
    if not m:
        raise ValueError(f"Not a GitHub repo URL: {url!r}")
    return m.group(1), m.group(2)


def _get(url: str) -> httpx.Response:
    headers = {"Accept": "application/vnd.github+json"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    r = _client.get(url, headers=headers)
    if r.status_code == 404:
        raise ValueError(f"Not found on GitHub (missing or private): {url}")
    r.raise_for_status()
    return r


def get_default_branch(owner: str, repo: str) -> str:
    return _get(f"{API}/repos/{owner}/{repo}").json()["default_branch"]


def list_files(owner: str, repo: str, branch: str) -> list[str]:
    """Paths of indexable files (languages.py), filtered and capped; Python first and binaries last, so code wins
    the cap."""
    # shortcut: if GitHub truncates the tree (very large repos) we index what came back; fine under the 300-file cap.
    tree = _get(f"{API}/repos/{owner}/{repo}/git/trees/{quote(branch, safe='')}?recursive=1").json()["tree"]
    paths = sorted(
        (item["path"] + ("/" if item["type"] == "commit" else "")  # a submodule: a marker, never fetched
        for item in tree
        if item["type"] in ("blob", "commit")
        and language_of(item["path"] + ("/" if item["type"] == "commit" else ""))
        and item.get("size", 0) <= MAX_FILE_BYTES
        and not SKIP_DIRS.intersection(item["path"].split("/")[:-1])
        and not TEST_FILE.search(item["path"].rpartition("/")[2])),
        key=lambda p: (language_of(p) != "python", language_of(p) in MARKERS, p),  # code, other text, markers
    )
    return paths[:MAX_FILES]


def download_file(owner: str, repo: str, branch: str, path: str) -> str:
    r = _get(f"{RAW}/{owner}/{repo}/{quote(branch)}/{quote(path)}")
    return r.content.decode("utf-8", errors="replace")


def fetch_repo(url: str) -> tuple[str, dict[str, str]]:
    """URL -> (default branch, {path: source}) for every indexable text file."""
    owner, repo = parse_repo_url(url)
    branch = get_default_branch(owner, repo)
    paths = list_files(owner, repo, branch)
    with ThreadPoolExecutor(DOWNLOAD_WORKERS) as pool:  # httpx.Client is safe to share across threads
        # Binaries and submodules are markers only: listed, never downloaded.
        sources = pool.map(lambda p: "" if language_of(p) in MARKERS else download_file(owner, repo, branch, p), paths)
    return branch, dict(zip(paths, sources))


def recent_changes(owner: str, repo: str, max_commits: int = HOTSPOT_COMMITS) -> dict:
    """How many of the latest commits changed each file: {commits, since, until, files: {path: count}}."""
    commits = _get(f"{API}/repos/{owner}/{repo}/commits?per_page={max_commits}").json()[:max_commits]
    changed = Counter()
    for c in commits:
        changed.update({f["filename"] for f in _get(f"{API}/repos/{owner}/{repo}/commits/{c['sha']}").json().get("files", [])})
    dates = [c["commit"]["committer"]["date"] for c in commits]
    return {"commits": len(commits), "since": min(dates, default=None), "until": max(dates, default=None), "files": dict(changed)}
