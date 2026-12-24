import threading
import time
from queue import SimpleQueue
from types import SimpleNamespace

import httpx

from app import indexer
from app.github import TooBig
from app.lang import generic
from app.parser import parse_file


def fake(monkeypatch, fetch):
    statuses, inserted, edges = [], [], []
    monkeypatch.setattr(indexer, "fetch_repo", fetch)
    monkeypatch.setattr(indexer.settings, "embedding_batch_size", 2)
    monkeypatch.setattr(indexer, "embed", lambda texts: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(indexer.db, "set_status", lambda rid, s, err=None: statuses.append((s, err)))
    monkeypatch.setattr(indexer.db, "set_progress", lambda rid, p: None)
    monkeypatch.setattr(indexer.db, "set_commit", lambda rid, commit: None)

    def insert_nodes(rid, nodes, embs):
        inserted.append((nodes, embs))
        return [n.name for n in nodes]  # names as ids keep assertions readable

    monkeypatch.setattr(indexer.db, "insert_nodes", insert_nodes)
    monkeypatch.setattr(indexer.db, "insert_edges", lambda rid, e: edges.extend(e))
    return statuses, inserted, edges


def test_index_repo_ends_ready(monkeypatch):
    files = {"a.py": "def f():\n    pass\n\nclass C:\n    def m(self): ...\n"}
    statuses, inserted, edges = fake(monkeypatch, lambda url: ("main", files))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses == [("indexing", None), ("ready", None)]
    assert indexer.PROGRESS["r1"] == {"stage": "ready"}
    nodes =[n for chunk, _ in inserted for n in chunk]
    assert [n.name for n in nodes] == ["a.py", "f", "C", "C.m"]
    assert [len(c) for c, _ in inserted] == [2, 2]  # batched
    assert all(len(c) == len(e) for c, e in inserted)
    assert edges == [("C", "C.m", "contains"), ("a.py", "C", "contains"), ("a.py", "f", "contains")]


def test_progress_is_saved_and_a_db_without_the_column_still_indexes(monkeypatch):
    statuses, _, _ = fake(monkeypatch, lambda url: ("main", {"a.py": "x = 1\n"}))
    saved = []
    monkeypatch.setattr(indexer.db, "set_progress", lambda rid, p: saved.append(p["stage"]))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert saved == ["fetching", "parsing", "embedding", "linking"]

    def no_column(rid, p):
        raise httpx.HTTPStatusError("400", request=httpx.Request("PATCH", "http://sb"), response=httpx.Response(400))

    monkeypatch.setattr(indexer.db, "set_progress", no_column)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)


def test_the_queue_runs_one_job_at_a_time_and_survives_a_crash(monkeypatch):
    log, done = [], threading.Event()

    def job(repo_id, url):
        log.append(f"start {repo_id}")
        if repo_id == "a":
            time.sleep(0.05)
            log.append("end a")
            raise httpx.ConnectError("db down")
        done.set()

    monkeypatch.setattr(indexer, "index_repo", job)
    monkeypatch.setattr(indexer, "_jobs", SimpleQueue())  # this worker outlives the test: keep it off the real queue
    indexer.enqueue("a", "u")
    indexer.enqueue("b", "u")
    indexer.start_worker()
    assert done.wait(5) and log == ["start a", "end a", "start b"]


def test_recover_fails_unfinished_repos_and_survives_a_db_that_is_down(monkeypatch):
    seen, dropped = [], []
    monkeypatch.setattr(indexer.db, "fail_unfinished", seen.append)
    monkeypatch.setattr(indexer.db, "drop_staging", lambda: dropped.append(True))
    indexer.recover()
    assert seen == [indexer.RESTARTED] and "Try again" in seen[0]
    assert dropped == [True]  # what a refresh cut off by the restart had collected

    def down(*_):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(indexer.db, "fail_unfinished", down)
    monkeypatch.setattr(indexer.db, "drop_staging", down)
    indexer.recover()  # no raise: the server must still start


def test_index_repo_failure_sets_failed(monkeypatch):
    def boom(url):
        raise ValueError("Not found on GitHub")

    statuses, inserted, _ = fake(monkeypatch, boom)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses == [("indexing", None), ("failed", "Not found on GitHub")]
    assert indexer.PROGRESS["r1"] == {"stage": "failed", "error": "Not found on GitHub"}
    assert inserted == []


def test_index_repo_too_big_offers_its_parts(monkeypatch):
    parts = [{"path": "src", "files": 30_000}]

    def huge(url):
        raise TooBig(30_500, parts)

    statuses, inserted, _ = fake(monkeypatch, huge)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1][0] == "failed" and inserted == []
    assert indexer.PROGRESS["r1"]["parts"] == parts


def test_index_repo_without_python_files_fails(monkeypatch):
    statuses, inserted, _ = fake(monkeypatch, lambda url: ("main", {}))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1][0] == "failed"
    assert "No readable text files" in statuses[-1][1]
    assert inserted == []


def test_build_edges_resolves_calls():
    files = {
        "pkg/util.py": "def helper():\n    pass\n",
        "pkg/main.py": (
            "from .util import helper\nfrom . import util\nimport os\n\n"
            "def run():\n    helper()\n    util.helper()\n    os.getcwd()\n    local()\n    run()\n\n"
            "def local():\n    pass\n\n"
            "class Job:\n    def start(self):\n        self.step()\n        self.missing()\n\n    def step(self):\n        pass\n"
        ),
    }
    nodes = [n for p, s in files.items() for n in parse_file(p, s)]
    ids = [f"{n.path}:{n.name}" for n in nodes]
    calls = {(s, t) for s, t, k in indexer.build_edges(nodes, ids) if k == "calls"}
    assert calls == {
        ("pkg/main.py:run", "pkg/util.py:helper"),  # helper() via `from .util import helper`; util.helper() too
        ("pkg/main.py:run", "pkg/main.py:local"),  # same file; os.getcwd() and recursion give nothing
        ("pkg/main.py:Job.start", "pkg/main.py:Job.step"),  # self.step(); self.missing() gives nothing
    }


def test_index_repo_survives_db_without_call_edges(monkeypatch):
    files = {"a.py": "def f():\n    g()\n\ndef g():\n    pass\n"}
    statuses, _, _ = fake(monkeypatch, lambda url: ("main", files))

    def insert_edges(rid, edges):
        if any(k == "calls" for _, _, k in edges):
            req = httpx.Request("POST", "http://sb/edges")
            raise httpx.HTTPStatusError("400", request=req, response=httpx.Response(400, request=req))

    monkeypatch.setattr(indexer.db, "insert_edges", insert_edges)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)


def test_build_edges_resolves_imports():
    files = {
        "__init__.py": "",
        "src/pkg/__init__.py": "from .signer import Signer\nfrom . import util\n",
        "src/pkg/signer.py": "import os\nimport pkg.util\nfrom .. import top\n",
        "src/pkg/util.py": "from pkg import signer\nfrom .missing import x\n",
        "src/pkg/sub/deep.py": "from ..util import helper\nfrom ... import nothing\nimport pkg\n",
        "src/top.py": "",  # `from .. import top` gives no edge: only ".." is recorded
    }
    nodes = [n for p, s in files.items() for n in parse_file(p, s)]
    imports = {(s, t) for s, t, k in indexer.build_edges(nodes, [n.path for n in nodes]) if k == "imports"}
    assert imports == {
        ("src/pkg/__init__.py", "src/pkg/signer.py"),  # from .signer
        ("src/pkg/signer.py", "src/pkg/util.py"),  # import pkg.util (src/ layout)
        ("src/pkg/util.py", "src/pkg/__init__.py"),  # from pkg import signer -> the package
        ("src/pkg/sub/deep.py", "src/pkg/util.py"),  # from ..util
        ("src/pkg/sub/deep.py", "src/pkg/__init__.py"),  # import pkg
    }


def test_build_edges_reads_go_mod_and_tsconfig(monkeypatch):
    # No structure, so no grammar is downloaded: file nodes carry the imports.
    monkeypatch.setattr(generic.pack, "process", lambda source, config: SimpleNamespace(structure=[], symbols=[]))
    files = {
        "go.mod": "module example.com/app\n",
        "app.go": "package app\n",
        "cmd/main.go": 'package main\n\nimport "example.com/app"\n',
        "web/tsconfig.json": '{"compilerOptions": {"paths": {"@/*": ["./src/*"]}}}',
        "web/src/main.ts": 'import { api } from "@/api"\n',
        "web/src/api.ts": "",
        "java/acme/Cart.java": "package acme;\nclass Cart { Item item; }\n",
        "java/acme/Item.java": "package acme;\nclass Item {}\n",
    }
    nodes = [n for p, s in files.items() for n in parse_file(p, s)]
    imports = {(s, t) for s, t, k in indexer.build_edges(nodes, [f"{n.path}#{n.name}" if n.kind != "file" else n.path for n in nodes]) if k == "imports"}
    assert imports == {
        ("cmd/main.go", "app.go"), ("web/src/main.ts", "web/src/api.ts"), ("java/acme/Cart.java", "java/acme/Item.java"),
    }


ROUTES_SRC = (
    "from fastapi import APIRouter\nrouter = APIRouter()\n\n"
    "@router.get(\"/users\")\ndef list_users():\n    return load()\n\n"
    "def load():\n    return []\n"
)


def test_route_nodes_and_handles_edges():
    nodes = parse_file("api.py", ROUTES_SRC)
    routes = indexer.route_nodes(nodes)
    assert [(r.kind, r.name, r.handler, r.start_line) for r in routes] == [("route", "GET /users", "list_users", 4)]
    edges = indexer.build_edges(nodes + routes, [f"{n.kind}:{n.name}" for n in nodes + routes])
    assert ("route:GET /users", "function:list_users", "handles") in edges
    assert ("file:api.py", "route:GET /users", "contains") in edges
    assert ("function:list_users", "function:load", "calls") in edges


def test_index_repo_inserts_routes_after_other_nodes(monkeypatch):
    statuses, inserted, edges = fake(monkeypatch, lambda url: ("main", {"api.py": ROUTES_SRC}))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)
    assert [n.kind for n in inserted[-1][0]] == ["route"]
    assert ("GET /users", "list_users", "handles") in edges


def test_index_repo_survives_db_without_routes(monkeypatch):
    statuses, _, edges = fake(monkeypatch, lambda url: ("main", {"api.py": ROUTES_SRC}))
    real = indexer.db.insert_nodes

    def insert_nodes(rid, nodes, embs):
        if any(n.kind == "route" for n in nodes):
            req = httpx.Request("POST", "http://sb/nodes")
            raise httpx.HTTPStatusError("400", request=req, response=httpx.Response(400, request=req))
        return real(rid, nodes, embs)

    monkeypatch.setattr(indexer.db, "insert_nodes", insert_nodes)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)
    assert not any(k == "handles" for _, _, k in edges)


DOCS = {"README.txt": "Hello\n" + "word " * 2000, "docs/a.txt": "short"}


def test_text_only_repo_indexes_files_and_chunks(monkeypatch):
    statuses, inserted, edges = fake(monkeypatch, lambda url: ("main", DOCS))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)
    nodes = [n for chunk, _ in inserted for n in chunk]
    assert [n.kind for n in nodes][:2] == ["file", "file"]  # files first, chunks after
    assert {n.kind for n in nodes[2:]} == {"chunk"} and all(n.path == "README.txt" for n in nodes[2:])
    assert edges == []  # plain files: no structure, no edges


def test_index_repo_survives_db_without_chunks(monkeypatch):
    statuses, inserted, _ = fake(monkeypatch, lambda url: ("main", DOCS))
    real = indexer.db.insert_nodes

    def insert_nodes(rid, nodes, embs):
        if any(n.kind == "chunk" for n in nodes):
            req = httpx.Request("POST", "http://sb/nodes")
            raise httpx.HTTPStatusError("400", request=req, response=httpx.Response(400, request=req))
        return real(rid, nodes, embs)

    monkeypatch.setattr(indexer.db, "insert_nodes", insert_nodes)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)
    assert [n.kind for chunk, _ in inserted for n in chunk] == ["file", "file"]


def test_index_repo_survives_db_without_markdown_kinds(monkeypatch):
    files = {"README.md": "# A\nsee [b](b.md)\n", "b.md": "# B\n"}
    statuses, inserted, edges = fake(monkeypatch, lambda url: ("main", files))
    real = indexer.db.insert_nodes
    rejected = httpx.HTTPStatusError("400", request=httpx.Request("POST", "http://sb"), response=httpx.Response(400))

    def insert_nodes(rid, nodes, embs):
        if any(n.kind == "section" for n in nodes):
            raise rejected
        return real(rid, nodes, embs)

    def insert_edges(rid, batch):
        if any(k == "links" for *_, k in batch):
            raise rejected
        edges.extend(batch)

    monkeypatch.setattr(indexer.db, "insert_nodes", insert_nodes)
    monkeypatch.setattr(indexer.db, "insert_edges", insert_edges)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses[-1] == ("ready", None)
    assert [n.kind for chunk, _ in inserted for n in chunk] == ["file", "file"]


def test_classes_inherit_repo_bases_same_file_first_then_imported():
    from app.parser import parse_file
    src = {
        "a.py": "class Base: pass\nclass A(Base, mod.Mixin, metaclass=M): pass\nclass E(Exception): pass\n",
        "b.py": "from .a import Base\nclass B(Base):\n  pass\nclass Mixin(object): pass\n",
    }
    nodes = [n for p, s in src.items() for n in parse_file(p, s)]
    ids = [f"{n.path}:{n.name}" for n in nodes]
    assert [e for e in indexer.build_edges(nodes, ids) if e[2] == "inherits"] == [
        ("a.py:A", "a.py:Base", "inherits"), ("a.py:A", "b.py:Mixin", "inherits"), ("b.py:B", "a.py:Base", "inherits"),
    ]
