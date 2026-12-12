from pathlib import Path

from app import parser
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


ROUTES = """
from fastapi import APIRouter, FastAPI
from flask import Flask

app = FastAPI()
router = APIRouter()
web = Flask(__name__)


@app.get("/users")
def list_users():
    return []


@router.post("/users/{user_id}/ban", status_code=204)
async def ban(user_id: int):
    ...


@web.route("/login", methods=["GET", "POST"])
def login():
    ...


@web.route("/")
@cache.cached(timeout=60)
def home():
    ...


@app.websocket("/ws")
async def ws(socket):
    ...


@pytest.mark.parametrize("x", [1])
@functools.lru_cache()
def not_a_route(x):
    requests.get("/also-not-a-route")


class Views:
    @router.delete("/items/{i}")
    def remove(self, i):
        ...
"""


def test_route_decorators_are_recorded_on_their_functions():
    routes = {n.name: n.routes for n in parse_file("api.py", ROUTES) if n.kind == "function"}
    assert routes == {
        "list_users": [("GET", "/users")],
        "ban": [("POST", "/users/{user_id}/ban")],
        "login": [("GET", "/login"), ("POST", "/login")],
        "home": [("GET", "/")],
        "ws": [("WS", "/ws")],
        "not_a_route": [],
        "Views.remove": [("DELETE", "/items/{i}")],
    }


PREFIXED = """
from fastapi import APIRouter
from flask import Blueprint
import fastapi

items = APIRouter(prefix="/items", tags=["items"])
auth = Blueprint("auth", __name__, url_prefix="/auth/")
plain = fastapi.APIRouter()


@items.get("/{item_id}")
def read_item(item_id): ...


@items.post("")
def create_item(): ...


@auth.route("/login", methods=["POST"])
def login(): ...


@auth.route("/")
def auth_home(): ...


@plain.get("/health")
def health(): ...


@other.get("/x")
def unknown_router(): ...
"""


def test_router_prefixes_are_applied_like_each_framework_does():
    routes = {n.name: n.routes for n in parse_file("api.py", PREFIXED) if n.kind == "function"}
    assert routes == {
        "read_item": [("GET", "/items/{item_id}")],
        "create_item": [("POST", "/items")],  # FastAPI: prefix + "" is the prefix itself
        "login": [("POST", "/auth/login")],  # Flask: joins with exactly one slash
        "auth_home": [("GET", "/auth/")],
        "health": [("GET", "/health")],  # no prefix
        "unknown_router": [("GET", "/x")],  # router defined elsewhere: path as written
    }


def test_plain_file_is_one_node_with_no_structure():
    [node] = parse_file("docs/intro.md", "# Intro\n\nHello [x](y.md)\n")
    assert (node.kind, node.name, node.start_line, node.end_line, node.imports) == ("file", "docs/intro.md", 1, 3, [])


def test_long_plain_file_is_chunked_by_lines(monkeypatch):
    monkeypatch.setattr(parser, "CHUNK_CHARS", 20)
    source = "\n".join(f"line {i:02}" for i in range(1, 8))  # 7 lines of 7 chars + newline
    file_node, *chunks = parse_file("notes.txt", source)
    assert file_node.code == source
    assert [(c.kind, c.name, c.start_line, c.end_line) for c in chunks] == [
        ("chunk", "notes.txt:1-3", 1, 3), ("chunk", "notes.txt:4-6", 4, 6), ("chunk", "notes.txt:7-7", 7, 7),
    ]
    assert "\n".join(c.code for c in chunks) == source  # nothing lost or repeated
