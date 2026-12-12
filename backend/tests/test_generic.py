from types import SimpleNamespace as NS

from app.lang import generic
from app.parser import parse_file


def item(kind, name, start, end, *children, signature=None):
    return NS(kind=kind, name=name, span=NS(start_line=start, end_line=end), children=list(children), signature=signature)


def fake_process(structure, symbols=()):
    return lambda source, config: NS(structure=structure, symbols=list(symbols))


def test_js_classes_and_functions_nest_by_structure(monkeypatch):
    # The shapes tree-sitter-language-pack returns (0-based lines), faked so tests never download a grammar.
    monkeypatch.setattr(generic.pack, "process", fake_process([
        item("Class", "Greeter", 1, 4, item("Method", "constructor", 2, 2), item("Method", "greet", 3, 3)),
        item("Function", "helper", 5, 5),
        item("Module", "ns", 6, 8, item("Function", "inner", 7, 7)),
    ]))
    source = "\n".join(f"line {i}" for i in range(9))
    nodes = parse_file("src/greet.js", source)
    assert [(n.kind, n.name, n.start_line, n.end_line) for n in nodes] == [
        ("file", "src/greet.js", 1, 9),
        ("class", "Greeter", 2, 5),
        ("function", "Greeter.constructor", 3, 3),
        ("function", "Greeter.greet", 4, 4),
        ("function", "helper", 6, 6),
        ("function", "inner", 8, 8),  # a module only scopes; it is no node of its own
    ]
    assert nodes[1].code == "line 1\nline 2\nline 3\nline 4"


def test_rust_impl_methods_belong_to_their_type(monkeypatch):
    monkeypatch.setattr(generic.pack, "process", fake_process([
        item("Struct", "Point", 0, 0), item("Impl", "Point", 1, 1, item("Function", "new", 1, 1)), item("Trait", "Shape", 2, 2),
    ]))
    names = [(n.kind, n.name) for n in parse_file("src/lib.rs", "a\nb\nc")[1:]]
    assert names == [("class", "Point"), ("function", "Point.new"), ("class", "Shape")]


def test_go_types_from_symbols_and_methods_named_by_receiver(monkeypatch):
    source = "package main\ntype Server struct{}\nfunc (s *Server) Start() error { return nil }\nfunc main() {}"
    monkeypatch.setattr(generic.pack, "process", fake_process(
        [item("Method", "Start", 2, 2), item("Function", "main", 3, 3)],
        [NS(name="Server", kind="Type", span=NS(start_line=1, end_line=1)), NS(name="x", kind="Variable", span=NS(start_line=0, end_line=0))],
    ))
    names = [(n.kind, n.name) for n in parse_file("main.go", source)[1:]]
    assert names == [("class", "Server"), ("function", "Server.Start"), ("function", "main")]


def test_a_grammar_that_fails_leaves_just_the_file(monkeypatch):
    def boom(source, config):
        raise generic.pack.DownloadError("offline")

    monkeypatch.setattr(generic.pack, "process", boom)
    assert [n.kind for n in parse_file("app.ts", "let x = 1")] == ["file"]
