"""Each language's import extraction and resolution, on plain strings: no grammar, no network."""

from app.lang import imports as im


def resolve_all(extract, module_path, resolve, importer: str, source: str, paths: list[str]):
    modules = {module_path(p): p for p in paths}
    return [resolve(spec, importer, modules) for spec in extract(source)]


def test_js_ts_relative_imports_resolve_and_packages_do_not():
    source = (
        'import a from "./a";\nimport {\n  b,\n} from "../lib/b.js";\nimport "./side";\nexport * from "./re";\n'
        'const c = require("./c");\nconst d = await import("./d");\nimport React from "react";\n'
    )
    paths = ["src/a.ts", "lib/b.ts", "src/side.js", "src/re/index.ts", "src/c.cjs", "src/d.mjs"]
    assert im.js_extract(source) == ["./a", "../lib/b.js", "./side", "./re", "./c", "./d", "react"]
    assert resolve_all(im.js_extract, im.js_module_path, im.js_resolve, "src/main.ts", source, paths) == [
        "src/a.ts", "lib/b.ts", "src/side.js", "src/re/index.ts", "src/c.cjs", "src/d.mjs", None,
    ]
