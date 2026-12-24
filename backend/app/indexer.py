import logging
import posixpath
from collections import Counter, deque
from collections.abc import Callable
from contextvars import Context, copy_context
from datetime import UTC, datetime, timedelta
from queue import SimpleQueue
from threading import Thread

import httpx

from app import db
from app.config import settings
from app.embeddings import embed
from app.errors import from_gemini, indexing_problem
from app.github import TooBig, fetch_repo, latest_commit, parse_repo_url
from app.lang import SPECS, spec_for
from app.lang.base import SECTION_SEP, Registration
from app.parser import Node, parse_file

log = logging.getLogger(__name__)
Resolver = Callable[[str, str], str | None]  # (import as written, importer's path) -> the repo file it means

# shortcut: long nodes (whole files) are cut for embedding; providers truncate anyway. Chunk them if retrieval on big files is poor.
MAX_EMBED_CHARS = 8000
# Node and edge kinds added by later migrations: indexing skips them (with a warning) on a DB that lacks them.
OPTIONAL_KINDS = {"chunk": "005_chunks", "section": "006_markdown", "skill": "007_skills"}
OPTIONAL_EDGES = {
    "calls": "002_call_edges", "handles": "004_routes", "links": "006_markdown", "embeds": "006_markdown", "mentions": "006_markdown",
    "uses": "007_skills", "inherits": "008_inherits",
}


# Live stage per repo id, for GET /repos/{id}/events: fetching -> parsing -> embedding (done/total) -> linking -> ready | failed.
# Also saved in repos.progress, which the API reads for a repo this process isn't indexing.
PROGRESS: dict[str, dict] = {}

# One repo at a time, to keep memory low. shortcut: the queue is in memory, so run one backend worker; what a restart
# drops is marked failed by recover(), with a retry.
_jobs: SimpleQueue[tuple[Context, str, str | None]] = SimpleQueue()  # no URL: refresh a city that is ready
KEEP_DAYS = 30
NOTHING_TO_READ = "No readable text files found in this repo"
RESTARTED = "The server restarted while this city was waiting or being built. Try again: it starts from the beginning."


def enqueue(repo_id: str, url: str) -> None:
    _jobs.put((copy_context(), repo_id, url))  # the context carries the visitor's key (visitor.py), gone when the job is


def refreshing(repo_id: str) -> bool:
    return PROGRESS.get(repo_id, {}).get("stage", "ready") not in ("ready", "failed")


def enqueue_refresh(repo_id: str) -> None:
    PROGRESS[repo_id] = {"stage": "pending"}  # now, so /events doesn't end on the last job's "ready"
    _jobs.put((copy_context(), repo_id, None))


def start_worker() -> None:
    Thread(target=_work, args=(_jobs,), name="indexer", daemon=True).start()  # daemon: a restart doesn't wait for a long job


def _work(jobs: SimpleQueue) -> None:
    while True:
        clean_up()  # at startup, which a server that sleeps does often, and after each new repo: no scheduler needed
        context, repo_id, url = jobs.get()
        try:
            if url:
                context.run(index_repo, repo_id, url)
            else:
                context.run(refresh_repo, repo_id)
        except Exception:  # only when the DB is down while saving "failed"; the next job still gets its turn
            log.exception("Couldn't save the result of indexing %s", repo_id)
        del context  # don't hold the key while waiting for the next job


def clean_up() -> None:
    """On the public site, stay inside the database's free storage: delete repos nobody opened in KEEP_DAYS."""
    if not settings.public_site:
        return
    now = datetime.now(UTC)
    try:
        if count := db.delete_unopened(now - timedelta(days=KEEP_DAYS)):
            log.info("Deleted %d repos not opened in %d days", count, KEEP_DAYS)
        db.delete_usage(now - timedelta(days=1))
    except httpx.HTTPError as e:  # next time
        log.warning("Clean-up failed (run migrations/009_ship.sql?): %s", e)


def recover() -> None:
    """At startup: repos left unfinished by a process that died can't finish, so let people retry them."""
    try:
        db.fail_unfinished(RESTARTED)
    except httpx.HTTPError as e:  # DB paused or unreachable: still start, so /health answers
        log.warning("Couldn't check for unfinished repos: %s", e)
    _drop_staging()


def _drop_staging() -> None:
    """Throw away what a refresh had collected; after one that finished, that is only the empty row."""
    try:
        db.drop_staging()
    except httpx.HTTPError as e:  # the next refresh or start tries again
        log.warning("Couldn't clear up after a refresh: %s", e)


def _progress(repo_id: str, progress: dict) -> None:
    PROGRESS[repo_id] = progress  # first, so the stream goes on even if the DB is down
    try:
        db.set_progress(repo_id, progress)
    except httpx.HTTPError as e:
        log.warning("Couldn't save progress (run migrations/009_ship.sql?): %s", e)


def index_repo(repo_id: str, url: str) -> None:
    """fetch -> parse -> embed -> store nodes and edges. Ends in `ready` or `failed`."""
    try:
        db.set_status(repo_id, "indexing")
        _progress(repo_id, {"stage": "fetching"})
        commit, files = fetch_repo(url)
        if not files:  # else it ends "ready" with an empty graph and nothing to ask about
            raise ValueError(NOTHING_TO_READ)
        _progress(repo_id, {"stage": "parsing", "files": len(files)})
        parsed = [n for path, src in files.items() for n in parse_file(path, src)]
        nodes = [n for n in parsed if n.kind not in OPTIONAL_KINDS]
        ids = _store(repo_id, nodes, 0, len(parsed), len(files))
        done = len(nodes)
        for kind, migration in OPTIONAL_KINDS.items():
            extra = [n for n in parsed if n.kind == kind]
            try:
                extra_ids = _store(repo_id, extra, done, len(parsed), len(files))
            except httpx.HTTPStatusError as e:  # files are still embedded from their start
                if from_gemini(e):  # a key that ran out, not a missing migration: don't call half a city ready
                    raise
                log.warning("Skipped %s nodes (run migrations/%s.sql?): %s", kind, migration, e)
                continue
            finally:
                done += len(extra)
            if kind != "chunk":  # chunks are for retrieval only: no edges
                nodes, ids = nodes + extra, ids + extra_ids
        _progress(repo_id, {"stage": "linking", "files": len(files)})
        routes, route_ids = route_nodes(nodes), []
        if routes:
            try:  # one batch: a repo has far fewer routes than functions
                route_ids = db.insert_nodes(repo_id, routes, embed(_texts(routes)))
            except httpx.HTTPStatusError as e:  # DB without migrations/004: index everything else
                if from_gemini(e):
                    raise
                log.warning("Skipped routes (run migrations/004_routes.sql?): %s", e)
                routes = []
        _insert_edges(repo_id, build_edges(nodes + routes, ids + route_ids))
        try:
            db.set_commit(repo_id, commit)
        except httpx.HTTPStatusError as e:  # only Refresh needs it
            log.warning("Couldn't save the commit (run migrations/012_refresh.sql?): %s", e)
        db.set_status(repo_id, "ready")
        PROGRESS[repo_id] = {"stage": "ready"}
    except Exception as e:
        log.exception("Indexing %s failed", url)
        error = indexing_problem(e)
        parts = {"parts": e.parts} if isinstance(e, TooBig) else {}  # the folders to choose from
        _progress(repo_id, {"stage": "failed", "error": error} | parts)
        db.set_status(repo_id, "failed", error)


def refresh_repo(repo_id: str) -> None:
    """Bring a ready city up to date with GitHub. It stays `ready`, and as it was, until the last step swaps everything
    in at once, so a refresh that fails changes nothing. Ends in `ready` with `changed` (how many files), or `failed`."""
    try:
        _progress(repo_id, {"stage": "fetching"})
        repo = db.get_repo(repo_id)
        commit = latest_commit(*parse_repo_url(repo["url"]))
        changed = 0 if commit == repo["commit_sha"] else _refresh(repo, commit)
        PROGRESS[repo_id] = {"stage": "ready", "changed": changed}
    except Exception as e:
        log.exception("Refreshing %s failed", repo_id)
        _progress(repo_id, {"stage": "failed", "error": indexing_problem(e)})


def _refresh(repo: dict, commit: str) -> int:
    """Embeds the nodes of new and changed files only, and rebuilds every edge. Returns how many files were added,
    changed or deleted."""
    repo_id = repo["id"]
    have = db.file_sources(repo_id)
    _, files = fetch_repo(repo["url"], commit, have)
    if not files:
        raise ValueError(NOTHING_TO_READ)
    _progress(repo_id, {"stage": "parsing", "files": len(files)})
    stored: dict[str, list[dict]] = {}
    for row in db.node_places(repo_id):
        stored.setdefault(row["path"], []).append(row)
    kept, fresh = [], []  # kept: (node, its id)
    parsed = {path: parse_file(path, source) for path, source in files.items()}
    routes: dict[str, list[Node]] = {}
    for r in route_nodes([n for nodes in parsed.values() for n in nodes]):  # a file's routes change with what mounts it
        routes.setdefault(r.path, []).append(r)
    for path, nodes in parsed.items():
        same_code = nodes[0].code == have.get(path)  # the file node; a notebook's holds its code cells, not its source
        nodes += routes.get(path, [])
        rows = stored.get(path, [])
        ids = {_place(row): row["id"] for row in rows}
        # Also changed: a file the parser reads differently than when it was indexed, or with two nodes in one place.
        if same_code and len(nodes) == len(rows) == len(ids) and ids.keys() == {_place(vars(n)) for n in nodes}:
            kept += [(n, ids[_place(vars(n))]) for n in nodes]
            del stored[path]
        else:
            fresh += nodes
    # What is left in `stored` belongs to changed and deleted files.
    changed = len(stored.keys() | {n.path for n in fresh})
    staging_id, new_ids = None, []
    try:
        if fresh:
            _drop_staging()  # left by one that couldn't clear up
            staging_id = db.create_staging(repo)
            new_ids = _store(repo_id, fresh, 0, len(fresh), len(files), into=staging_id)
        _progress(repo_id, {"stage": "linking", "files": len(files)})
        # In the order index_repo has them, so names that clash get the same edges.
        order = {path: i for i, path in enumerate(files)}
        linked = [p for p in [*kept, *zip(fresh, new_ids)] if p[0].kind != "chunk"]
        linked.sort(key=lambda p: (p[0].kind == "skill", order[p[0].path]))
        edges = build_edges([n for n, _ in linked], [i for _, i in linked])
        db.finish_refresh(repo_id, staging_id, commit, [row["id"] for rows in stored.values() for row in rows], edges)
    finally:
        if staging_id:
            _drop_staging()
    return changed


def _place(node: dict) -> tuple:
    """What tells a file's nodes apart, for a node as parsed or as stored."""
    return node["kind"], node["name"], node["start_line"], node["end_line"]


def _store(repo_id: str, nodes: list[Node], done: int, total: int, files: int, into: str | None = None) -> list[str]:
    """Embed and insert per batch, to keep each request (and memory) bounded. Returns the new ids in order. `into`: the
    repo row that gets the nodes, if it isn't the one whose progress this is."""
    ids = []
    size = settings.embedding_batch_size
    for i in range(0, len(nodes), size):
        _progress(repo_id, {"stage": "embedding", "done": done + i, "total": total, "files": files})
        batch = nodes[i : i + size]
        ids += db.insert_nodes(into or repo_id, batch, embed(_texts(batch)))
    return ids


def _insert_edges(repo_id: str, edges: list[tuple[str, str, str]]) -> None:
    db.insert_edges(repo_id, [e for e in edges if e[2] not in OPTIONAL_EDGES])
    for kind, migration in OPTIONAL_EDGES.items():  # one kind at a time, so a missing one costs only itself
        if batch := [e for e in edges if e[2] == kind]:
            try:
                db.insert_edges(repo_id, batch)
            except httpx.HTTPStatusError as e:
                log.warning("Skipped %s edges (run migrations/%s.sql?): %s", kind, migration, e)


def _texts(nodes: list[Node]) -> list[str]:
    return [f"{n.kind} {n.name} ({n.path})\n{n.code}"[:MAX_EMBED_CHARS] for n in nodes]


MAX_PREFIXES = 5  # paths one router's routes are shown under: more is a loop, or gates nobody could read


def route_nodes(nodes: list[Node]) -> list[Node]:
    """One `route` node ("GET /users") per route a function's decorators register, carrying the handler's code; and one
    per route written apart from its handler, carrying that line. `nodes`: the whole repo's, as routers mount each other
    across files."""
    out = [
        Node("route", f"{method} {path}", n.path, n.start_line, n.end_line, n.code, handler=n.name)
        for n in nodes if n.kind == "function"
        for method, path in n.routes
    ]
    files = {n.path: n.registers for n in nodes if n.kind == "file" and n.registers}
    if not files:
        return out
    prefixes = _prefixes(files, _import_resolver(nodes))
    apart = {}  # by place, as two equal routes on one line are one
    for path, registers in files.items():
        for r in registers:
            for prefix in prefixes.get((path, r.on), [""]) if r.method else ():
                name = f"{r.method} /{(prefix + r.path).lstrip('/')}"
                apart[(path, name, r.start_line, r.end_line)] = Node("route", name, path, r.start_line, r.end_line, r.code, targets=r.targets)
    return out + list(apart.values())


def _prefixes(files: dict[str, list[Registration]], resolve: Resolver) -> dict[tuple[str, str], list[str]]:
    """{(file, router in it): the paths it is mounted under}, followed from the routers nothing mounts."""
    routers = {path: list(dict.fromkeys(r.on for r in registers)) for path, registers in files.items()}
    mounts = [(path, r) for path, registers in files.items() for r in registers if not r.method]
    local = {(path, name) for path, r in mounts for module, name in r.targets if not module and name in routers[path]}
    under: dict[tuple[str, str], list[tuple[str, tuple[str, str]]]] = {}
    for path, r in mounts:
        for module, name in r.targets:
            at = resolve(module, path) if module else path
            if at not in routers:
                continue
            # The router by its name, or whatever the file exports: all it doesn't mount itself.
            found = [name] if name in routers[at] else [on for on in routers[at] if (at, on) not in local] if module else []
            under.setdefault((path, r.on), []).extend((r.path, (at, on)) for on in found)
            break
    mounted = {router for children in under.values() for _, router in children}
    out: dict[tuple[str, str], list[str]] = {}
    todo = deque(((path, on), "") for path, names in routers.items() for on in names if (path, on) not in mounted)
    while todo:
        router, prefix = todo.popleft()
        known = out.setdefault(router, [])
        if prefix not in known and len(known) < MAX_PREFIXES:  # also what ends a loop
            known.append(prefix)
            todo.extend((child, prefix + path) for path, child in under.get(router, ()))
    return out


def _find_handler(route: Node, resolve: Resolver, names: dict[str, dict[str, str]]) -> str | None:
    """A route's targets -> the id of the function or class it leads to. `names`: {path: {name: id}}."""
    for module, name in route.targets:
        inside = names.get((resolve(module, route.path) if module else route.path) or "", {})
        if name in inside:
            return inside[name]
        # `users.list` may be a method of the class or object that file exports: take the only one of that name.
        if module or "." in name:
            last = name.rpartition(".")[2]
            alike = [i for n, i in inside.items() if not name or n.rpartition(".")[2] == last]
            if len(alike) == 1:
                return alike[0]
    return None


def _import_resolver(nodes: list[Node]) -> Resolver:
    """(import as written, importer's path) -> the repo file it means, or None. Imports resolve within one language."""
    modules: dict[str, dict[str, str]] = {}  # {language: {module key: path}}
    for n in nodes:
        if n.kind == "file" and (spec := spec_for(n.path)):
            modules.setdefault(spec.name, {})[spec.module_path(n.path)] = n.path
    sources = {n.path: n.code for n in nodes if n.kind == "file"}
    resolvers = {
        name: spec.for_project(sources) if (spec := SPECS[name]).for_project else spec.resolve_import for name in modules
    }

    def resolve(module: str, importer: str) -> str | None:
        language = spec_for(importer).name
        return resolvers[language](module, importer, modules[language])

    return resolve


def build_edges(nodes: list[Node], ids: list[str]) -> list[tuple[str, str, str]]:
    """(source_id, target_id, kind): a file/class `contains` its direct children; a file `imports` repo files;
    a function `calls` repo functions; a route `handles` -> its handler (a function, or a Django class view); a class
    `inherits` its repo bases."""
    by_key = {(n.path, "" if n.kind == "file" else n.name): i for n, i in zip(nodes, ids)}
    resolve = _import_resolver(nodes)
    # Overloaded methods share a name, so a decorated handler is found by its line too.
    decorated = {(n.path, n.name, n.start_line): i for n, i in zip(nodes, ids) if n.kind == "function"}
    names: dict[str, dict[str, str]] = {}  # {path: {function or class: id}}
    for n, i in zip(nodes, ids):
        if n.kind in ("function", "class"):
            names.setdefault(n.path, {})[n.name] = i
    imported: dict[str, set[str]] = {}  # file path -> repo files it imports
    edges = set()
    for n, i in zip(nodes, ids):
        if n.kind == "file":
            spec = spec_for(n.path)
            for module in n.imports if spec else ():  # plain files have none
                target = resolve(module, n.path)
                if target and target != n.path:
                    edges.add((i, by_key[(target, "")], "imports"))
                    imported.setdefault(n.path, set()).add(target)
        elif n.kind == "route":
            edges.add((by_key[(n.path, "")], i, "contains"))
            if handler := decorated.get((n.path, n.handler, n.start_line)) or _find_handler(n, resolve, names):
                edges.add((i, handler, "handles"))
        else:
            sep = SECTION_SEP if n.kind == "section" else "."
            parent = n.name.rpartition(sep)[0]  # "Greeter.greet" -> class "Greeter"; "greet" -> its file
            edges.add((by_key.get((n.path, parent)) or by_key[(n.path, "")], i, "contains"))
    functions = {(n.path, n.name): i for n, i in zip(nodes, ids) if n.kind == "function"}
    for n, i in zip(nodes, ids):
        spec = spec_for(n.path)
        for call in n.calls if spec else ():
            target = spec.resolve_call(call, n, functions, sorted(imported.get(n.path, ())))
            if target and target != i:
                edges.add((i, target, "calls"))
    files = {n.path: i for n, i in zip(nodes, ids) if n.kind == "file"}
    symbols = _symbols(nodes, ids)
    for n, i in zip(nodes, ids):  # a skill `uses` every file in its folder (a SKILL.md at the root: the whole repo)
        if n.kind == "skill":
            folder = posixpath.dirname(n.path)
            edges.update((i, f, "uses") for p, f in files.items() if not folder or p.startswith(folder + "/"))
    classes = [(n.path, n.name, i) for n, i in zip(nodes, ids) if n.kind == "class"]
    for n, i in zip(nodes, ids):
        for kind, target in n.refs:
            if kind == "inherits":
                t = _base_target(target, n.path, classes, imported.get(n.path, set()))
            else:
                t = _ref_target(kind, target, n.path, files, symbols)
            if t and t != i:
                edges.add((i, t, kind))
    return sorted(edges)


def _base_target(name: str, path: str, classes: list[tuple[str, str, str]], imported: set[str]) -> str | None:
    """A base class by name -> its class id: in the same file first, then in files this one imports, then the only
    class of that name in the repo. Library bases (Exception, BaseModel) resolve to nothing."""
    named = [(p, i) for p, n, i in classes if n.rpartition(".")[2] == name]
    for pick in ([i for p, i in named if p == path], [i for p, i in named if p in imported], [i for _, i in named]):
        if len(pick) == 1:
            return pick[0]
    return None


def _symbols(nodes: list[Node], ids: list[str]) -> dict[str, str]:
    """Class / function names a doc may mention -> id: every qualified name, and its last part, when unambiguous."""
    names = [(n.name, i) for n, i in zip(nodes, ids) if n.kind in ("class", "function")]
    names += [(name.rpartition(".")[2], i) for name, i in names if "." in name]
    count = Counter(name for name, _ in names)
    return {name: i for name, i in names if count[name] == 1}


def _ref_target(kind: str, target: str, source_path: str, files: dict[str, str], symbols: dict[str, str]) -> str | None:
    """A link / image as written -> the repo file it points at; a backtick mention -> a repo file or symbol."""
    if kind in ("links", "embeds"):
        if "://" in target or target.startswith(("#", "mailto:")):
            return None
        rel = target.split("#")[0].split("?")[0]
        path = rel.lstrip("/") if rel.startswith("/") else posixpath.join(posixpath.dirname(source_path), rel)
        return files.get(posixpath.normpath(path))
    name = target.removesuffix("()")  # `sign()` -> sign
    if name in files:
        return files[name]
    tails = [i for p, i in files.items() if p.endswith("/" + name)]
    return tails[0] if len(tails) == 1 else symbols.get(name)
