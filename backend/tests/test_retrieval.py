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

    monkeypatch.setattr(retrieval, "embed", lambda texts: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(retrieval.db, "match_nodes", match)
    monkeypatch.setattr(retrieval, "ask_llm", llm)

    out = retrieval.answer("r1", "How does signing work?")
    assert out == {
        "answer": "It signs.",
        "sources": [
            {"node_id": "n1", "file_path": "src/signer.py", "start_line": 10},
            {"node_id": "n2", "file_path": "a.py", "start_line": 1},
        ],
    }
    assert seen["match"] == ("r1", 768, retrieval.TOP_K)
    assert "[1] src/signer.py:10-20 (function sign)" in seen["prompt"]
    assert "Question: How does signing work?" in seen["prompt"]
    assert "x" * (retrieval.MAX_CODE_CHARS + 1) not in seen["prompt"]
