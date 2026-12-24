"""Imports per language: pull the imported names out of a file, and resolve each to a repo file (or None).

Each language: extract(source) -> imports as written; module_path(path) -> the key imports match on;
resolve(import, importer path, {key: path}) -> the repo file it means, or None (stdlib, packages, not found).
# shortcut: extraction is line regexes over the source, not tree-sitter queries; an import inside a comment or string
# can slip in (it then resolves to nothing, or rarely to a real file). Move to queries if graphs show false edges.

Go and JavaScript also have project(files) -> their resolve, knowing what the repo's go.mod / tsconfig.json files say.
"""

import json
import posixpath
import re
from functools import partial

# JavaScript / TypeScript --------------------------------------------------------------------------------------------

JS_IMPORT = re.compile(r"""(?:\bfrom|^\s*import|\brequire\s*\(|\bimport\s*\()\s*['"]([^'"\n]+)['"]""", re.MULTILINE)
JS_EXTS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts")


def js_extract(source: str) -> list[str]:
    """`import x from "./a"`, `import "./a"`, `export * from "./a"`, `require("./a")`, `import("./a")`."""
    return list(dict.fromkeys(JS_IMPORT.findall(source)))


def js_module_path(path: str) -> str:
    """'src/util.ts' -> 'src/util'; 'src/lib/index.js' -> 'src/lib' (a folder import finds its index)."""
    base = posixpath.splitext(path)[0]
    return base.removesuffix("/index") if base.endswith("/index") else base


def js_resolve(spec: str, importer: str, modules: dict[str, str], configs=()) -> str | None:
    """`configs`: from _js_aliases. A name no alias turns into a repo file is a package -> None."""
    if spec.startswith("."):
        return _js_file(posixpath.join(posixpath.dirname(importer), spec), modules)
    for folder, aliases in configs:
        if folder and not importer.startswith(folder + "/"):
            continue
        for pattern, targets in aliases:
            head, star, tail = pattern.partition("*")
            if spec == pattern or (star and len(spec) >= len(head + tail) and spec.startswith(head) and spec.endswith(tail)):
                rest = spec[len(head) : len(spec) - len(tail)]
                for target in targets:
                    if found := _js_file(target.replace("*", rest), modules):
                        return found
    return None


def _js_file(target: str, modules: dict[str, str]) -> str | None:
    target = posixpath.normpath(target)
    stem, ext = posixpath.splitext(target)
    key = stem if ext in JS_EXTS else target  # "./util.js" may be util.ts (TypeScript's ESM style)
    return modules.get(key.removesuffix("/index"))


TSCONFIG = re.compile(r"(^|/)[jt]sconfig(\.[^/]+)?\.json$")  # Vite keeps the aliases in tsconfig.app.json
# What tsconfig files have and JSON doesn't. Strings match too, to be kept; unclosed ones run to the end of the file.
JSON_COMMENT = re.compile(r'("(?:\\.|[^"\\])*"?)|//[^\n]*|/\*.*?(?:\*/|\Z)', re.DOTALL)
JSON_COMMA = re.compile(r'("(?:\\.|[^"\\])*"?)|,(?=\s*[}\]])', re.DOTALL)


def js_project(files: dict[str, str]):
    return partial(js_resolve, configs=_js_aliases(files))


def _js_aliases(files: dict[str, str]) -> list[tuple[str, list[tuple[str, list[str]]]]]:
    """Each tsconfig / jsconfig with `paths` or a `baseUrl` -> (its folder, [(pattern, targets from the repo root)]). The
    deepest folder comes first, so an importer meets its nearest config first, and in it the longest pattern."""
    # shortcut: `extends` isn't followed. A base config in a folder above is found anyway; one in a package or a sibling
    # folder isn't. Follow it if monorepo graphs miss edges.
    out = []
    for path, source in files.items():
        if not TSCONFIG.search(path):
            continue
        folder, options = posixpath.dirname(path), _compiler_options(source)
        base, paths = options.get("baseUrl"), options.get("paths")
        root = posixpath.join(folder, base) if isinstance(base, str) else folder
        aliases = [
            (pattern, [posixpath.join(root, t) for t in targets if isinstance(t, str)])
            for pattern, targets in (paths.items() if isinstance(paths, dict) else ()) if isinstance(targets, list)
        ]
        if isinstance(base, str):  # `import "components/Button"` counts from it, after the aliases
            aliases.append(("*", [posixpath.join(root, "*")]))
        if aliases:
            out.append((folder, sorted(aliases, key=lambda a: ("*" in a[0], -len(a[0].partition("*")[0])))))
    return sorted(out, key=lambda c: -len(c[0]))


def _compiler_options(source: str) -> dict:
    try:
        text = JSON_COMMENT.sub(lambda m: m.group(1) or " ", source.lstrip("\ufeff"))
        config = json.loads(JSON_COMMA.sub(lambda m: m.group(1) or "", text))
    except (ValueError, RecursionError):  # broken: no aliases, not a failed city
        return {}
    options = config.get("compilerOptions") if isinstance(config, dict) else None
    return options if isinstance(options, dict) else {}


# Java / Kotlin ------------------------------------------------------------------------------------------------------

JAVA_IMPORT = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?(?:\s+as\s+\w+)?\s*;?\s*$", re.MULTILINE)
# Comments and strings; unclosed ones run to the end of the line or file.
JAVA_NOISE = re.compile(
    r'//[^\n]*|/\*.*?(?:\*/|\Z)|""".*?(?:"""|\Z)|"(?:\\.|[^"\\\n])*"?|\'(?:\\.|[^\'\\\n])*\'?', re.DOTALL
)
JAVA_PACKAGE = re.compile(r"^[ \t]*package\s+([\w.]+)", re.MULTILINE)
JAVA_HEADER = re.compile(r"^[ \t]*(?:package|import)\b[^\n;]*", re.MULTILINE)
JAVA_DECLARED = re.compile(r"\b(?:class|interface|enum|record|object|typealias)\s+(\w+)")
JAVA_NAME = re.compile(r"(?<![\w.$])[A-Z]\w*")  # `Foo` in `new Foo()`, `List<Foo>`, `Foo.bar()`; not the B of `A.B`


def java_extract(source: str) -> list[str]:
    """`import a.b.C;`, `import static a.b.C.m;`, Kotlin's `import a.b.C as D`. Wildcards keep the package. Then the
    names that may be of the file's own package, which need no import: 'package a.b.Foo'."""
    # shortcut: by the usual spelling (types start with a capital) and by file name, so a second class in a file is missed.
    code = JAVA_NOISE.sub(" ", source)
    headers = [h.split() for h in JAVA_HEADER.findall(code)]
    # An imported name (or its alias) and a type declared here mean that one, not a namesake in the package.
    known = {h[-1].rpartition(".")[2] for h in headers} | set(JAVA_DECLARED.findall(code))
    package = m.group(1) + "." if (m := JAVA_PACKAGE.search(code)) else ""
    names = [f"package {package}{n}" for n in JAVA_NAME.findall(JAVA_HEADER.sub("", code)) if n not in known]
    return list(dict.fromkeys(JAVA_IMPORT.findall(source) + names))


def java_module_path(path: str) -> str:
    return posixpath.splitext(path)[0]  # src/main/java/com/acme/Foo


def java_resolve(name: str, importer: str, modules: dict[str, str]) -> str | None:
    """'com.acme.Foo' (or 'com.acme.Foo.bar', a static member) -> the file whose path ends in com/acme/Foo. A name of the
    file's own package -> the file next to it, else in the same package elsewhere (src/test -> src/main)."""
    if name.startswith("package "):
        package, _, simple = name[8:].rpartition(".")
        beside = modules.get(posixpath.join(posixpath.dirname(importer), simple))
        return beside or (_by_suffix(f"{package}.{simple}".replace(".", "/"), modules) if package else None)
    parts = name.split(".")
    for k in range(len(parts), 1, -1):  # longest first: a static import names a member after the class
        suffix = "/".join(parts[:k])
        if found := _by_suffix(suffix, modules):
            return found
    return None


def _by_suffix(suffix: str, modules: dict[str, str]) -> str | None:
    """The module whose key is `suffix` or ends in `/suffix`; the shortest if several (closest to a source root)."""
    matches = [p for key, p in modules.items() if key == suffix or key.endswith("/" + suffix)]
    return min(matches, key=len, default=None)


# Go -----------------------------------------------------------------------------------------------------------------

GO_BLOCK = re.compile(r"^\s*import\s*\((.*?)\)", re.MULTILINE | re.DOTALL)
GO_SINGLE = re.compile(r'^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"', re.MULTILINE)
GO_PATH = re.compile(r'"([^"]+)"')


def go_extract(source: str) -> list[str]:
    """`import "fmt"`, `import u "example.com/m/util"`, and every path in an `import ( ... )` block."""
    found = GO_SINGLE.findall(source) + [p for block in GO_BLOCK.findall(source) for p in GO_PATH.findall(block)]
    return list(dict.fromkeys(found))


def go_module_path(path: str) -> str:
    return posixpath.dirname(path)  # Go imports a package: the folder, not a file


GO_MODULE = re.compile(r'^[ \t]*module\s+"?([^\s"]+)', re.MULTILINE)


def go_project(files: dict[str, str]):
    mods = {p: m for p, source in files.items() if posixpath.basename(p) == "go.mod" and (m := GO_MODULE.search(source))}
    return partial(go_resolve, roots={m.group(1): posixpath.dirname(p) for p, m in mods.items()})


def go_resolve(path: str, importer: str, modules: dict[str, str], roots: dict[str, str] | None = None) -> str | None:
    """'example.com/m/internal/util' -> a file of that package's folder. `roots`: {module name: its go.mod's folder}, which
    also places the module's own root package ('example.com/m'). Without one: the repo folder the import ends with."""
    # shortcut: the edge goes to one file of the package (the last by path), not every file in it.
    if own := [m for m in roots or () if path == m or path.startswith(m + "/")]:
        module = max(own, key=len)  # a module can hold another
        return modules.get(posixpath.join(roots[module], path[len(module) + 1 :]).rstrip("/"))
    matches = [key for key in modules if key and (path == key or path.endswith("/" + key))]
    return modules[max(matches, key=len)] if matches else None


# Rust ---------------------------------------------------------------------------------------------------------------

RUST_USE = re.compile(r"^\s*(?:pub(?:\([\w:]+\))?\s+)?use\s+((?:crate|self|super)(?:::\w+)*)", re.MULTILINE)
RUST_MOD = re.compile(r"^\s*(?:pub(?:\([\w:]+\))?\s+)?mod\s+(\w+)\s*;", re.MULTILINE)


def rust_extract(source: str) -> list[str]:
    """`mod foo;` -> 'mod foo'; `use crate::a::b::{C, D};` -> 'crate::a::b'. External crates (`use serde::...`) skipped."""
    return list(dict.fromkeys([f"mod {m}" for m in RUST_MOD.findall(source)] + RUST_USE.findall(source)))


def rust_module_path(path: str) -> str:
    """The module a file is: 'src/a/b.rs' and 'src/a/b/mod.rs' -> 'src/a/b'; a crate root (lib.rs / main.rs) -> 'src'."""
    stem = posixpath.splitext(path)[0]
    if stem.endswith(("/mod", "/lib", "/main")) or stem in ("mod", "lib", "main"):
        return posixpath.dirname(stem)
    return stem


def rust_resolve(name: str, importer: str, modules: dict[str, str]) -> str | None:
    here = rust_module_path(importer)
    if name.startswith("mod "):  # a child module: here/foo.rs or here/foo/mod.rs
        return modules.get(posixpath.join(here, name[4:]))
    head, *parts = name.split("::")
    root = {"crate": _crate_root(importer), "self": here, "super": posixpath.dirname(here)}[head]
    for k in range(len(parts), 0, -1):  # longest prefix that is a module: crate::a::b::C -> a/b (C is an item in it)
        if found := modules.get(posixpath.join(root, *parts[:k])):
            return found
    return None


def _crate_root(path: str) -> str:
    """The folder holding the crate's lib.rs / main.rs: the `src` nearest above this file (workspaces have several)."""
    folders = path.split("/")[:-1]
    if "src" not in folders:
        return ""
    last = len(folders) - 1 - folders[::-1].index("src")
    return "/".join(folders[: last + 1])


# C / C++ ------------------------------------------------------------------------------------------------------------

C_INCLUDE = re.compile(r'^\s*#\s*include\s*"([^"]+)"', re.MULTILINE)


def c_extract(source: str) -> list[str]:
    """`#include "x.h"` only: `<...>` names system and library headers."""
    return list(dict.fromkeys(C_INCLUDE.findall(source)))


def c_module_path(path: str) -> str:
    return path  # includes name the file itself, extension and all


def c_resolve(header: str, importer: str, modules: dict[str, str]) -> str | None:
    """Next to the includer first (as compilers do), else any repo file ending in that path (an include/ dir)."""
    beside = posixpath.normpath(posixpath.join(posixpath.dirname(importer), header))
    return modules.get(beside) or _by_suffix(posixpath.normpath(header), modules)
