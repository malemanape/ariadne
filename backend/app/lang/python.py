"""Python: classes, functions, calls, imports and web routes (FastAPI / Flask here, Django in lang/routes.py) via tree-sitter."""

import ast
import posixpath

from tree_sitter_language_pack import get_parser

from app.lang.base import LanguageSpec, Node
from app.lang.routes import django

_parser = get_parser("python")
HTTP_VERBS = {"get", "post", "put", "patch", "delete", "head", "options"}  # @app.get("/x"), @router.post("/x")
ROUTE_VERBS = {"route", "api_route"}  # @app.route("/x", methods=[...]) (Flask), @router.api_route(...) (FastAPI)


def parse(path: str, source: str) -> list[Node]:
    """Python source -> [file node, then classes/functions in source order]."""
    data = source.encode()
    root = _parser.parse(data).root_node
    file_node = Node("file", path, path, 1, max(1, len(source.splitlines())), source, _imports(root))
    if "django" in source:
        file_node.registers = django(root)
    return [file_node, *_definitions(root, path, data, prefix="", routers=_routers(root))]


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
            refs=[("inherits", b) for b in _bases(d)] if kind == "class" else [],
        )
        if kind == "class":
            yield from _definitions(d.child_by_field_name("body"), path, data, prefix=name + ".", routers=routers)


def _bases(cls) -> list[str]:
    """`class A(Base, mod.Other, metaclass=M)` -> ["Base", "Other"]: base classes by their last name, `object` left out."""
    args = cls.child_by_field_name("superclasses")
    names = [a.text.decode().rpartition(".")[2] for a in (args.named_children if args else []) if a.type in ("identifier", "attribute")]
    return [n for n in names if n != "object"]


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


SPEC = LanguageSpec("python", parse, _module_path, _resolve, _resolve_call)
