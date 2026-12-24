from app import retrieval


def test_answer_builds_prompt_and_sources(monkeypatch):
    seen = {}
    nodes = [
        {"id": "n1", "kind": "function", "name": "sign", "path": "src/signer.py", "start_line": 10, "end_line": 20, "code": "def sign(): ..."},
        {"id": "n2", "kind": "file", "name": "a.py", "path": "a.py", "start_line": 1, "end_line": 9, "code": "x" * 10_000},
    ]

    def match(repo_id, emb, k):
        seen["match"] = (repo_id, len(emb), k)
        return nodes

    def llm(prompt, system):
        seen["prompt"] = prompt
        return "It signs."

    monkeypatch.setattr(retrieval, "embed", lambda texts, timeout=None: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(retrieval.db, "match_nodes", match)
    monkeypatch.setattr(retrieval, "ask_llm", llm)
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: [{"source_id": "n2", "target_id": "n3", "kind": "imports"}])
    n3 = {"id": "n3", "kind": "file", "name": "b.py", "path": "b.py", "start_line": 1, "end_line": 5, "code": "y" * 10_000}
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [n3] if ids == ["n3"] else [])

    out = retrieval.answer("r1", "How does signing work?")
    assert out == {  # no citations: sources are the hits, no thread
        "answer": "It signs.",
        "sources": [
            {"node_id": "n1", "kind": "function", "name": "sign", "file_path": "src/signer.py", "start_line": 10, "end_line": 20},
            {"node_id": "n2", "kind": "file", "name": "a.py", "file_path": "a.py", "start_line": 1, "end_line": 9},
        ],
        "node_ids": [],
        "read": {"chunks": 3, "files": ["a.py", "b.py", "src/signer.py"]},  # the hits and their neighbour
    }
    assert seen["match"] == ("r1", 768, retrieval.TOP_K)
    assert "[1] src/signer.py:10-20 (function sign)" in seen["prompt"]
    assert "[3] b.py:1-5 (file b.py)" in seen["prompt"]
    assert "Question: How does signing work?" in seen["prompt"]
    assert "x" * (retrieval.MAX_CODE_CHARS + 1) not in seen["prompt"]
    assert "y" * (retrieval.NEIGHBOR_CODE_CHARS + 1) not in seen["prompt"]


def test_thread_orders_and_renumbers_citations():
    text, order = retrieval.thread("Load [3], then sign [1, 3]; see [9] and [3].", count=4)
    assert order == [3, 1]
    assert text == "Load [1], then sign [2, 1]; see [9] and [1]."  # [9] is no excerpt: left alone


def test_answer_returns_thread_node_ids(monkeypatch):
    nodes = [{"id": f"n{i}", "kind": "function", "name": f"f{i}", "path": "a.py", "start_line": i, "end_line": i, "code": ""} for i in (1, 2)]
    monkeypatch.setattr(retrieval, "embed", lambda texts, timeout=None: [[0.1] * 768])
    monkeypatch.setattr(retrieval.db, "match_nodes", lambda *a, **k: nodes)
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: [])
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [])
    monkeypatch.setattr(retrieval, "ask_llm", lambda p, s: "Starts in [2], ends in [1].")
    out = retrieval.answer("r1", "q")
    assert out["node_ids"] == ["n2", "n1"] and [s["node_id"] for s in out["sources"]] == ["n2", "n1"]
    assert out["answer"] == "Starts in [1], ends in [2]."


def test_neighbors_rank_by_links_and_skip_hits(monkeypatch):
    hits = [{"id": "h1"}, {"id": "h2"}]
    edges = [
        {"source_id": "h1", "target_id": "a", "kind": "imports"},
        {"source_id": "b", "target_id": "h1", "kind": "imports"},
        {"source_id": "b", "target_id": "h2", "kind": "contains"},  # b touches both hits -> first
        {"source_id": "h1", "target_id": "h2", "kind": "imports"},  # hit-to-hit: not a neighbour
    ]
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: edges)
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [{"id": i} for i in reversed(ids)])
    assert [n["id"] for n in retrieval.neighbors(hits)] == ["b", "a"]


def test_a_group_drops_numbers_that_are_no_excerpt():
    text, order = retrieval.thread("Load [3], then sign [1, 9].", count=4)
    assert order == [3, 1] and text == "Load [1], then sign [2]."


def test_a_slow_step_is_logged_by_name(monkeypatch, caplog):
    monkeypatch.setattr(retrieval, "SLOW", 0)
    monkeypatch.setattr(retrieval, "stream_llm", lambda p, s: iter(["a", "b"]))
    assert list(retrieval.stream(retrieval.Asked("p", [], []))) == ["a", "b"]
    assert [r.getMessage().split(" took")[0] for r in caplog.records] == ["Slow answer: first words from the LLM"]
