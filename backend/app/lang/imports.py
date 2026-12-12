"""Imports per language: pull the imported names out of a file, and resolve each to a repo file (or None).

Each language: extract(source) -> imports as written; module_path(path) -> the key imports match on;
resolve(import, importer path, {key: path}) -> the repo file it means, or None (stdlib, packages, not found).
# shortcut: extraction is line regexes over the source, not tree-sitter queries; an import inside a comment or string
# can slip in (it then resolves to nothing, or rarely to a real file). Move to queries if graphs show false edges.
"""

import posixpath
import re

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


def js_resolve(spec: str, importer: str, modules: dict[str, str]) -> str | None:
    if not spec.startswith("."):  # a package, or a path alias (tsconfig paths aren't read)
        return None
    target = posixpath.normpath(posixpath.join(posixpath.dirname(importer), spec))
    stem, ext = posixpath.splitext(target)
    return modules.get(stem if ext in JS_EXTS else target)  # "./util.js" may be util.ts (TypeScript's ESM style)


# Java / Kotlin ------------------------------------------------------------------------------------------------------

JAVA_IMPORT = re.compile(r"^\s*import\s+(?:static\s+)?([\w.]+?)(?:\.\*)?(?:\s+as\s+\w+)?\s*;?\s*$", re.MULTILINE)


def java_extract(source: str) -> list[str]:
    """`import a.b.C;`, `import static a.b.C.m;`, Kotlin's `import a.b.C as D`. Wildcards keep the package."""
    return list(dict.fromkeys(JAVA_IMPORT.findall(source)))


def java_module_path(path: str) -> str:
    return posixpath.splitext(path)[0]  # src/main/java/com/acme/Foo


def java_resolve(name: str, importer: str, modules: dict[str, str]) -> str | None:
    """'com.acme.Foo' (or 'com.acme.Foo.bar', a static member) -> the file whose path ends in com/acme/Foo."""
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


def go_resolve(path: str, importer: str, modules: dict[str, str]) -> str | None:
    """'example.com/m/internal/util' -> a file of the repo folder it ends with (internal/util); stdlib -> None."""
    # shortcut: the edge goes to one file of the package (the last by path), not every file in it.
    matches = [key for key in modules if key and (path == key or path.endswith("/" + key))]
    return modules[max(matches, key=len)] if matches else None
