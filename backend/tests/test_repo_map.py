import pytest

from app import repo_map


def node(i, kind, name, path, line):
    return {"id": i, "kind": kind, "name": name, "path": path, "start_line": line, "end_line": line + 5}


FILES = [node("f1", "file", "a.py", "a.py", 1) | {"end_line": 120}, node("f2", "file", "b.py", "b.py", 1)]
CLASSES = [node("c2", "class", "Signer.Inner", "a.py", 30), node("c1", "class", "Signer", "a.py", 10)]
FUNCTIONS = [
    node("g", "function", "helper", "a.py", 1),
    node("m2", "function", "Signer.unsign", "a.py", 20),
    node("m1", "function", "Signer.sign", "a.py", 12),
    node("m3", "function", "Signer.Inner.deep", "a.py", 31),
]
CONTAINS = [
    {"source_id": "f1", "target_id": "g"}, {"source_id": "f1", "target_id": "c1"},
    {"source_id": "c1", "target_id": "m2"}, {"source_id": "c1", "target_id": "m1"}, {"source_id": "c1", "target_id": "c2"},
    {"source_id": "c2", "target_id": "m3"},
]


def test_files_get_a_floor_per_class_and_a_room_per_function():
    out = repo_map.build(FILES, CLASSES, FUNCTIONS, CONTAINS, {"imports": [{"source_id": "f2", "target_id": "f1", "kind": "imports"}], "calls": []}, {"code": ["s1"]})
    a, b = out["files"]
    assert (a["path"], a["lines"]) == ("a.py", 120)
    assert a["sections"] == [
        {"class": None, "functions": [{"id": "g", "name": "helper"}]},
        {"class": {"id": "c1", "name": "Signer"}, "functions": [{"id": "m1", "name": "sign"}, {"id": "m2", "name": "unsign"}]},
        {"class": {"id": "c2", "name": "Signer.Inner"}, "functions": [{"id": "m3", "name": "deep"}]},
    ]
    assert b["sections"] == [{"class": None, "functions": []}]  # an empty file still has a ground floor
    assert out["imports"] == [{"source_id": "f2", "target_id": "f1"}]
    assert (out["calls"], out["code"]) == ([], ["s1"])


def test_routes_name_their_handler():
    routes = [node("r1", "route", "GET /x", "a.py", 1), node("r2", "route", "GET /lost", "a.py", 1)]
    out = repo_map.build(FILES[:1], [], FUNCTIONS[:1], CONTAINS[:1], {}, {}, routes, [{"source_id": "r1", "target_id": "g"}])
    assert out["routes"] == [
        {"id": "r1", "name": "GET /x", "path": "a.py", "handler": "g"}, {"id": "r2", "name": "GET /lost", "path": "a.py", "handler": None},
    ]


def test_a_gate_stands_by_its_handler_not_where_the_route_is_written():
    routes = [node("r1", "route", "ANY /x", "urls.py", 3), node("r2", "route", "ANY /y", "urls.py", 4)]
    handles = [{"source_id": "r1", "target_id": "g"}, {"source_id": "r2", "target_id": "c1"}]  # c1: a class view
    out = repo_map.build(FILES, CLASSES, FUNCTIONS, CONTAINS, {}, {}, routes, handles)
    assert [(r["path"], r["handler"]) for r in out["routes"]] == [("a.py", "g"), ("a.py", "c1")]


def test_deeper_doc_sections_share_their_top_headings_floor():
    sections = [node("s2", "section", "Use › v1.0", "a.md", 5), node("s3", "section", "Use › v1.0 › Keys", "a.md", 9)]
    contains = [{"source_id": "f", "target_id": "s1"}, {"source_id": "s1", "target_id": "s2"}, {"source_id": "s2", "target_id": "s3"}]
    out = repo_map.build([node("f", "file", "a.md", "a.md", 1)], [node("s1", "section", "Use", "a.md", 1)], sections, contains, {}, {})
    assert out["files"][0]["sections"] == [
        {"class": {"id": "s1", "name": "Use"}, "functions": [{"id": "s2", "name": "v1.0"}, {"id": "s3", "name": "Keys"}]},
    ]


@pytest.mark.parametrize(("path", "counts", "want"), [
    ("tests/test_app.py", (1, 3, 0), "tests"),  # tests win over classes
    ("pkg/app_test.go", (0, 2, 0), "tests"),
    ("src/App.test.tsx", (0, 1, 0), "tests"),
    ("src/Signer.spec.ts", (1, 0, 0), "tests"),
    ("src/main/FooTest.java", (1, 2, 0), "tests"),
    ("Api.Tests/ClientTests.cs", (1, 2, 0), "tests"),
    ("spec/user_spec.rb", (0, 1, 0), "tests"),
    ("web/__tests__/a.js", (0, 1, 0), "tests"),
    ("tests/README.md", (0, 0, 0), "docs"),  # the tests folder only turns code into training yards
    ("src/types.d.ts", (0, 0, 0), "types"),
    ("include/list.h", (0, 3, 0), "types"),
    ("src/shapes.ts", (2, 0, 2), "types"),  # only interfaces and enums
    ("src/shapes.ts", (2, 1, 2), "classes"),  # a function among them: real code
    ("db/schema.sql", (0, 0, 0), "data"),
    ("app/migrations/0001_init.py", (1, 0, 0), "data"),
    ("scripts/deploy.sh", (0, 2, 0), "scripts"),
    ("Makefile", (0, 0, 0), "scripts"),
    ("docker/Dockerfile", (0, 0, 0), "scripts"),
    ("web/index.html", (0, 0, 0), "pages"),
    ("src/App.vue", (0, 0, 0), "pages"),
    ("src/app.scss", (0, 0, 0), "styles"),
    ("pyproject.toml", (0, 0, 0), "config"),
    ("go.mod", (0, 0, 0), "config"),
    ("docs/guide.md", (2, 0, 0), "docs"),
    ("README", (0, 0, 0), "docs"),
    ("app/signer.py", (1, 2, 0), "classes"),
    ("cmd/util.go", (0, 4, 0), "functions"),
    ("LICENSE", (0, 0, 0), "other"),
    ("logo.png", (0, 0, 0), "other"),
    ("vendor/lib/", (0, 0, 0), "other"),
])
def test_category_follows_the_designs_order(path, counts, want):
    assert repo_map.category(path, *counts) == want


def test_each_file_carries_its_category():
    shape = node("i1", "class", "Shape", "b.ts", 1)
    files = [*FILES, node("f3", "file", "b.ts", "b.ts", 1)]
    out = repo_map.build(files, [*CLASSES, shape], FUNCTIONS, CONTAINS, {}, {"declarations": ["i1"]})
    assert [f["category"] for f in out["files"]] == ["classes", "functions", "types"]


def test_no_empty_ground_floor_when_a_file_only_has_classes():
    out = repo_map.build(FILES[:1], CLASSES[1:], FUNCTIONS[1:3], CONTAINS[1:4], {}, {})
    assert [s["class"]["name"] for s in out["files"][0]["sections"]] == ["Signer"]
