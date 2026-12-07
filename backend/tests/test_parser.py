from pathlib import Path

from app.parser import parse_file

SAMPLE = (Path(__file__).parent / "fixtures" / "sample.py").read_text()


def summary(nodes):
    return [(n.kind, n.name, n.start_line, n.end_line) for n in nodes]


def test_sample_nodes():
    nodes = parse_file("pkg/sample.py", SAMPLE)
    assert summary(nodes) == [
        ("file", "pkg/sample.py", 1, 42),
        ("function", "top", 9, 15),
        ("class", "Greeter", 18, 32),  # starts at the first decorator
        ("function", "Greeter.__init__", 23, 24),
        ("function", "Greeter.greet", 26, 28),
        ("class", "Greeter.Inner", 30, 32),
        ("function", "Greeter.Inner.deep", 31, 32),
        ("function", "fetch", 35, 37),
    ]
    assert all(n.path == "pkg/sample.py" for n in nodes)


def test_code_is_exact_source_slice():
    nodes = {n.name: n for n in parse_file("s.py", SAMPLE)}
    lines = SAMPLE.splitlines()
    for n in nodes.values():
        assert n.code.strip() == "\n".join(lines[n.start_line - 1 : n.end_line]).strip()
    assert nodes["Greeter.greet"].code.startswith("@property")
    assert nodes["fetch"].code.startswith("async def fetch")
    assert nodes["s.py"].code == SAMPLE


def test_imports_on_file_node_only():
    file_node, *defs = parse_file("s.py", SAMPLE)
    assert file_node.imports == [
        "os", "os.path", "json", "collections", ".", "..core.models", "re",
    ]
    assert all(d.imports == [] for d in defs)


def test_empty_and_broken_files_dont_crash():
    assert summary(parse_file("e.py", "")) == [("file", "e.py", 1, 1)]
    nodes = parse_file("b.py", "def ok():\n    pass\n\ndef broken(:\n")
    assert ("function", "ok", 1, 2) in summary(nodes)


def test_non_ascii_source():
    nodes = parse_file("u.py", 'x = "héllo ✓"\n\ndef f():\n    return "ü"\n')
    assert nodes[1].code == 'def f():\n    return "ü"'


def test_calls_are_recorded_on_functions_only():
    src = "class C:\n    x = f()\n\n    def m(self):\n        self.a(g(1), mod.sub.h())\n        cls.b()\n        self.a()\n"
    nodes = {n.name: n for n in parse_file("c.py", src)}
    assert nodes["C.m"].calls == ["self.a", "g", "x.h", "cls.b"]
    assert nodes["C"].calls == [] and nodes["c.py"].calls == []
