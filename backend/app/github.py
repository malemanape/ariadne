import math
import re
import time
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
TOO_MANY_FILES = 20_000  # over this, one city can't show the repo: ask which folder to build first
DOWNLOAD_WORKERS = 8  # parallel raw-file downloads; raw.githubusercontent.com isn't API rate-limited
# Each commit's file list costs one API request, so hotspots look at the latest commits only (not a date
# window: quiet, stable repos would show nothing): ~30 requests per repo, well under GitHub's 60/hour
# unauthenticated limit (5000/hour with GITHUB_TOKEN).
HOTSPOT_COMMITS = 30

_client = httpx.Client(timeout=30, follow_redirects=True)
# Until when (time.time()) GitHub said its API limit is used up: no API request is sent before then. Shared by every
# visitor, since the limit is per token, or per server IP without one (and Render's free plan shares its IPs).
_limited_until = 0.0

_URL_RE = re.compile(r"^(?:https?://)?(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:/.*)?$")
PART = "/tree/HEAD/"  # one folder of a repo, as the "which part first" screen asks for it


class TooBig(ValueError):
    """More files than one city holds. parts: its folders, biggest first, as {path, files}."""

    def __init__(self, files: int, parts: list[dict]):
        super().__init__(f"Too big for one city: {files:,} files. Pick a folder to build first.")
        self.parts = parts


class RateLimited(ValueError):
    """GitHub's API limit is used up until `reset` (time.time() seconds)."""

    def __init__(self, reset: float):
        minutes = max(1, math.ceil((reset - time.time()) / 60))
        super().__init__(f"GitHub's request limit for Ariadne is used up. Try again in {minutes} minute{'s' * (minutes > 1)}.")
        self.reset = reset


def parse_repo_url(url: str) -> tuple[str, str]:
    """'https://github.com/owner/repo[.git][/tree/...]' -> ('owner', 'repo')."""
    m = _URL_RE.match(url.strip())
    # "." and ".." would walk the API path elsewhere (/repos/../user); GitHub allows neither as a name.
    if not m or {m.group(1), m.group(2)} & {".", ".."}:
        raise ValueError(f"Not a GitHub repo URL: {url!r}")
    return m.group(1), m.group(2)


def part_of(url: str) -> str:
    """'https://github.com/owner/repo/tree/HEAD/src/app' -> 'src/app'; '' for a whole repo (or any other link into it)."""
    return url.strip().partition(PART)[2].strip("/")


def _get(url: str) -> httpx.Response:
    global _limited_until
    api = url.startswith(API)  # raw.githubusercontent.com has no such limit
    if api and time.time() < _limited_until:
        raise RateLimited(_limited_until)
    headers = {"Accept": "application/vnd.github+json"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    r = _client.get(url, headers=headers)
    if api and r.status_code in (403, 429) and (reset := _limit_reset(r)):
        _limited_until = reset
        raise RateLimited(reset)
    if r.status_code == 404:
        raise ValueError(f"Not found on GitHub (missing or private): {url}")
    r.raise_for_status()
    return r


def _limit_reset(r: httpx.Response) -> float | None:
    """When a refusal says the limit resets: the primary limit's X-RateLimit-Reset, or a secondary limit's Retry-After.
    None for any other 403 (a blocked repo, say). At most an hour away, in case a header is odd."""
    now = time.time()
    if r.headers.get("x-ratelimit-remaining") == "0" and r.headers.get("x-ratelimit-reset", "").isdigit():
        reset = float(r.headers["x-ratelimit-reset"])
    elif r.headers.get("retry-after", "").isdigit():
        reset = now + float(r.headers["retry-after"])
    else:
        return None
    return min(max(reset, now + 1), now + 3600)


def get_default_branch(owner: str, repo: str) -> str:
    return _get(f"{API}/repos/{owner}/{repo}").json()["default_branch"]


def _tree(owner: str, repo: str, ref: str, query: str = "") -> list[dict]:
    # shortcut: GitHub cuts a listing off past ~100,000 entries and we use what came back; folders it left out can't be
    # picked on the "which part first" screen. List the top level apart if that matters.
    return _get(f"{API}/repos/{owner}/{repo}/git/trees/{quote(ref, safe='')}{query}").json()["tree"]


def list_files(owner: str, repo: str, branch: str, part: str = "") -> list[str]:
    """Paths of indexable files (languages.py) in the repo, or in one folder of it (`part`), filtered and capped;
    Python first and binaries last, so code wins the cap. Raises TooBig over TOO_MANY_FILES."""
    ref = branch
    for name in part.split("/") if part else ():  # down to the folder, one listing per level
        ref = next((i["sha"] for i in _tree(owner, repo, ref) if i["path"] == name and i["type"] == "tree"), None)
        if not ref:
            raise ValueError(f"Folder not found in this repo: {part}")
    prefix = f"{part}/" if part else ""
    tree = [item | {"path": prefix + item["path"]} for item in _tree(owner, repo, ref, "?recursive=1")]
    files = sum(item["type"] == "blob" for item in tree)
    if files > TOO_MANY_FILES and (parts := _parts(tree, prefix)):  # no folders to pick from: index it, capped
        raise TooBig(files, parts)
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


def _parts(tree: list[dict], prefix: str) -> list[dict]:
    """The folders right under `prefix` and how many files each holds, biggest first."""
    inside = (item["path"][len(prefix) :].partition("/") for item in tree if item["type"] == "blob")
    count = Counter(folder for folder, slash, _ in inside if slash and folder not in SKIP_DIRS)
    return [{"path": prefix + folder, "files": n} for folder, n in count.most_common()]


def download_file(owner: str, repo: str, branch: str, path: str) -> str:
    r = _get(f"{RAW}/{owner}/{repo}/{quote(branch)}/{quote(path)}")
    return r.content.decode("utf-8", errors="replace")


def fetch_repo(url: str) -> tuple[str, dict[str, str]]:
    """URL -> (default branch, {path: source}) for every indexable text file in the repo, or in the folder it names."""
    owner, repo = parse_repo_url(url)
    branch = get_default_branch(owner, repo)
    paths = list_files(owner, repo, branch, part_of(url))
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
