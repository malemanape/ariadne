"""The evaluation script's own logic, with the database, the embeddings and the LLM mocked."""

import json

import httpx
import pytest

from app import db, retrieval
from scripts import eval as evaluation


def node(name, start, end, path="a.py", kind="function"):
    return {"id": f"{path}:{name}:{start}", "kind": kind, "name": name, "path": path, "start_line": start, "end_line": end, "code": "x"}


def test_the_real_questions_are_well_formed():
    repos = json.loads(evaluation.QUESTIONS.read_text(encoding="utf-8"))
    assert len(repos) == 3
    for questions in repos.values():
        assert 20 <= len(questions) <= 30
        assert len({q["question"] for q in questions}) == len(questions)
        assert {q["kind"] for q in questions} - {"this"} == {"name", "how", "where"}
        assert all(len(q.get("about", [])) == (2 if q["kind"] == "this" else 0) for q in questions)
        assert all(q["expect"] and all(len(e) == 2 for e in q["expect"]) for q in questions)


def test_recall_and_mrr():
    hits = [node("a", 1, 2), node("b", 3, 4), node("c", 5, 6)]
    expected = {("a.py", 3, 4), ("a.py", 9, 9)}
    assert evaluation.found(expected, hits) == 0.5
    assert evaluation.reciprocal_rank(expected, hits) == 0.5  # the first expected one is second
    assert evaluation.reciprocal_rank({("a.py", 9, 9)}, hits) == 0
    assert evaluation.found({("b.py", 3, 4)}, hits) == 0  # the same lines of another file


def test_a_route_counts_as_its_handler():
    handler = node("read", 3, 4)
    assert evaluation.found({evaluation.span(handler)}, [node("GET /x", 3, 4, kind="route")]) == 1


def test_an_expected_name_is_the_function_not_its_overload_stubs():
    nodes = [node("f", 1, 2), node("f", 5, 40), node("f", 3, 4), node("f", 1, 99, path="b.py")]
    assert evaluation.find_expected("a.py", "f", nodes) is nodes[1]
    assert evaluation.find_expected("a.py", "g", nodes) is None


def test_spread_is_even_and_stays_in_range():
    assert evaluation.spread(76, 4) == [0, 19, 38, 57]
    assert evaluation.spread(2, 10) == [0, 1]
    assert evaluation.spread(5, 0) == []


def test_averages_only_count_rows_with_the_metric():
    assert evaluation.averages([{"recall": 1, "cited": 0.5}, {"recall": 0}]) == {"recall": 0.5, "cited": 0.5}


@pytest.fixture
def world(tmp_path, monkeypatch):
    """Two indexed functions, `a` calling `b`, and a repo that isn't indexed. Returns the calls to the AI."""
    a, b = node("a", 1, 2), node("b", 3, 4)
    questions = {
        "o/r": [
            {"kind": "name", "question": "What is a?", "expect": [["a.py", "a"]]},
            {"kind": "where", "question": "Where is b used?", "expect": [["a.py", "a"], ["a.py", "b"]]},
        ],
        "o/gone": [{"kind": "name", "question": "?", "expect": [["x.py", "x"]]}],
    }
    (tmp_path / "q.json").write_text(json.dumps(questions), encoding="utf-8")
    monkeypatch.setattr(evaluation, "QUESTIONS", tmp_path / "q.json")
    monkeypatch.setattr(evaluation, "RUNS", tmp_path / "runs")
    monkeypatch.setattr(evaluation, "CACHE", tmp_path / "cache" / "e.json")
    calls = {"embedded": [], "asked": 0, "requests": []}

    def supabase(request: httpx.Request):
        calls["requests"].append((request.method, request.url.path))
        params = request.url.params
        rows = []
        if request.url.path.endswith("/repos"):
            rows = [{"id": "r1", "status": "ready"}] if params["url"] == "eq.https://github.com/o/r" else []
        elif request.url.path.endswith("/rpc/match_nodes"):
            rows = [a]
        elif request.url.path.endswith("/edges"):
            rows = [{"source_id": a["id"], "target_id": b["id"], "kind": "calls"}]
        elif request.url.path.endswith("/nodes"):
            rows = [b] if "id" in params else [a, b] if params["kind"] == "eq.function" else []
        return httpx.Response(200, json=rows)

    def embed(texts):
        calls["embedded"] += texts
        return [[0.0] * 768 for _ in texts]

    def ask(prompt, system):
        calls["asked"] += 1
        return "It is [2]."  # b, the neighbour

    monkeypatch.setattr(db, "_client", httpx.Client(base_url="http://sb", transport=httpx.MockTransport(supabase)))
    monkeypatch.setattr(evaluation, "embed", embed)
    monkeypatch.setattr(evaluation, "ask_llm", ask)
    return calls


def saved():
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(evaluation.RUNS.glob("*.json"))]


def test_a_run_scores_saves_and_only_reads(world, capsys):
    assert evaluation.main([]) == 0
    (result,) = saved()
    first, second = result["questions"]
    assert (first["recall"], first["mrr"], first["context"]) == (1, 1, 1)
    assert (second["recall"], second["mrr"], second["context"]) == (0.5, 1, 1)  # b only comes as a neighbour
    assert "cited" not in first and world["asked"] == 0 and result["llm_model"] is None
    assert list(result["skipped"]) == ["o/gone"] and "Skipped o/gone" in capsys.readouterr().out
    assert {(m, p) for m, p in world["requests"] if m != "GET"} == {("POST", "/rpc/match_nodes")}


def test_a_second_run_embeds_nothing(world):
    evaluation.main([])
    assert len(world["embedded"]) == 2
    evaluation.main([])
    assert len(world["embedded"]) == 2


def test_answers_score_the_citations(world, capsys):
    assert evaluation.main(["--answers", "5"]) == 0  # more than there are: each question once
    assert [r["cited"] for r in saved()[0]["questions"]] == [0, 0.5] and world["asked"] == 2
    assert "cited is over 2 answers" in capsys.readouterr().out


def test_a_used_up_limit_stops_the_answers_but_keeps_the_run(world, monkeypatch):
    monkeypatch.setattr(evaluation, "WORKERS", 1)
    asked = []

    def ask(prompt, system):
        asked.append(prompt)
        raise httpx.HTTPStatusError("429", request=httpx.Request("POST", "http://ai"), response=httpx.Response(429))

    monkeypatch.setattr(evaluation, "ask_llm", ask)
    assert evaluation.main(["--answers", "2"]) == 0
    assert len(asked) == 1 and not any("cited" in r for r in saved()[0]["questions"])


def test_an_expected_node_that_is_not_indexed_stops_the_run(world, capsys):
    evaluation.QUESTIONS.write_text(json.dumps({"o/r": [{"kind": "name", "question": "?", "expect": [["a.py", "typo"]]}]}), encoding="utf-8")
    assert evaluation.main([]) == 1
    assert "o/r: a.py typo" in capsys.readouterr().out and saved() == [] and world["embedded"] == []


def test_a_question_about_what_is_in_view_is_asked_with_that_node(world, capsys):
    question = {"kind": "this", "question": "What does this do?", "about": ["a.py", "b"], "expect": [["a.py", "b"]]}
    evaluation.QUESTIONS.write_text(json.dumps({"o/r": [question]}), encoding="utf-8")
    assert evaluation.main([]) == 0
    row = saved()[0]["questions"][0]
    assert row["hits"] == ["a.py b", "a.py a"] and row["mrr"] == 1  # the search itself only finds a
    assert world["embedded"] == ["What does this do? (function `b`)"]
    evaluation.QUESTIONS.write_text(json.dumps({"o/r": [question | {"about": ["a.py", "typo"]}]}), encoding="utf-8")
    assert evaluation.main([]) == 1 and "o/r: a.py typo" in capsys.readouterr().out


def test_a_docs_repo_indexed_without_sections_is_skipped(world, capsys):
    questions = {"o/r": [{"kind": "how", "question": "?", "expect": [["README.md", "Guide › Install"]]}]}
    evaluation.QUESTIONS.write_text(json.dumps(questions), encoding="utf-8")
    assert evaluation.main([]) == 1 and saved() == []
    assert "without Markdown sections" in capsys.readouterr().out


def test_compare_shows_what_changed(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(evaluation, "RUNS", tmp_path)

    def row(question, recall, **more):
        return {"repo": "o/r", "kind": "how", "question": question, "recall": recall, **more}

    old = {"questions": [row("same", 1), row("better", 0, cited=1), row("only old", 1)]}
    new = {"questions": [row("same", 1), row("better", 1), row("only new", 0)]}
    (tmp_path / "old.json").write_text(json.dumps(old), encoding="utf-8")
    (tmp_path / "new.json").write_text(json.dumps(new), encoding="utf-8")
    assert evaluation.main(["--compare", "old", "new.json"]) == 0
    out = capsys.readouterr().out
    assert "2 questions in both runs" in out
    assert "recall: 0.500 -> 1.000 (+0.500, 2 questions)" in out
    assert "0.00 -> 1.00  o/r: better" in out and "o/r: same" not in out
    assert "cited" not in out  # only one of the runs has it


def test_prepare_takes_a_ready_vector(monkeypatch):
    def embed(*args, **kwargs):
        raise AssertionError("embedded again")

    monkeypatch.setattr(retrieval, "embed", embed)
    monkeypatch.setattr(db, "match_nodes", lambda repo_id, vector, k: [node("a", 1, 2)] if vector == [0.5] else [])
    monkeypatch.setattr(db, "edges_touching", lambda ids: [])
    assert [n["name"] for n in retrieval.prepare("r1", "q", [0.5]).hits] == ["a"]
