from app import tour


def f(path):
    return {"id": path, "path": path}


def imp(src, dst):
    return {"source_id": src, "target_id": dst, "kind": "imports"}


FILES = [f(p) for p in ("pkg/__init__.py", "pkg/core.py", "pkg/util.py", "pkg/extra.py", "docs/conf.py", "setup.py")]
IMPORTS = [
    imp("pkg/__init__.py", "pkg/core.py"),
    imp("pkg/core.py", "pkg/util.py"),
    imp("pkg/extra.py", "pkg/util.py"),
    imp("docs/conf.py", "pkg/__init__.py"),
]


def test_entry_first_then_import_order():
    stops = tour.pick_stops(FILES, IMPORTS)
    assert [s["path"] for s in stops] == ["pkg/__init__.py", "pkg/core.py", "pkg/util.py", "pkg/extra.py"]


def test_skips_docs_and_setup():
    paths = [s["path"] for s in tour.pick_stops(FILES, IMPORTS)]
    assert "docs/conf.py" not in paths and "setup.py" not in paths


def test_named_entry_points_win_over_init():
    files = FILES + [f("pkg/cli.py")]
    assert tour.pick_stops(files, IMPORTS + [imp("pkg/cli.py", "pkg/core.py")])[0]["path"] == "pkg/cli.py"


def test_caps_stops_keeping_the_most_connected():
    stops = tour.pick_stops(FILES, IMPORTS, max_stops=2)
    assert [s["path"] for s in stops] == ["pkg/__init__.py", "pkg/util.py"]  # util is imported twice


def test_no_entry_point_still_tours_by_connections():
    files = [f("a.py"), f("b.py"), f("c.py")]
    assert tour.pick_stops(files, [imp("a.py", "b.py"), imp("c.py", "b.py")])[0]["path"] == "b.py"


def test_blurbs_map_numbered_lines(monkeypatch):
    seen = {}

    def llm(prompt, system):
        seen["prompt"] = prompt
        return "1: The public API.\n2) Core logic, used by the API.\n7: nope"

    monkeypatch.setattr(tour, "ask_llm", llm)
    stops = [{"id": "a", "path": "pkg/__init__.py", "code": "from .core import x"}, {"id": "b", "path": "pkg/core.py", "code": "y" * 5000}]
    assert tour.blurbs(stops) == {"a": "The public API.", "b": "Core logic, used by the API."}
    assert "1. pkg/__init__.py" in seen["prompt"] and "y" * (tour.BLURB_CODE_CHARS + 1) not in seen["prompt"]


def test_blurbs_skip_the_llm_without_stops(monkeypatch):
    monkeypatch.setattr(tour, "ask_llm", lambda p, s: 1 / 0)
    assert tour.blurbs([]) == {}
