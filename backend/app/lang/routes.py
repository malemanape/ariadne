"""Web routes of Express (JavaScript / TypeScript), Spring (Java) and Django's URLconf, read from the syntax tree.

Spring's annotations sit on the handler, so they become its `routes`, as FastAPI's decorators do. Express and Django
name a handler that is often in another file: each such line is a Registration, which the indexer joins across files.
FastAPI and Flask are in lang/python.py.
"""

import ast
import re
from functools import cache

from tree_sitter_language_pack import get_parser

from app.lang.base import Registration

parser = cache(get_parser)  # one per grammar


def _each(root, skip: tuple[str, ...] = ()):
    """Every named node under `root`, in source order, leaving out what is inside the `skip` types."""
    stack = [root]
    while stack:
        n = stack.pop()
        yield n
        if n.type not in skip:
            stack.extend(reversed(n.named_children))


def _text(node) -> str:
    return node.text.decode(errors="replace")


def _register(method: str, path: str, on: str, targets, node) -> Registration:
    return Registration(method, path, on, tuple(targets), node.start_point.row + 1, node.end_point.row + 1, _text(node))


def _args(call) -> list:
    args = call.child_by_field_name("arguments")
    return [a for a in args.named_children if a.type != "comment"] if args is not None and args.type in ("arguments", "argument_list") else []


# Express --------------------------------------------------------------------------------------------------------------

# Files without any of these have nothing to find here, and aren't parsed a second time.
JS_WORTH = re.compile(r"\bexports\b|\breq(?:uest)?\b|\.\s*(?:get|post|put|patch|delete|head|options|all|use)\s*\(")
JS_VERBS = {"get", "post", "put", "patch", "delete", "head", "options", "all"}
JS_FUNCTIONS = {"arrow_function", "function_expression", "generator_function"}
JS_HANDLERS = {"identifier", "member_expression", "call_expression", "array"} | JS_FUNCTIONS
EXPRESS = {("express", ""), ("express", "Router")}  # express() and Router(), as _js_ref names them
# An app or router made elsewhere: `module.exports = (app) => { app.get(...) }`. Other names could be anything (axios, a cache).
JS_GIVEN = {"app", "router", "this.app", "this.router"}


def js_functions(root) -> list[tuple[str, object]]:
    """(name, node) of functions the tags query misses: `exports.show = (req, res) => {}`, the members of
    `module.exports = { show() {} }`, and handlers in a wrapper (`const show = asyncHandler(async (req, res) => {})`)."""
    out = []
    for stmt in root.named_children:
        a = stmt.named_children[0] if stmt.type == "expression_statement" and stmt.named_children else None
        if a is not None and a.type == "assignment_expression":
            owner, _, name = _text(a.child_by_field_name("left")).rpartition(".")
            right = a.child_by_field_name("right")
            if owner in ("exports", "module.exports") and (right.type in JS_FUNCTIONS or _wrapped(right)):
                out.append((name, stmt))
            elif (owner, name) == ("module", "exports") and right.type == "object":
                for m in right.named_children:
                    if m.type == "method_definition":
                        out.append((_text(m.child_by_field_name("name")), m))
                    elif m.type == "pair" and ((v := m.child_by_field_name("value")).type in JS_FUNCTIONS or _wrapped(v)):
                        out.append((_text(m.child_by_field_name("key")).strip("'\""), m))
            continue
        declaration = stmt.child_by_field_name("declaration") if stmt.type == "export_statement" else stmt
        for d in declaration.named_children if declaration is not None and declaration.type in ("lexical_declaration", "variable_declaration") else ():
            if d.type == "variable_declarator" and (v := d.child_by_field_name("value")) is not None and _wrapped(v):
                out.append((_text(d.child_by_field_name("name")), stmt))
    return out


def _wrapped(value) -> bool:
    """`asyncHandler(async (req, res) => {})`: a request handler in a wrapper, not any callback."""
    args = _args(value) if value.type == "call_expression" else []
    if not args or args[-1].type not in JS_FUNCTIONS:
        return False
    params = args[-1].child_by_field_name("parameters")
    return params is not None and re.match(r"\(\s*_?req(uest)?\b", _text(params)) is not None


def express(root) -> list[Registration]:
    """`app.get("/x", auth, show)`, `router.route("/x").get(list).post(add)` and `app.use("/x", router)`."""
    names, routers, others = _js_names(root)

    def receiver(node) -> str:
        """The router a call is made on, as written, or "" if it isn't one."""
        name = _text(node) if node.type in ("identifier", "member_expression") else ""
        if name in routers:
            return name
        module = names.get(name, ("", ""))[0]
        return name if name in JS_GIVEN and name not in others and (not module or module.startswith(".")) else ""

    out = []
    for call in _each(root):
        f = call.child_by_field_name("function") if call.type == "call_expression" else None
        if f is None or f.type != "member_expression":
            continue
        verb, args = _text(f.child_by_field_name("property")), _args(call)
        if verb in JS_VERBS:
            at, paths = _js_chain(f.child_by_field_name("object"))
            if paths is None:
                paths, args = _js_paths(args[0]) if len(args) > 1 else None, args[1:]
            if paths and args and args[-1].type in JS_HANDLERS and (on := receiver(at)):
                method = "ANY" if verb == "all" else verb.upper()
                target = _js_handler(args[-1], names)
                out += [_register(method, p, on, [target] if target else [], call) for p in paths]
        elif verb == "use" and args and (on := receiver(_js_chain(f.child_by_field_name("object"))[0])):
            paths = _js_paths(args[0])
            for a in args[1:] if paths else args:
                # `usersRouter`, or `usersRouter(db)`: a function that makes it
                target = _js_ref(a, names) or (_js_ref(a.child_by_field_name("function"), names) if a.type == "call_expression" else None)
                if target:
                    out += [_register("", p, on, [target], call) for p in paths or [""]]
    return out


def _js_chain(node) -> tuple[object, list[str] | None]:
    """What a verb is called on -> (the router, the paths of its `.route("/x")` if it has one). Verbs can follow each other."""
    while node.type == "call_expression" and (f := node.child_by_field_name("function")).type == "member_expression":
        name = _text(f.child_by_field_name("property"))
        if name == "route":
            args = _args(node)
            return f.child_by_field_name("object"), (_js_paths(args[0]) if args else None) or []
        if name not in JS_VERBS and name != "use":
            break
        node = f.child_by_field_name("object")
    return node, None


def _js_string(node) -> str | None:
    if node.type == "string" or (node.type == "template_string" and not any(c.type == "template_substitution" for c in node.named_children)):
        return _text(node)[1:-1]
    return None


def _js_paths(node) -> list[str] | None:
    """`"/x"` or `["/x", "/y"]`, without the last slash, so a mount and what is under it join. None if it isn't a path."""
    # shortcut: a RegExp, a constant or a template with a value in it isn't read, so those routes are missing.
    found = [_js_string(n) for n in (node.named_children if node.type == "array" else [node])]
    if not found or not all(p is not None and p.startswith(("/", "*")) for p in found):
        return None
    return [p.rstrip("/") for p in found]


def _js_handler(node, names) -> tuple[str, str] | None:
    """The handler among a route's arguments: `show`, `users.show`, `[auth, show]`, `asyncHandler(show)`, `users.show.bind(users)`.
    None for a function written on the spot: the route's own code holds it."""
    while node is not None:
        if ref := _js_ref(node, names):
            return ref
        if node.type == "array":
            node = node.named_children[-1] if node.named_children else None
        elif node.type == "call_expression":
            f, args = node.child_by_field_name("function"), _args(node)
            if f.type == "member_expression" and _text(f.child_by_field_name("property")) == "bind":
                node = f.child_by_field_name("object")
            else:
                node = args[-1] if args else f
        else:
            return None
    return None


def _js_ref(node, names: dict[str, tuple[str, str]]) -> tuple[str, str] | None:
    """What an expression names, as (import, name in that file): `users.show` after `const users = require("./users")` ->
    ("./users", "show"). A name of this file has "" as its import."""
    props = []
    while node.type == "member_expression":
        props.append(_text(node.child_by_field_name("property")))
        node = node.child_by_field_name("object")
    if node.type in ("identifier", "this"):
        module, name = names.get(_text(node)) or ("", _text(node))
    elif node.type == "call_expression" and _text(node.child_by_field_name("function")) == "require":
        args = _args(node)
        module, name = _js_string(args[0]) if args else None, ""
        if module is None:
            return None
    else:
        return None
    return module, ".".join([name, *reversed(props)]).lstrip(".")


def _js_names(root) -> tuple[dict[str, tuple[str, str]], set[str], set[str]]:
    """(what each imported or assigned name stands for, the names of Express apps and routers, names made by other calls)."""
    # shortcut: one scope per file; a name used for two things in two functions counts as the last one.
    names, routers, others = {}, set(), set()
    for n in _each(root):
        if n.type == "import_statement" and (source := n.child_by_field_name("source")) is not None:
            module = _js_string(source) or ""
            for c in _each(n):
                if c.type == "import_specifier":
                    name = _text(c.child_by_field_name("name"))
                    names[_text(c.child_by_field_name("alias") or c.child_by_field_name("name"))] = (module, "" if name == "default" else name)
                elif c.type == "identifier" and c.parent.type in ("import_clause", "namespace_import"):
                    names[_text(c)] = (module, "")
            continue
        if n.type == "variable_declarator":
            left, right = n.child_by_field_name("name"), n.child_by_field_name("value")
        elif n.type == "assignment_expression":
            left, right = n.child_by_field_name("left"), n.child_by_field_name("right")
        else:
            continue
        if right is None:
            continue
        callee = {"call_expression": "function", "new_expression": "constructor"}.get(right.type)
        made = right.child_by_field_name(callee) if callee else None
        ref = _js_ref(right, names)
        maker = _js_ref(made, names) if made is not None and not ref else None
        if left.type == "object_pattern" and ref:  # const { show, list: all } = require("./users")
            for c in left.named_children:
                if c.type == "shorthand_property_identifier_pattern":
                    names[_text(c)] = (ref[0], f"{ref[1]}.{_text(c)}".lstrip("."))
                elif c.type == "pair_pattern":
                    names[_text(c.child_by_field_name("value"))] = (ref[0], f"{ref[1]}.{_text(c.child_by_field_name('key'))}".lstrip("."))
        elif maker in EXPRESS:
            routers.add(_text(left))
        elif made is not None and not ref:
            others.add(_text(left))
            if right.type == "new_expression" and maker:  # const users = new UserController()
                names[_text(left)] = maker
        elif ref and n.type == "variable_declarator":
            names[_text(left)] = ref
    return names, routers, others


# Spring ---------------------------------------------------------------------------------------------------------------

SPRING_WORTH = re.compile(r"@(?:[\w.]+\.)?(?:Get|Post|Put|Patch|Delete|Request)Mapping\b")
MAPPINGS = {"GetMapping": "GET", "PostMapping": "POST", "PutMapping": "PUT", "PatchMapping": "PATCH", "DeleteMapping": "DELETE", "RequestMapping": ""}


def spring(root) -> dict[tuple[int, str], list[tuple[str, str]]]:
    """{(first line, method name): [(METHOD, path)]} for the mapped methods of a controller, under their class's path."""
    # shortcut: classes only. An interface's mappings may describe someone else's API (a Feign client), so they are left out.
    out = {}
    for cls in _each(root):
        if cls.type != "class_declaration":
            continue
        prefixes = [p for name, args in _annotations(cls) if name == "RequestMapping" for p in _java_paths(args) or [""]] or [""]
        for m in cls.child_by_field_name("body").named_children:
            routes = [
                (method, "/" + _spring_join(prefix, path).lstrip("/"))
                for name, args in (_annotations(m) if m.type == "method_declaration" else ()) if name in MAPPINGS
                for prefix in prefixes for path in _java_paths(args) or ()
                for method in ([MAPPINGS[name]] if MAPPINGS[name] else _java_methods(args.get("method")))
            ]
            if routes:
                out[(m.start_point.row + 1, _text(m.child_by_field_name("name")))] = list(dict.fromkeys(routes))
    return out


def _spring_join(prefix: str, path: str) -> str:
    return f"{prefix.rstrip('/')}/{path.lstrip('/')}" if path else prefix


def _annotations(declaration):
    """(name, {argument: its value}) of each annotation; the one without a name is "value"."""
    modifiers = next((c for c in declaration.named_children if c.type == "modifiers"), None)
    for a in modifiers.named_children if modifiers is not None else ():
        if a.type in ("annotation", "marker_annotation"):
            args = {}
            for v in _args_of(a):
                if v.type == "element_value_pair":
                    args[_text(v.child_by_field_name("key"))] = v.child_by_field_name("value")
                else:
                    args["value"] = v
            yield _text(a.child_by_field_name("name")).rpartition(".")[2], args


def _args_of(annotation) -> list:
    args = annotation.child_by_field_name("arguments")
    return [a for a in args.named_children if "comment" not in a.type] if args is not None else []


def _java_items(node) -> list:
    return [c for c in node.named_children if "comment" not in c.type] if node.type == "element_value_array_initializer" else [node]


def _java_paths(args: dict) -> list[str] | None:
    """The paths of a mapping, [""] if it has none; None if one is a constant, whose value isn't known here."""
    node = args.get("value") or args.get("path")
    if node is None:
        return [""]
    items = _java_items(node)
    return [_text(i)[1:-1] for i in items] if all(i.type == "string_literal" for i in items) else None


def _java_methods(node) -> list[str]:
    """`RequestMethod.POST` or `{GET, POST}`; a mapping that names none answers any."""
    return [_text(i).rpartition(".")[2] for i in _java_items(node)] if node is not None else ["ANY"]


# Django ---------------------------------------------------------------------------------------------------------------

DJANGO_ROUTES = {"path", "re_path", "url"}


def django(root) -> list[Registration]:
    """`path("x/", views.show)`, `re_path(r"^x/$", ...)`, `url(...)` and `include(...)` in a file's URL lists. Django leaves
    the HTTP method to the view, so the method is ANY."""
    # shortcut: lists built in a function (an admin's get_urls) and Django REST framework's router.register aren't read.
    names, stars = _py_names(root)

    def django_name(call) -> str:
        """"path", "include", ... for a call to one of Django's own, whatever it was imported as."""
        f = call.child_by_field_name("function") if call.type == "call" else None
        if f is None or f.type not in ("identifier", "attribute"):
            return ""
        head, _, rest = _text(f).partition(".")
        full = f"{names.get(head, '')}.{rest}".rstrip(".")
        return full.rpartition(".")[2] if full.startswith(("django.urls.", "django.conf.urls.")) else ""

    out = []
    for a in _each(root, skip=("function_definition",)):
        if a.type not in ("assignment", "augmented_assignment") or a.child_by_field_name("left").type != "identifier" or a.child_by_field_name("right") is None:
            continue
        todo = [(a.child_by_field_name("right"), "")]  # (code that may hold routes, the path it is under)
        while todo:
            n, prefix = todo.pop()
            kind = django_name(n)
            if kind not in DJANGO_ROUTES:
                todo.extend((c, prefix) for c in reversed(n.named_children))
                continue
            args = [c for c in _args(n) if c.type != "keyword_argument"]
            named = {_text(c.child_by_field_name("name")): c.child_by_field_name("value") for c in _args(n) if c.type == "keyword_argument"}
            route = args[0] if args else named.get("route") or named.get("regex")
            view = args[1] if len(args) > 1 else named.get("view")
            path = _py_string(route) if route is not None else None
            if path is None or view is None:
                continue
            path = prefix + (path if kind == "path" else path.removeprefix("^").removesuffix("$"))
            on = _text(a.child_by_field_name("left"))
            if django_name(view) != "include":
                out.append(_register("ANY", path, on, _py_view(view, names, stars), n))
                continue
            inner = next(iter(_args(view)), None)
            if inner is not None and inner.type == "tuple" and inner.named_children:  # include((patterns, "app"))
                inner = inner.named_children[0]
            if inner is None:
                continue
            if inner.type == "list":
                todo.append((inner, path))
            elif module := _py_string(inner):
                out.append(_register("", path, on, [(module, "")], n))
            elif inner.type in ("identifier", "attribute"):
                out.append(_register("", path, on, _py_targets(_text(inner), names, []), n))
    return out


def _py_string(node) -> str | None:
    try:
        value = ast.literal_eval(_text(node)) if node.type == "string" else None
    except (ValueError, SyntaxError):
        return None
    return value if isinstance(value, str) else None  # not bytes


def _py_view(node, names, stars) -> tuple[tuple[str, str], ...]:
    """`views.show`, `Show.as_view()` (its class), `login_required(views.show)`, `cache_page(60)(views.show)`."""
    while node.type == "call":
        f = node.child_by_field_name("function")
        if f.type == "attribute" and _text(f.child_by_field_name("attribute")) == "as_view":
            node = f.child_by_field_name("object")
        else:
            args = [c for c in _args(node) if c.type != "keyword_argument"]
            node = args[-1] if args else f
    return _py_targets(_text(node), names, stars) if node.type in ("identifier", "attribute") else ()


def _py_targets(name: str, names: dict[str, str], stars: list[str]) -> tuple[tuple[str, str], ...]:
    """Each way to split a dotted name into a module and a name in it, longest module first: only the repo's files tell
    whether `from shop import views` brings a module or a class."""
    head, dot, rest = name.partition(".")
    if head not in names:
        return (("", name), *((module, name) for module in stars))
    full = names[head] + dot + rest
    parts = full.lstrip(".").split(".")
    dots = full[: len(full) - len(full.lstrip("."))]
    return tuple((dots + ".".join(parts[:k]), ".".join(parts[k:])) for k in range(len(parts), 0 if not dots else -1, -1))


def _py_names(root) -> tuple[dict[str, str], list[str]]:
    """({name: what it was imported as, dotted from its module}, modules imported with *)."""
    names, stars = {}, []
    for n in _each(root, skip=("function_definition",)):
        if n.type not in ("import_statement", "import_from_statement"):
            continue
        source = n.child_by_field_name("module_name")
        module = _text(source) if source is not None else ""
        if any(c.type == "wildcard_import" for c in n.named_children):
            stars.append(module)
        for c in n.children_by_field_name("name"):
            alias = c.child_by_field_name("alias") if c.type == "aliased_import" else None
            name = _text(c.child_by_field_name("name") if alias is not None else c)
            if source is not None:
                names[_text(alias) if alias is not None else name] = module + ("" if module.endswith(".") else ".") + name
            elif alias is not None:
                names[_text(alias)] = name
            else:
                names[name.partition(".")[0]] = name.partition(".")[0]
    return names, stars
