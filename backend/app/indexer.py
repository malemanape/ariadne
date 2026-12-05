import logging
import posixpath

from app import db
from app.config import settings
from app.embeddings import embed
from app.github import fetch_repo
from app.parser import Node, parse_file

log = logging.getLogger(__name__)

# shortcut: long nodes (whole files) are cut for embedding; providers truncate anyway. Chunk them if retrieval on big files is poor.
MAX_EMBED_CHARS = 8000


def index_repo(repo_id: str, url: str) -> None:
    """fetch -> parse -> embed -> store nodes and edges. Ends in `ready` or `failed`; never raises (background task)."""
    try:
        db.set_status(repo_id, "indexing")
        _, files = fetch_repo(url)
        nodes = [n for path, src in files.items() for n in parse_file(path, src)]
        ids = []
        # Embed and insert per batch to keep each request (and memory) bounded.
        size = settings.embedding_batch_size
        for i in range(0, len(nodes), size):
            chunk = nodes[i : i + size]
            texts = [f"{n.kind} {n.name} ({n.path})\n{n.code}"[:MAX_EMBED_CHARS] for n in chunk]
            ids += db.insert_nodes(repo_id, chunk, embed(texts))
        db.insert_edges(repo_id, build_edges(nodes, ids))
        db.set_status(repo_id, "ready")
    except Exception as e:
        log.exception("Indexing %s failed", url)
        db.set_status(repo_id, "failed", str(e) or type(e).__name__)


def build_edges(nodes: list[Node], ids: list[str]) -> list[tuple[str, str, str]]:
    """(source_id, target_id, kind): a file/class `contains` its direct children; a file `imports` repo files."""
    by_key = {(n.path, "" if n.kind == "file" else n.name): i for n, i in zip(nodes, ids)}
    modules = {_module_path(n.path): n.path for n in nodes if n.kind == "file"}
    edges = set()
    for n, i in zip(nodes, ids):
        if n.kind == "file":
            for module in n.imports:
                target = _resolve(module, n.path, modules)
                if target and target != n.path:
                    edges.add((i, by_key[(target, "")], "imports"))
        else:
            parent = n.name.rpartition(".")[0]  # "Greeter.greet" -> class "Greeter"; "greet" -> its file
            edges.add((by_key.get((n.path, parent)) or by_key[(n.path, "")], i, "contains"))
    return sorted(edges)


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
