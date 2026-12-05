from app import indexer


def fake(monkeypatch, fetch):
    statuses, inserted = [], []
    monkeypatch.setattr(indexer, "fetch_repo", fetch)
    monkeypatch.setattr(indexer, "BATCH_SIZE", 2)
    monkeypatch.setattr(indexer, "embed", lambda texts: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(indexer.db, "set_status", lambda rid, s, err=None: statuses.append((s, err)))
    monkeypatch.setattr(indexer.db, "insert_nodes", lambda rid, nodes, embs: inserted.append((nodes, embs)))
    return statuses, inserted


def test_index_repo_ends_ready(monkeypatch):
    files = {"a.py": "def f():\n    pass\n\nclass C:\n    def m(self): ...\n"}
    statuses, inserted = fake(monkeypatch, lambda url: ("main", files))
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses == [("indexing", None), ("ready", None)]
    nodes = [n for chunk, _ in inserted for n in chunk]
    assert [n.name for n in nodes] == ["a.py", "f", "C", "C.m"]
    assert [len(c) for c, _ in inserted] == [2, 2]  # batched
    assert all(len(c) == len(e) for c, e in inserted)


def test_index_repo_failure_sets_failed(monkeypatch):
    def boom(url):
        raise ValueError("Not found on GitHub")

    statuses, inserted = fake(monkeypatch, boom)
    indexer.index_repo("r1", "https://github.com/o/r")
    assert statuses == [("indexing", None), ("failed", "Not found on GitHub")]
    assert inserted == []
