from app import impact


def edge(source, target, kind):
    return {"source_id": source, "target_id": target, "kind": kind}


# file a.py contains f; g (in b.py) calls f; b.py imports a.py; c.py imports b.py
EDGES = [
    edge("a.py", "f", "contains"),
    edge("b.py", "g", "contains"),
    edge("g", "f", "calls"),
    edge("b.py", "a.py", "imports"),
    edge("c.py", "b.py", "imports"),
]


def test_walks_edges_backwards_closest_first():
    found = impact.blast_radius("f", EDGES)
    assert [(n["id"], n["hops"], n["via"], n["from"]) for n in found] == [
        ("a.py", 1, "contains", "f"),
        ("g", 1, "calls", "f"),
        ("b.py", 2, "imports", "a.py"),
        ("c.py", 3, "imports", "b.py"),
    ]


def test_never_follows_edges_forwards():
    assert impact.blast_radius("c.py", EDGES) == []  # nothing depends on c.py


def test_stops_at_max_hops():
    assert [n["id"] for n in impact.blast_radius("f", EDGES, max_hops=1)] == ["a.py", "g"]


def test_stops_at_limit():
    assert len(impact.blast_radius("f", EDGES, limit=2)) == 2


def test_cycles_terminate_and_skip_start():
    cyclic = [edge("x", "y", "imports"), edge("y", "x", "imports")]
    assert [n["id"] for n in impact.blast_radius("x", cyclic)] == ["y"]


def test_for_node_adds_node_details(monkeypatch):
    monkeypatch.setattr(impact.db, "list_edges", lambda repo_id, kind: [e for e in EDGES if e["kind"] == kind])
    names = {"a.py": "a.py", "g": "g", "b.py": "b.py", "c.py": "c.py"}
    monkeypatch.setattr(
        impact.db, "get_nodes_brief",
        lambda ids: [{"id": i, "kind": "file" if i.endswith(".py") else "function", "name": names[i], "path": "x.py"} for i in ids],
    )
    out = impact.for_node("r1", "f", max_hops=2)
    assert out["node_id"] == "f" and out["max_hops"] == 2 and out["truncated"] is False
    assert [(n["id"], n["kind"], n["hops"]) for n in out["affected"]] == [
        ("a.py", "file", 1), ("g", "function", 1), ("b.py", "file", 2),
    ]


def test_explain_maps_numbered_lines_to_ids(monkeypatch):
    seen = {}

    def llm(prompt, system):
        seen["prompt"] = prompt
        return "1: Calls f to build its value.\n[2] - Imports the module that holds f.\n9: out of range\nnoise"

    monkeypatch.setattr(impact, "ask_llm", llm)
    target = {"id": "f", "kind": "function", "name": "f", "path": "a.py", "code": "def f(): ..."}
    affected = [
        {"id": "g", "kind": "function", "name": "g", "path": "b.py", "via": "calls", "from": "f"},
        {"id": "b.py", "kind": "file", "name": "b.py", "path": "b.py", "via": "imports", "from": "a.py"},
    ]
    assert impact.explain(target, affected) == {
        "g": "Calls f to build its value.",
        "b.py": "Imports the module that holds f.",
    }
    assert "1. function g (b.py): calls f" in seen["prompt"]
    assert "2. file b.py (b.py): imports it" in seen["prompt"]  # a.py isn't in the list, so "it"


def test_explain_skips_the_llm_when_nothing_is_affected(monkeypatch):
    monkeypatch.setattr(impact, "ask_llm", lambda p, s: 1 / 0)
    assert impact.explain({"id": "f", "name": "f"}, []) == {}
