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


def test_java_and_kotlin_imports_resolve_by_package_path():
    source = "package com.acme.app;\nimport com.acme.util.Strings;\nimport static com.acme.util.Maths.max;\nimport java.util.List;\nimport com.acme.model.*;\n"
    paths = ["src/main/java/com/acme/util/Strings.java", "src/main/java/com/acme/util/Maths.java", "src/main/kotlin/com/acme/model.kt"]
    assert im.java_extract(source) == ["com.acme.util.Strings", "com.acme.util.Maths.max", "java.util.List", "com.acme.model"]
    importer = "src/main/java/com/acme/app/App.java"
    assert resolve_all(im.java_extract, im.java_module_path, im.java_resolve, importer, source, paths) == [
        "src/main/java/com/acme/util/Strings.java", "src/main/java/com/acme/util/Maths.java", None,
        "src/main/kotlin/com/acme/model.kt",
    ]
    assert im.java_extract("import a.b.C\nimport d.E as F") == ["a.b.C", "d.E"]  # Kotlin: no semicolons, aliases


def test_go_imports_resolve_to_a_package_folder():
    source = 'package main\n\nimport "fmt"\nimport u "example.com/app/internal/util"\n\nimport (\n\t"os"\n\tdb "example.com/app/store"\n)\n'
    paths = ["internal/util/a.go", "internal/util/b.go", "store/store.go", "main.go"]
    assert im.go_extract(source) == ["fmt", "example.com/app/internal/util", "os", "example.com/app/store"]
    assert resolve_all(im.go_extract, im.go_module_path, im.go_resolve, "main.go", source, paths) == [
        None, "internal/util/b.go", None, "store/store.go",
    ]


def test_rust_mod_and_crate_self_super_paths_resolve():
    lib = "pub mod net;\nmod util;\nuse crate::net::http::Client;\nuse serde::Deserialize;\n"
    http = "use super::tcp;\nuse self::parse::{a, b};\nuse crate::util;\n"
    paths = ["src/lib.rs", "src/net/mod.rs", "src/net/http.rs", "src/net/tcp.rs", "src/net/http/parse.rs", "src/util.rs"]
    assert im.rust_extract(lib) == ["mod net", "mod util", "crate::net::http::Client"]
    assert resolve_all(im.rust_extract, im.rust_module_path, im.rust_resolve, "src/lib.rs", lib, paths) == [
        "src/net/mod.rs", "src/util.rs", "src/net/http.rs",
    ]
    assert resolve_all(im.rust_extract, im.rust_module_path, im.rust_resolve, "src/net/http.rs", http, paths) == [
        "src/net/tcp.rs", "src/net/http/parse.rs", "src/util.rs",
    ]


def test_c_and_cpp_quoted_includes_resolve_beside_then_by_path():
    source = '#include <stdio.h>\n#include "util.h"\n#include "core/types.hpp"\n#  include "../shared/log.h"\n#include "missing.h"\n'
    paths = ["src/util.h", "include/core/types.hpp", "shared/log.h", "src/main.cpp"]
    assert im.c_extract(source) == ["util.h", "core/types.hpp", "../shared/log.h", "missing.h"]
    assert resolve_all(im.c_extract, im.c_module_path, im.c_resolve, "src/main.cpp", source, paths) == [
        "src/util.h", "include/core/types.hpp", "shared/log.h", None,
    ]
