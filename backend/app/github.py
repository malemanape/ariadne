import hashlib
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
PROJECT_FILE = re.compile(r"go\.mod|[jt]sconfig(\.[^/]+)?\.json")  # at the top only: a monorepo's many would crowd out its code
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
_PR_RE = re.compile(r"^(?:https?://)?(?:www\.)?github\.com/([\w.-]+)/([\w.-]+)/pull/([0-9]{1,9})(?:[/?#].*)?$")
NOT_A_PR = "Paste a pull request link, like https://github.com/owner/repo/pull/12."
PART = "/tree/HEAD/"  # one folder of a repo, as the "which part first" screen asks for it


class TooBig(ValueError):
    """More files than one city holds. parts: its folders, biggest first, as {path, files}."""

    def __init__(self, files: int, parts: list[dict]):
        super().__init__(f"Too big for one city: {files:,} files. Pick a folder to build first.")
        self.parts = parts


class NoFolder(ValueError):
    """The folder a city was built from isn't there at this commit."""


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


def latest_commit(owner: str, repo: str) -> str:
    """The hash of the default branch's newest commit."""
    return _get(f"{API}/repos/{owner}/{repo}/commits?per_page=1").json()[0]["sha"]


def _tree(owner: str, repo: str, ref: str, query: str = "") -> list[dict]:
    # shortcut: GitHub cuts a listing off past ~100,000 entries and we use what came back; folders it left out can't be
    # picked on the "which part first" screen. List the top level apart if that matters.
    return _get(f"{API}/repos/{owner}/{repo}/git/trees/{quote(ref, safe='')}{query}").json()["tree"]


def list_files(owner: str, repo: str, ref: str, part: str = "") -> dict[str, str]:
    """{path: git's hash of its content} of the indexable files (languages.py) in the repo at a commit or branch, or in
    one folder of it (`part`), filtered and capped; Python first and binaries last, so code wins the cap. Raises TooBig
    over TOO_MANY_FILES."""
    prefix = f"{part}/" if part else ""
    tree = _whole_tree(owner, repo, ref, part)
    files = sum(item["type"] == "blob" for item in tree)
    if files > TOO_MANY_FILES and (parts := _parts(tree, prefix)):  # no folders to pick from: index it, capped
        raise TooBig(files, parts)
    found = sorted(
        _indexable(tree).items(),
        key=lambda f: (  # Python, what other files' imports need to resolve, other text, markers
            language_of(f[0]) != "python", language_of(f[0]) in MARKERS, not PROJECT_FILE.fullmatch(f[0].removeprefix(prefix)), f[0],
        ),
    )
    return dict(found[:MAX_FILES])


def _whole_tree(owner: str, repo: str, ref: str, part: str) -> list[dict]:
    """Everything in the repo, or in one folder of it, with paths from the top of the repo."""
    for name in part.split("/") if part else ():  # down to the folder, one listing per level
        ref = next((i["sha"] for i in _tree(owner, repo, ref) if i["path"] == name and i["type"] == "tree"), None)
        if not ref:
            raise NoFolder(f"Folder not found in this repo: {part}")
    prefix = f"{part}/" if part else ""
    return [item | {"path": prefix + item["path"]} for item in _tree(owner, repo, ref, "?recursive=1")]


def _indexable(tree: list[dict]) -> dict[str, str]:
    """{path: git's hash} of the files in a listing that a city can show."""
    return {
        item["path"] + ("/" if item["type"] == "commit" else ""): item["sha"]  # a submodule: a marker, never fetched
        for item in tree
        if item["type"] in ("blob", "commit")
        and language_of(item["path"] + ("/" if item["type"] == "commit" else ""))
        and item.get("size", 0) <= MAX_FILE_BYTES
        and not SKIP_DIRS.intersection(item["path"].split("/")[:-1])
        and not TEST_FILE.search(item["path"].rpartition("/")[2])
    }


def _parts(tree: list[dict], prefix: str) -> list[dict]:
    """The folders right under `prefix` and how many files each holds, biggest first."""
    inside = (item["path"][len(prefix) :].partition("/") for item in tree if item["type"] == "blob")
    count = Counter(folder for folder, slash, _ in inside if slash and folder not in SKIP_DIRS)
    return [{"path": prefix + folder, "files": n} for folder, n in count.most_common()]


def download_file(owner: str, repo: str, ref: str, path: str) -> str:
    r = _get(f"{RAW}/{owner}/{repo}/{quote(ref)}/{quote(path)}")
    return r.content.decode("utf-8", errors="replace")


def _git_hash(source: str) -> str:
    """The hash git gives a file with this content, as in GitHub's file list."""
    data = source.encode()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def fetch_repo(url: str, commit: str | None = None, have: dict[str, str] | None = None) -> tuple[str, dict[str, str]]:
    """URL -> (commit, {path: source}) for every indexable text file in the repo, or in the folder it names, at that
    commit (the latest if none is given). `have`: sources we hold already, not downloaded again if git's hash matches."""
    owner, repo = parse_repo_url(url)
    commit = commit or latest_commit(owner, repo)  # not the branch: raw files by branch name can be minutes old
    have = have or {}

    def source(file: tuple[str, str]) -> str:
        path, sha = file
        if language_of(path) in MARKERS:  # binaries and submodules: listed, never downloaded
            return ""
        return have[path] if path in have and _git_hash(have[path]) == sha else download_file(owner, repo, commit, path)

    files = list_files(owner, repo, commit, part_of(url))
    with ThreadPoolExecutor(DOWNLOAD_WORKERS) as pool:  # httpx.Client is safe to share across threads
        return commit, dict(zip(files, pool.map(source, files.items())))


def parse_pr_url(url: str) -> tuple[str, str, int]:
    """'https://github.com/owner/repo/pull/12[/files]' -> ('owner', 'repo', 12)."""
    if not (m := _PR_RE.match(url.strip())):
        raise ValueError(NOT_A_PR)
    return m.group(1), m.group(2), int(m.group(3))


def pull_request(owner: str, repo: str, number: int) -> dict:
    """A pull request as GitHub describes it: title, body, state, merged, changed_files, head.sha …"""
    return _get(f"{API}/repos/{owner}/{repo}/pulls/{number}").json()


def pull_files(owner: str, repo: str, number: int) -> list[dict]:
    """The files a pull request changes: {filename, status, previous_filename if renamed, patch unless binary or too big}."""
    # shortcut: the first 100 files, one request; read more pages if bigger pull requests matter.
    return _get(f"{API}/repos/{owner}/{repo}/pulls/{number}/files?per_page=100").json()


def versions(owner: str, repo: str) -> dict:
    """What to pick from when comparing: {branches: [name], commits: [{sha, title, date}]}, the newest commits first."""
    branches = _get(f"{API}/repos/{owner}/{repo}/branches?per_page=100").json()
    commits = _get(f"{API}/repos/{owner}/{repo}/commits?per_page=30").json()
    return {
        "branches": [b["name"] for b in branches],
        "commits": [
            {"sha": c["sha"], "title": c["commit"]["message"].partition("\n")[0], "date": c["commit"]["committer"]["date"]} for c in commits
        ],
    }


def compare(owner: str, repo: str, old: str, new: str, part: str = "") -> dict:
    """Two branches, tags or commits -> {old, new, added, removed, changed}: the paths of the files that differ, by
    git's hashes, among those a city can show. No file is read, and MAX_FILES doesn't count: a cut list would invent
    differences. A moved file is both removed and added."""
    before, after = _commit(owner, repo, old), _commit(owner, repo, new)
    was, now = _files_at(owner, repo, before["sha"], part), _files_at(owner, repo, after["sha"], part)
    if part and not was and not now:
        raise ValueError(f"Neither version has files in the folder this city shows, {part}.")
    return {
        "old": before,
        "new": after,
        "added": sorted(now.keys() - was.keys()),
        "removed": sorted(was.keys() - now.keys()),
        "changed": sorted(path for path in was.keys() & now.keys() if was[path] != now[path]),
    }


def _files_at(owner: str, repo: str, sha: str, part: str) -> dict[str, str]:
    try:
        return _indexable(_whole_tree(owner, repo, sha, part))
    except NoFolder:  # it came later, or is gone: all of its files were added, or removed
        return {}


def _commit(owner: str, repo: str, ref: str) -> dict:
    """A branch, tag or (short) commit hash -> {ref, sha, date} of the commit it means now."""
    missing = ValueError(f"GitHub has no branch, tag or commit called “{ref}” in this repo.")
    if ref in ("", ".", ".."):  # would ask the API for something else; no branch can have these names
        raise missing
    try:
        r = _get(f"{API}/repos/{owner}/{repo}/commits/{quote(ref, safe='')}?per_page=1")  # 1: of the files it changed
    except RateLimited:
        raise
    except ValueError:
        raise missing from None
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 422:  # GitHub's other way to say it doesn't know the name
            raise missing from None
        raise
    commit = r.json()
    return {"ref": ref, "sha": commit["sha"], "date": commit["commit"]["committer"]["date"]}


def recent_changes(owner: str, repo: str, max_commits: int = HOTSPOT_COMMITS) -> dict:
    """How many of the latest commits changed each file: {commits, since, until, files: {path: count}}."""
    commits = _get(f"{API}/repos/{owner}/{repo}/commits?per_page={max_commits}").json()[:max_commits]
    changed = Counter()
    for c in commits:
        changed.update({f["filename"] for f in _get(f"{API}/repos/{owner}/{repo}/commits/{c['sha']}").json().get("files", [])})
    dates = [c["commit"]["committer"]["date"] for c in commits]
    return {"commits": len(commits), "since": min(dates, default=None), "until": max(dates, default=None), "files": dict(changed)}
