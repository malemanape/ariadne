"""Guided tour: an ordered walk through a repo's key files, each with a short LLM blurb.

The stops come from the parsed import graph (entry points first, then the most-connected files, in the
order you'd reach them following imports). The LLM only writes the blurbs, in one call.
"""

import posixpath
from collections import Counter, deque

MAX_STOPS = 6
ENTRY_NAMES = {"__main__.py", "main.py", "app.py", "cli.py", "manage.py", "server.py", "wsgi.py", "asgi.py"}
SKIP_NAMES = {"setup.py", "conf.py", "noxfile.py", "conftest.py"}
SKIP_DIRS = ("docs/", "examples/", "scripts/")


def _skipped(path: str) -> bool:
    return posixpath.basename(path) in SKIP_NAMES or path.startswith(SKIP_DIRS)


def pick_stops(files: list[dict], imports: list[dict], max_stops: int = MAX_STOPS) -> list[dict]:
    """Up to max_stops file nodes ({id, path, ...}), entry points first, then in import-reading order."""
    files = [f for f in files if not _skipped(f["path"])]
    ids = {f["id"] for f in files}
    edges = [e for e in imports if e["source_id"] in ids and e["target_id"] in ids]
    # Being imported counts double: widely used files are the ones worth knowing.
    score = Counter()
    for e in edges:
        score[e["target_id"]] += 2
        score[e["source_id"]] += 1

    def depth(f):
        return f["path"].count("/")

    named = [f for f in files if posixpath.basename(f["path"]) in ENTRY_NAMES]
    packages = [f for f in files if posixpath.basename(f["path"]) == "__init__.py"]
    top_package = sorted(packages, key=lambda f: (depth(f), f["path"]))[:1]  # the package's public face
    entries = (named or top_package)[:2]
    rest = sorted((f for f in files if f not in entries), key=lambda f: (-score[f["id"]], f["path"]))
    picked = entries + rest[: max_stops - len(entries)]

    # Order: walk imports from the entry points, so each stop tends to lead to the next.
    distance = {f["id"]: 0 for f in entries}
    queue = deque(distance)
    imported_by = {}
    for e in edges:
        imported_by.setdefault(e["source_id"], []).append(e["target_id"])
    while queue:
        node = queue.popleft()
        for nxt in sorted(imported_by.get(node, [])):
            if nxt not in distance:
                distance[nxt] = distance[node] + 1
                queue.append(nxt)
    far = len(files) + 1
    return sorted(picked, key=lambda f: (distance.get(f["id"], far), -score[f["id"]], f["path"]))
