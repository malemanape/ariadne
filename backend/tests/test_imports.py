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


def test_ts_path_aliases_resolve_by_the_nearest_tsconfig():
    paths = [
        "web/src/lib/api.ts", "web/src/ui/index.tsx", "web/src/ui/Button.tsx", "web/src/env.ts", "admin/app/lib/api.ts",
        "admin/app/page.tsx", "packages/ui/src/index.ts",
    ]
    configs = {
        "tsconfig.base.json": '{"compilerOptions": {"baseUrl": ".", "paths": {"@acme/ui": ["packages/ui/src/index.ts"]}}}',
        # Comments, trailing commas, and "/*" inside strings, as tsconfig files have them.
        "web/tsconfig.app.json": """{
          // the app
          "extends": "../tsconfig.base.json",
          "compilerOptions": { /* aliases */
            "paths": {"@/*": ["./missing/*", "./src/*"], "@/ui/*": ["./src/ui/*",], "~env": ["./src/env"],},
          },
        }""",
        "admin/jsconfig.json": '{"compilerOptions": {"baseUrl": "app"}}',
    }
    source = "".join(f'import "{s}";\n' for s in (
        "@/lib/api", "@/ui", "@/ui/Button.js", "~env", "@acme/ui", "react", "@/nope", "lib/api",
    ))
    resolve = im.js_project(configs)
    assert resolve_all(im.js_extract, im.js_module_path, resolve, "web/src/main.ts", source, paths) == [
        "web/src/lib/api.ts", "web/src/ui/index.tsx", "web/src/ui/Button.tsx", "web/src/env.ts", "packages/ui/src/index.ts",
        None, None, None,
    ]
    assert resolve_all(im.js_extract, im.js_module_path, resolve, "admin/app/page.tsx", source, paths) == [
        None, None, None, None, "packages/ui/src/index.ts", None, None, "admin/app/lib/api.ts",  # its own config, not web's
    ]


def test_a_broken_tsconfig_gives_no_aliases():
    odd = ["", "[]", "{", "[" * 100_000, '{"a": "b', '{"compilerOptions": []}', '{"compilerOptions": {"baseUrl": 1, "paths": {"@/*": "src/*", "~": [2]}}}']
    resolve = im.js_project({f"{i}/tsconfig.json": text for i, text in enumerate(odd)} | {"src/a.json": '{"compilerOptions": {"baseUrl": "."}}'})
    assert [resolve("@/a", f"{i}/main.ts", {f"{i}/src/a": "a.ts"}) for i in range(len(odd))] == [None] * len(odd)
    assert resolve("a", "src/main.ts", {"src/a": "src/a.ts"}) is None  # only a tsconfig or jsconfig counts


def test_java_same_package_names_resolve_without_an_import():
    source = """package com.acme.shop;
import com.other.Price;
import java.util.*;

/** Not {@link Ghost}. */
@Audited
class Cart extends Basket {
    List<Item> items; // nor Ghost
    String note = "Ghost";
    Outer.Ghost inner;
    Price price = Prices.of('"', new Item());
    static class Line {}
    Line first;
}
"""
    here = "app/src/main/java/com/acme/shop/"
    names = ["Cart", "Basket", "Item", "Prices", "Audited", "Price", "Line", "Ghost"]
    paths = [f"{here}{n}.java" for n in names] + ["lib/com/other/Price.java", "x/Basket.java"]
    found = resolve_all(im.java_extract, im.java_module_path, im.java_resolve, here + "Cart.java", source, paths)
    # Not Price (imported from elsewhere), Line (declared here), Ghost (in a comment, a string, or another type's).
    assert [p for p in found if p] == ["lib/com/other/Price.java", *(f"{here}{n}.java" for n in ("Audited", "Basket", "Item", "Prices"))]


def test_java_same_package_reaches_another_source_root():
    modules = {im.java_module_path(p): p for p in ["src/main/java/com/acme/Cart.java", "src/main/java/com/other/Item.java"]}
    names = im.java_extract("package com.acme;\nclass CartTest { Cart c; Item i; }")
    assert names == ["package com.acme.Cart", "package com.acme.Item"]
    assert [im.java_resolve(n, "src/test/java/com/acme/CartTest.java", modules) for n in names] == ["src/main/java/com/acme/Cart.java", None]
    # Kotlin, with an alias; and a file with no package sees only its own folder.
    assert im.java_extract("package a\nimport b.Real as Alias\nval x = Alias(Near())") == ["b.Real", "package a.Near"]
    assert im.java_resolve("package Cart", "Main.java", modules) is None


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


def test_go_mod_places_a_modules_root_package():
    source = 'import (\n\t"example.com/app/v2"\n\t"example.com/app/v2/store"\n\t"example.com/app/v2/tools"\n\t"example.com/app/v2/gone/store"\n\t"example.com/apple"\n)\n'
    paths = ["app.go", "store/store.go", "tools/tools.go", "cmd/main.go"]
    mods = {"go.mod": "// The app\nmodule example.com/app/v2 // v2\n\ngo 1.22\n", "tools/go.mod": 'module "example.com/app/v2/tools"\n'}
    assert resolve_all(im.go_extract, im.go_module_path, im.go_project(mods), "cmd/main.go", source, paths) == [
        "app.go", "store/store.go", "tools/tools.go", None, None,
    ]
    nested = im.go_project({"svc/go.mod": "module example.com/svc"})  # a module in a folder of the repo
    assert nested("example.com/svc", "svc/cmd/main.go", {"svc": "svc/svc.go", "": "root.go"}) == "svc/svc.go"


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
