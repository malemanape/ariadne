"""Index the Start screen's example repos once, make their tours, and mark them as examples.

    cd backend; uv run python -m scripts.index_examples

Uses the keys in .env (or the environment) and writes to the database they point at: run it once against production.
Safe to run again: it skips what is done. To rebuild an example, delete its `repos` row first.
"""

import sys

import httpx

from app import db, indexer, tour

EXAMPLES = ("pallets/itsdangerous", "pallets/markupsafe", "pallets-eco/blinker")  # the same as in frontend/src/Screens.tsx


def index_example(name: str) -> str | None:
    """Returns what went wrong, or None."""
    owner, repo_name = name.split("/")
    url = f"https://github.com/{name}"
    repo = db.find_repo(url)
    if repo and repo["status"] == "failed":
        db.delete_repo(repo["id"])
        repo = None
    if not repo:
        repo = db.create_repo(url, owner, repo_name)
        indexer.index_repo(repo["id"], url)
        repo = db.get_repo(repo["id"])
    if repo["status"] != "ready":
        return repo.get("error") or f"it is {repo['status']} somewhere else; run this again when it's done"
    db.mark_example(repo["id"])
    if not db.get_cached(repo["id"], "tour"):
        try:
            db.set_cached(repo["id"], "tour", tour.build(repo["id"]))
        except (httpx.HTTPError, KeyError, IndexError) as e:
            return f"indexed and marked, but its tour failed ({e!r}); run this again later"
    return None


def main() -> int:
    problems = 0
    for name in EXAMPLES:
        print(f"{name}…", flush=True)
        problem = index_example(name)
        problems += problem is not None
        print(f"  {problem or 'ready'}", flush=True)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
