"""Classes and functions for every other language tree-sitter-language-pack can parse.

Structure comes from the pack's tree-sitter extraction (built on each grammar's tags query), so every language gets
the same file -> class -> function shape. Imports, where a language has them (lang/imports.py), resolve to
repo files; calls aren't resolved for these languages yet.
"""

import logging
import posixpath
import re

import tree_sitter_language_pack as pack

from app.lang import imports, routes
from app.lang.base import LanguageSpec, Node, resolve_nothing

log = logging.getLogger(__name__)

CLASSES = {"Class", "Struct", "Interface", "Enum", "Trait"}
FUNCTIONS = {"Function", "Method"}
SCOPES = {"Impl", "Module", "Namespace"}  # hold definitions but aren't buildings themselves
GO_RECEIVER = re.compile(r"^func\s*\(\s*\w*\s*\*?\s*(\w+)")  # func (s *Server) Start() -> Server


# language -> (extract, module_path, resolve); languages missing here get no import edges.
IMPORTS = {
    "javascript": (imports.js_extract, imports.js_module_path, imports.js_resolve),
    "java": (imports.java_extract, imports.java_module_path, imports.java_resolve),
    "go": (imports.go_extract, imports.go_module_path, imports.go_resolve),
    "rust": (imports.rust_extract, imports.rust_module_path, imports.rust_resolve),
    "c": (imports.c_extract, imports.c_module_path, imports.c_resolve),
}
PROJECTS = {"javascript": imports.js_project, "go": imports.go_project}  # resolvers that read project files
# Files whose grammar differs from the spec they share: TS with JS, Kotlin with Java, C++ with C (they import each
# other's files).
GRAMMARS = {
    ".ts": "typescript", ".mts": "typescript", ".cts": "typescript", ".tsx": "tsx",
    ".kt": "kotlin", ".kts": "kotlin",
    ".cpp": "cpp", ".cc": "cpp", ".hpp": "cpp",
}


def spec(name: str) -> LanguageSpec:
    extract, module_path, resolve = IMPORTS.get(name, (_no_imports, _module_path, resolve_nothing))
    return LanguageSpec(
        name, lambda path, source: parse(name, path, source, extract), module_path, resolve, resolve_nothing, PROJECTS.get(name)
    )


def _grammar(language: str, path: str) -> str:
    return GRAMMARS.get(posixpath.splitext(path)[1], language)


def parse(language: str, path: str, source: str, extract=None) -> list[Node]:
    """Source -> [file node, then classes / functions in source order]; just the file node if the grammar fails."""
    lines = source.splitlines()
    file_node = Node("file", path, path, 1, max(1, len(lines)), source, (extract or _no_imports)(source))
    try:
        # shortcut: a grammar not yet cached is downloaded on first use; offline, those files index as plain text.
        grammar = _grammar(language, path)
        result = pack.process(source, pack.ProcessConfig(language=grammar, structure=True, symbols=True))
        # shortcut: Spring in Kotlin isn't read, as its tree has other names; add it when a Kotlin repo needs gates.
        worth = {"javascript": routes.JS_WORTH, "java": routes.SPRING_WORTH}.get(language) if grammar != "kotlin" else None
        root = routes.parser(grammar).parse(source.encode()).root_node if worth and worth.search(source) else None
    except (pack.Error, OSError, RuntimeError) as e:  # a grammar that will not load or parse: no structure, not a failure
        log.warning("No structure for %s (%s): %s", path, language, e)
        return [file_node]
    defs = list(_walk(result.structure, "", lines, path))
    if language == "go":
        defs = _go(defs, result.symbols, lines, path)
    if root is not None and language == "javascript":
        file_node.registers = routes.express(root)
        known = {(d.name.rpartition(".")[2], d.start_line) for d in defs}
        for name, n in routes.js_functions(root):
            start, end = n.start_point.row + 1, n.end_point.row + 1
            if (name, start) not in known:
                defs.append(Node("function", name, path, start, end, "\n".join(lines[start - 1 : end])))
    elif root is not None:
        mapped = routes.spring(root)
        for d in defs:
            if d.kind == "function":
                d.routes = mapped.get((d.start_line, d.name.rpartition(".")[2]), [])
    defs.sort(key=lambda n: (n.start_line, n.name))
    return [file_node, *defs]


def _walk(items, prefix: str, lines: list[str], path: str):
    for item in items:
        kind = str(item.kind)
        name = item.name or ""
        if kind in SCOPES:  # an impl's methods belong to its type: impl Point { fn new } -> Point.new
            yield from _walk(item.children, prefix + name + "." if kind == "Impl" and name else prefix, lines, path)
        elif name and (kind in CLASSES or kind in FUNCTIONS):
            yield _node("class" if kind in CLASSES else "function", prefix + name, item.span, lines, path)
            yield from _walk(item.children, prefix + name + ".", lines, path)


def _go(defs: list[Node], symbols, lines: list[str], path: str) -> list[Node]:
    """Go: struct / interface types come from symbols, and methods are named by their receiver type."""
    types = [_node("class", s.name, s.span, lines, path) for s in symbols if str(s.kind) in ("Type", "Interface")]
    for d in defs:
        if d.kind == "function" and (m := GO_RECEIVER.match(d.code)):
            d.name = f"{m.group(1)}.{d.name}"
    return types + defs


def _node(kind: str, name: str, span, lines: list[str], path: str) -> Node:
    start, end = span.start_line + 1, span.end_line + 1  # the pack counts lines from 0
    return Node(kind, name, path, start, end, "\n".join(lines[start - 1 : end]))


def _module_path(path: str) -> str:
    return posixpath.splitext(path)[0]


def _no_imports(_source: str) -> list[str]:
    return []
