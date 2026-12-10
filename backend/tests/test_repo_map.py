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
    out = repo_map.build(FILES, CLASSES, FUNCTIONS, CONTAINS, [{"source_id": "f2", "target_id": "f1", "kind": "imports"}])
    a, b = out["files"]
    assert (a["path"], a["lines"]) == ("a.py", 120)
    assert a["sections"] == [
        {"class": None, "functions": [{"id": "g", "name": "helper"}]},
        {"class": {"id": "c1", "name": "Signer"}, "functions": [{"id": "m1", "name": "sign"}, {"id": "m2", "name": "unsign"}]},
        {"class": {"id": "c2", "name": "Signer.Inner"}, "functions": [{"id": "m3", "name": "deep"}]},
    ]
    assert b["sections"] == [{"class": None, "functions": []}]  # an empty file still has a ground floor
    assert out["imports"] == [{"source_id": "f2", "target_id": "f1"}]


def test_no_empty_ground_floor_when_a_file_only_has_classes():
    out = repo_map.build(FILES[:1], CLASSES[1:], FUNCTIONS[1:3], CONTAINS[1:4], [])
    assert [s["class"]["name"] for s in out["files"][0]["sections"]] == ["Signer"]
