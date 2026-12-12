import ast
from dataclasses import dataclass, field
from typing import Literal

from tree_sitter_language_pack import get_parser

from app.languages import language_of

_parser = get_parser("python")
HTTP_VERBS = {"get", "post", "put", "patch", "delete", "head", "options"}  # @app.get("/x"), @router.post("/x")
ROUTE_VERBS = {"route", "api_route"}  # @app.route("/x", methods=[...]) (Flask), @router.api_route(...) (FastAPI)


@dataclass
class Node:
    kind: Literal["file", "class", "function", "route", "chunk"]
    name: str  # file: its path; class/function: qualified, e.g. "Greeter.greet"; route: "GET /users"; chunk: "a.md:1-80"
    path: str
    start_line: int  # 1-based, inclusive; decorators included
    end_line: int
    code: str
    imports: list[str] = field(default_factory=list)  # file nodes only, modules as written (".utils", "os.path")
    # Function nodes only: callees as written, reduced to "f", "self.f" / "cls.f", or "x.f" for any other x.f(...).
    # Not stored on the node row; only turned into `calls` edges.
    calls: list[str] = field(default_factory=list)
    # Function nodes only: web routes its decorators register, as (method, path). Also not stored on the row.
    routes: list[tuple[str, str]] = field(default_factory=list)
    handler: str = ""  # route nodes only: the qualified name of the function that serves it


def parse_file(path: str, source: str) -> list[Node]:
    """Python source -> [file node, then classes/functions in source order]. Any other text file -> [file node,
    then its chunks if it is long]."""
    if language_of(path) != "python":
        return _plain(path, source)
    data = source.encode()
    root = _parser.parse(data).root_node
    file_node = Node("file", path, path, 1, max(1, len(source.splitlines())), source, _imports(root))
    return [file_node, *_definitions(root, path, data, prefix="", routers=_routers(root))]


CHUNK_CHARS = 4000  # about a screen of prose: small enough that one chunk is about one thing


def _plain(path: str, source: str) -> list[Node]:
    """A file with no parsed structure: one node, plus line-aligned chunks of ~CHUNK_CHARS when it is longer."""
    lines = source.splitlines()
    file_node = Node("file", path, path, 1, max(1, len(lines)), source)
    if len(source) <= CHUNK_CHARS:
        return [file_node]
    chunks, start, size = [], 0, 0
    for i, line in enumerate(lines):
        size += len(line) + 1
        if size >= CHUNK_CHARS or i == len(lines) - 1:
            chunks.append(Node("chunk", f"{path}:{start + 1}-{i + 1}", path, start + 1, i + 1, "\n".join(lines[start : i + 1])))
            start, size = i + 1, 0
    return [file_node, *chunks]


def _definitions(block, path: str, data: bytes, prefix: str, routers: dict[str, tuple[str, str]]):
    # shortcut: only module-level and class-body defs; ones nested in functions/if/try are skipped, add when edges need them.
    for child in block.children:
        d = child.child_by_field_name("definition") if child.type == "decorated_definition" else child
        if d.type not in ("class_definition", "function_definition"):
            continue
        name = prefix + d.child_by_field_name("name").text.decode()
        kind = "class" if d.type == "class_definition" else "function"
        yield Node(
            kind, name, path,
            child.start_point.row + 1, child.end_point.row + 1,
            data[child.start_byte : child.end_byte].decode(errors="replace"),
            calls=_calls(d.child_by_field_name("body")) if kind == "function" else [],
            routes=_routes(child, routers) if kind == "function" and child is not d else [],
        )
        if kind == "class":
            yield from _definitions(d.child_by_field_name("body"), path, data, prefix=name + ".", routers=routers)


def _routers(root) -> dict[str, tuple[str, str]]:
    """Module-level `name = APIRouter(prefix="/x")` / `name = Blueprint(..., url_prefix="/x")` -> {name: (kind, prefix)}."""
    # shortcut: same-file only; prefixes added elsewhere (app.include_router(r, prefix=...), register_blueprint) aren't seen.
    out = {}
    for stmt in root.children:
        # Grammar versions differ: an assignment may sit directly under the module or in an expression_statement.
        a = stmt.named_children[0] if stmt.type == "expression_statement" and stmt.named_children else stmt
        if a is None or a.type != "assignment" or a.child_by_field_name("left").type != "identifier":
            continue
        call = a.child_by_field_name("right")
        if call is None or call.type != "call":
            continue
        kind = call.child_by_field_name("function").text.decode().rpartition(".")[2]
        key = {"APIRouter": "prefix", "Blueprint": "url_prefix"}.get(kind)
        for kw in call.child_by_field_name("arguments").named_children if key else []:
            if kw.type == "keyword_argument" and kw.child_by_field_name("name").text.decode() == key:
                value = _literal(kw.child_by_field_name("value"))
                if isinstance(value, str):
                    out[a.child_by_field_name("left").text.decode()] = (kind, value)
    return out


def _join(router: tuple[str, str] | None, path: str) -> str:
    """Router prefix + decorator path, the way each framework joins them."""
    if not router or not router[1]:
        return path
    kind, prefix = router
    if kind == "Blueprint":  # Flask: "/".join((url_prefix.rstrip("/"), rule.lstrip("/")))
        return prefix.rstrip("/") + "/" + path.lstrip("/")
    return prefix + path  # FastAPI: plain concatenation


def _routes(decorated, routers: dict[str, tuple[str, str]] | None = None) -> list[tuple[str, str]]:
    """(METHOD, path) for each FastAPI / Flask-style route decorator: `@<any>.get("/x")`, `@<any>.route("/x", methods=[...])`,
    with a same-file router's prefix applied."""
    out = []
    for dec in decorated.children:
        call = next((c for c in dec.children if c.type == "call"), None) if dec.type == "decorator" else None
        f = call.child_by_field_name("function") if call else None
        if f is None or f.type != "attribute":
            continue
        verb = f.child_by_field_name("attribute").text.decode()
        args = call.child_by_field_name("arguments").named_children
        first = next((a for a in args if a.type not in ("keyword_argument", "comment")), None)
        path = _literal(first) if first is not None and first.type == "string" else None
        router = (routers or {}).get(f.child_by_field_name("object").text.decode())
        # A prefixed router may use "" for its root ("/items" + "" -> "/items").
        if not isinstance(path, str) or not (path.startswith("/") or (path == "" and router and router[1])):
            continue
        path = _join(router, path)
        if verb in HTTP_VERBS:
            out.append((verb.upper(), path))
        elif verb in ROUTE_VERBS:
            methods = ["GET"]
            for kw in (a for a in args if a.type == "keyword_argument"):
                value = _literal(kw.child_by_field_name("value"))
                if kw.child_by_field_name("name").text == b"methods" and isinstance(value, (list, tuple, set)):
                    methods = [str(m).upper() for m in value]
            out += [(m, path) for m in methods]
        elif verb == "websocket":
            out.append(("WS", path))
    return list(dict.fromkeys(out))


def _literal(node):
    try:
        return ast.literal_eval(node.text.decode())
    except (ValueError, SyntaxError):
        return None


def _calls(body) -> list[str]:
    """Calls anywhere in a function body (nested defs included), deduped in source order."""
    out, stack = [], [body]
    while stack:
        n = stack.pop()
        if n.type == "call":
            f = n.child_by_field_name("function")
            if f.type == "identifier":
                out.append(f.text.decode())
            elif f.type == "attribute":
                obj, attr = f.child_by_field_name("object"), f.child_by_field_name("attribute").text.decode()
                out.append(f"{obj.text.decode()}.{attr}" if obj.text in (b"self", b"cls") else f"x.{attr}")
        stack.extend(reversed(n.children))
    return list(dict.fromkeys(out))


def _imports(root) -> list[str]:
    modules, stack = [], [root]
    while stack:
        n = stack.pop()
        if n.type == "import_statement":
            for name in n.children_by_field_name("name"):
                target = name.child_by_field_name("name") if name.type == "aliased_import" else name
                modules.append(target.text.decode())
        elif n.type == "import_from_statement":
            modules.append(n.child_by_field_name("module_name").text.decode())
        else:
            stack.extend(reversed(n.children))
    return list(dict.fromkeys(modules))  # dedupe, keep source order
