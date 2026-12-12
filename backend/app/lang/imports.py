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
