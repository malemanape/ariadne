import pytest

from app import retrieval


def node(name, start, end, path="a.py", kind="function"):
    return {"id": name, "kind": kind, "name": name, "path": path, "start_line": start, "end_line": end}


@pytest.mark.parametrize(("question", "names"), [
    ("What does want_bytes do?", ["want_bytes"]),
    ("Where is SignatureExpired raised, and __init__ called?", ["SignatureExpired", "__init__"]),
    ("How do `sign`, `load()` and unsign() differ from src/app/signer.py?", ["sign", "load", "unsign", "signer.py"]),
    ("Is Signer.sign the same as Signer.sign?", ["Signer.sign"]),
    ("How does HTTPServer start?", ["HTTPServer"]),
    ("How does the API sign URLs, e.g. a user's (short) links?", []),  # plain words are left to the similarity search
    ('Is `a|b"),(x` or `.*` safe?', []),  # nothing that means something to the database
])
def test_code_names(question, names):
    assert retrieval.code_names(question) == names


def test_by_keyword_puts_the_named_code_first_then_the_smallest_use():
    stub, real = node("S.load", 10, 11), node("load", 40, 60) | {"id": "real"}
    use, long_use = node("use", 70, 72), node("reload", 100, 190)
    route = node("GET /x", 70, 72, kind="route")  # the same lines as its handler: one of them is enough
    around = [node("S", 5, 65, kind="class"), node("a.py", 1, 200, kind="file")]  # they only contain the others
    elsewhere = node("b.py", 1, 200, path="b.py", kind="file")
    found = retrieval.by_keyword([*around, elsewhere, long_use, use, route, stub, real], ["load"])
    assert [n["id"] for n in found] == ["real", "S.load", "use", "reload", "b.py"]


def test_search_merges_similar_and_named_nodes(monkeypatch):
    similar = [node(f"s{i}", i, i, path="s.py") | {"code": "s"} for i in range(retrieval.FUSED)]
    named = [node("want_bytes", 1, 2), node("s20", 20, 20, path="s.py")]
    fetched = []

    def get_nodes(ids):
        fetched.extend(ids)
        return [n | {"code": "full"} for n in named if n["id"] in ids]

    monkeypatch.setattr(retrieval.db, "match_nodes", lambda repo_id, vector, k: similar[:k])
    monkeypatch.setattr(retrieval.db, "nodes_with_words", lambda repo_id, words: named if words == ["want_bytes"] else [])
    monkeypatch.setattr(retrieval.db, "get_nodes", get_nodes)
    hits = retrieval.search("r1", "What does want_bytes do?", [0.1])
    assert len(hits) == retrieval.TOP_K and all("code" in n for n in hits)
    assert [n["id"] for n in hits[:3]] == ["s20", "s0", "want_bytes"]  # in both lists: ahead of the best of either
    assert fetched == ["want_bytes"]  # the others came with their code


def test_a_question_that_names_no_code_is_searched_by_similarity_alone(monkeypatch):
    monkeypatch.setattr(retrieval.db, "match_nodes", lambda repo_id, vector, k: [k])
    monkeypatch.setattr(retrieval.db, "nodes_with_words", lambda *a: pytest.fail("searched by keyword"))
    assert retrieval.search("r1", "How does signing work?", [0.1]) == [retrieval.TOP_K]


def test_answer_builds_prompt_and_sources(monkeypatch):
    seen = {}
    nodes = [
        {"id": "n1", "kind": "function", "name": "sign", "path": "src/signer.py", "start_line": 10, "end_line": 20, "code": "def sign(): ..."},
        {"id": "n2", "kind": "file", "name": "a.py", "path": "a.py", "start_line": 1, "end_line": 9, "code": "x" * 10_000},
    ]

    def match(repo_id, emb, k):
        seen["match"] = (repo_id, len(emb), k)
        return nodes

    def llm(prompt, system, usage):
        seen["prompt"] = prompt
        usage["input_tokens"] = 900
        return "It signs."

    monkeypatch.setattr(retrieval, "embed", lambda texts, timeout=None: [[0.1] * 768 for _ in texts])
    monkeypatch.setattr(retrieval.db, "match_nodes", match)
    monkeypatch.setattr(retrieval, "ask_llm", llm)
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: [{"source_id": "n2", "target_id": "n3", "kind": "imports"}])
    n3 = {"id": "n3", "kind": "file", "name": "b.py", "path": "b.py", "start_line": 1, "end_line": 5, "code": "y" * 10_000}
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [n3] if ids == ["n3"] else [])

    out = retrieval.answer("r1", "How does signing work?")
    stats = out.pop("stats")
    assert set(stats) == {"embedding_ms", "search_ms", "input_tokens"} and stats["input_tokens"] == 900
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
    monkeypatch.setattr(retrieval, "ask_llm", lambda p, s, usage: "Starts in [2], ends in [1].")
    out = retrieval.answer("r1", "q")
    assert out["node_ids"] == ["n2", "n1"] and [s["node_id"] for s in out["sources"]] == ["n2", "n1"]
    assert out["answer"] == "Starts in [1], ends in [2]."


def test_neighbors_rank_by_links_and_skip_hits(monkeypatch):
    edges = [
        edge("h1", "imports", "a"),
        edge("b", "imports", "h1"),
        edge("b", "contains", "h2", source_kind="file"),  # b touches both hits -> first
        edge("h1", "imports", "h2"),  # hit-to-hit: not a neighbour
    ]
    assert neighbors_of(monkeypatch, ["h1", "h2"], edges) == ["b", "a"]


def test_what_the_visitor_looks_at_is_the_first_hit_and_its_neighbours_lead(monkeypatch):
    signer = node("Signer", 1, 9, path="signer.py", kind="class") | {"code": "class Signer"}
    similar = [node(f"s{i}", i, i) | {"code": ""} for i in range(retrieval.TOP_K)]
    edges = [edge("s0", "calls", f"c{i}") for i in range(9)] + [edge("s1", "calls", "c0"), edge("signer.py", "contains", "Signer", "file")]
    seen = {"found": [*similar[:3], signer, *similar[3:]]}
    monkeypatch.setattr(retrieval, "embed", lambda texts, timeout=None: seen.update(texts=texts) or [[0.1]])
    monkeypatch.setattr(retrieval.db, "match_nodes", lambda repo_id, vector, k: seen["found"][:k])
    monkeypatch.setattr(retrieval.db, "nodes_with_words", lambda repo_id, words: seen.update(words=words) or [])
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: edges)
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [node(i, n, n, path="b.py") | {"code": ""} for n, i in enumerate(ids)])

    for found in (seen["found"], similar):  # found by the search too, or not at all
        seen["found"] = found
        asked = retrieval.prepare("r1", "what does this do?", viewed=signer)
        assert [n["id"] for n in asked.hits] == ["Signer", *(f"s{i}" for i in range(retrieval.TOP_K - 1))]
        assert [n["id"] for n in asked.nodes[retrieval.TOP_K :]][:2] == ["signer.py", "c0"]  # though the others are worth more
    assert seen["texts"] == ["what does this do? (class `Signer`)"] and seen["words"] == ["Signer"]
    assert asked.prompt.startswith("Code excerpts:\n\n[1] signer.py:1-9 (class Signer)")
    assert "Question: what does this do?\n(The reader is looking at excerpt [1], the class Signer:" in asked.prompt


def edge(source, kind, target, source_kind="function"):
    return {"source_id": source, "target_id": target, "kind": kind, "source": {"kind": source_kind}}


def neighbors_of(monkeypatch, hits, edges, lines=None):
    """The neighbours' names. Every node is on lines of its own, except those given lines."""
    names = dict.fromkeys(hits + [e[end] for e in edges for end in ("source_id", "target_id")])
    nodes = {name: node(name, *(lines or {}).get(name, (i, i))) for i, name in enumerate(names, 1000)}
    monkeypatch.setattr(retrieval.db, "edges_touching", lambda ids: edges)
    monkeypatch.setattr(retrieval.db, "get_nodes", lambda ids: [nodes[i] for i in reversed(ids)])
    return [n["name"] for n in retrieval.neighbors([nodes[h] for h in hits])]


def test_neighbors_rank_by_the_type_of_link(monkeypatch):
    edges = [
        edge("file", "contains", "hit", source_kind="file"),
        edge("hit", "imports", "imported"),
        edge("Subclass", "inherits", "hit"),
        edge("caller", "calls", "hit"),
        edge("Class", "contains", "hit", source_kind="class"),
        edge("hit", "inherits", "Base"),
        edge("hit", "calls", "callee"),
    ]
    # Worth the same: in the order they came. The seventh, the file around it, is one too many.
    assert neighbors_of(monkeypatch, ["hit"], edges) == ["callee", "caller", "Class", "Base", "imported", "Subclass"]


def test_neighbors_worth_the_same_follow_the_best_hit(monkeypatch):
    edges = [edge("second", "calls", "b"), edge("first", "calls", "a")]
    assert neighbors_of(monkeypatch, ["first", "second"], edges) == ["a", "b"]


def test_a_route_and_its_handler_take_one_place(monkeypatch):
    edges = [
        edge("GET /x", "handles", "read_x"),  # the handler is a hit: the route would only repeat it
        edge("a.py", "contains", "POST /x", source_kind="file"),
        edge("a.py", "contains", "create_x", source_kind="file"),
    ]
    lines = {"read_x": (1, 5), "GET /x": (1, 5), "POST /x": (7, 9), "create_x": (7, 9)}
    assert neighbors_of(monkeypatch, ["read_x", "a.py"], edges, lines) == ["POST /x"]


def test_a_group_drops_numbers_that_are_no_excerpt():
    text, order = retrieval.thread("Load [3], then sign [1, 9].", count=4)
    assert order == [3, 1] and text == "Load [1], then sign [2]."


def test_a_slow_step_is_logged_by_name(monkeypatch, caplog):
    monkeypatch.setattr(retrieval, "SLOW", 0)
    monkeypatch.setattr(retrieval, "stream_llm", lambda p, s, usage: iter(["a", "b"]))
    asked = retrieval.Asked("p", [], [])
    assert list(retrieval.stream(asked)) == ["a", "b"] and set(asked.stats) == {"first_words_ms"}
    assert [r.getMessage().split(" took")[0] for r in caplog.records] == ["Slow answer: first words from the LLM"]
