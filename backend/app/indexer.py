import logging
import posixpath

import httpx

from app import db
from app.config import settings
from app.embeddings import embed
from app.github import fetch_repo
from app.parser import Node, parse_file

log = logging.getLogger(__name__)

# shortcut: long nodes (whole files) are cut for embedding; providers truncate anyway. Chunk them if retrieval on big files is poor.
MAX_EMBED_CHARS = 8000
OPTIONAL_EDGES = {"calls", "handles"}  # need migrations 002 / 004; indexing survives without them


# Live stage per repo id, for GET /repos/{id}/events: fetching -> parsing -> embedding (done/total) -> linking -> ready | failed.
# shortcut: in-process memory, so it only works with one backend worker (the API falls back to the DB's coarse status).
PROGRESS: dict[str, dict] = {}


def index_repo(repo_id: str, url: str) -> None:
    """fetch -> parse -> embed -> store nodes and edges. Ends in `ready` or `failed`; never raises (background task)."""
    try:
        db.set_status(repo_id, "indexing")
        PROGRESS[repo_id] = {"stage": "fetching"}
        _, files = fetch_repo(url)
        if not files:  # else it ends "ready" with an empty graph and nothing to ask about
            raise ValueError("No Python files found in this repo (v1 indexes Python only)")
        PROGRESS[repo_id] = {"stage": "parsing", "files": len(files)}
        nodes = [n for path, src in files.items() for n in parse_file(path, src)]
        ids = []
        # Embed and insert per batch to keep each request (and memory) bounded.
        size = settings.embedding_batch_size
        for i in range(0, len(nodes), size):
            PROGRESS[repo_id] = {"stage": "embedding", "done": i, "total": len(nodes), "files": len(files)}
            chunk = nodes[i : i + size]
            ids += db.insert_nodes(repo_id, chunk, embed(_texts(chunk)))
        PROGRESS[repo_id] = {"stage": "linking", "files": len(files)}
        routes, route_ids = route_nodes(nodes), []
        if routes:
            try:  # one batch: a repo has far fewer routes than functions
                route_ids = db.insert_nodes(repo_id, routes, embed(_texts(routes)))
            except httpx.HTTPStatusError as e:  # DB without migrations/004: index everything else
                log.warning("Skipped routes (run migrations/004_routes.sql?): %s", e)
                routes = []
        edges = build_edges(nodes + routes, ids + route_ids)
        db.insert_edges(repo_id, [e for e in edges if e[2] not in OPTIONAL_EDGES])
        try:
            db.insert_edges(repo_id, [e for e in edges if e[2] in OPTIONAL_EDGES])
        except httpx.HTTPStatusError as e:  # DB without migrations/002: keep the repo usable at file level
            log.warning("Skipped call edges (run migrations/002_call_edges.sql?): %s", e)
        db.set_status(repo_id, "ready")
        PROGRESS[repo_id] = {"stage": "ready"}
    except Exception as e:
        log.exception("Indexing %s failed", url)
        error = str(e) or type(e).__name__
        PROGRESS[repo_id] = {"stage": "failed", "error": error}  # first, so the stream ends even if the DB is down
        db.set_status(repo_id, "failed", error)


def _texts(nodes: list[Node]) -> list[str]:
    return [f"{n.kind} {n.name} ({n.path})\n{n.code}"[:MAX_EMBED_CHARS] for n in nodes]


def route_nodes(nodes: list[Node]) -> list[Node]:
    """One `route` node ("GET /users") per route a function's decorators register, carrying the handler's code."""
    return [
        Node("route", f"{method} {path}", n.path, n.start_line, n.end_line, n.code, handler=n.name)
        for n in nodes if n.kind == "function"
        for method, path in n.routes
    ]


def build_edges(nodes: list[Node], ids: list[str]) -> list[tuple[str, str, str]]:
    """(source_id, target_id, kind): a file/class `contains` its direct children; a file `imports` repo files;
    a function `calls` repo functions; a route `handles` -> its handler function."""
    by_key = {(n.path, "" if n.kind == "file" else n.name): i for n, i in zip(nodes, ids)}
    modules = {_module_path(n.path): n.path for n in nodes if n.kind == "file"}
    imported: dict[str, set[str]] = {}  # file path -> repo files it imports
    edges = set()
    for n, i in zip(nodes, ids):
        if n.kind == "file":
            for module in n.imports:
                target = _resolve(module, n.path, modules)
                if target and target != n.path:
                    edges.add((i, by_key[(target, "")], "imports"))
                    imported.setdefault(n.path, set()).add(target)
        elif n.kind == "route":
            edges.add((by_key[(n.path, "")], i, "contains"))
            if handler := by_key.get((n.path, n.handler)):
                edges.add((i, handler, "handles"))
        else:
            parent = n.name.rpartition(".")[0]  # "Greeter.greet" -> class "Greeter"; "greet" -> its file
            edges.add((by_key.get((n.path, parent)) or by_key[(n.path, "")], i, "contains"))
    functions = {(n.path, n.name): i for n, i in zip(nodes, ids) if n.kind == "function"}
    for n, i in zip(nodes, ids):
        for call in n.calls:
            target = _resolve_call(call, n, functions, sorted(imported.get(n.path, ())))
            if target and target != i:
                edges.add((i, target, "calls"))
    return sorted(edges)


def _resolve_call(call: str, caller: Node, functions: dict[tuple[str, str], str], imported: list[str]) -> str | None:
    """A callee as the parser wrote it ("f", "self.f", "x.f") -> a repo function's id, or None."""
    # shortcut: no type inference; inherited methods, obj.method() and functions passed around are missed.
    head, _, name = call.rpartition(".")
    if head in ("self", "cls"):
        owner = caller.name.rpartition(".")[0]  # "Signer.sign" -> "Signer"
        return functions.get((caller.path, f"{owner}.{name}")) if owner else None
    if not head and (same_file := functions.get((caller.path, name))):
        return same_file
    # `from .m import f; f()` or `m.f()`: a top-level function in a file this one imports.
    return next((functions[(p, name)] for p in imported if (p, name) in functions), None)


def _module_path(path: str) -> str:
    """'pkg/sub/mod.py' -> 'pkg/sub/mod'; 'pkg/__init__.py' -> 'pkg'; '__init__.py' -> ''."""
    path = path.removesuffix(".py")
    return "" if path == "__init__" else path.removesuffix("/__init__")


def _resolve(module: str, importer: str, modules: dict[str, str]) -> str | None:
    """An import as written -> the repo file it refers to, or None (stdlib / third-party / not found)."""
    # shortcut: `from . import x` resolves to the package, not module x (parser keeps only the module part); record names if graphs miss edges.
    rest = module.lstrip(".")
    if dots := len(module) - len(rest):  # relative: "." is the importer's package, each extra dot one level up
        base = posixpath.dirname(importer)
        for _ in range(dots - 1):
            base = posixpath.dirname(base)
        target = posixpath.join(base, *rest.split(".")) if rest else base
        return modules.get(target)
    # Absolute: match the end of a file's module path, so src/ layouts resolve.
    # shortcut: a repo file named like a stdlib module (pkg/types.py) catches `import types`; fine for v1 graphs.
    suffix = rest.replace(".", "/")
    matches = [p for m, p in modules.items() if m == suffix or m.endswith("/" + suffix)]
    return min(matches, key=len, default=None)
