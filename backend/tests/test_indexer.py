from app import indexer
from app.parser import parse_file


def fake(monkeypatch, fetch):
    statuses, inserted, edges = [], [], []
    monkeypatch.setattr(indexer, "fetch_repo", fetch)
    monkeypatch.setattr(indexer.settings, "embedding_batch_size", 2)
    monkeypatch.setattr(indexer, "embed", lambda texts: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(indexer.db, "set_status", lambda rid, s, err=None: statuses.append((s, err)))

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
    nodes = [n for chunk, _ in inserted for n in chunk]
    assert [n.name for n in nodes] == ["a.py", "f", "C", "C.m"]
    assert [len(c) for c, _ in inserted] == [2, 2]  # batched
    assert all(len(c) == len(e) for c, e in inserted)
    assert edges == [("C", "C.m", "contains"), ("a.py", "C", "contains"), ("a.py", "f", "contains")]


def test_index_repo_failure_sets_failed(monkeypatch):
    def boom(url):
        raise ValueError("Not found on GitHub")

    statuses, inserted, _ = fake(monkeypatch, boom)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses == [("indexing", None), ("failed", "Not found on GitHub")]
    assert inserted == []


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
