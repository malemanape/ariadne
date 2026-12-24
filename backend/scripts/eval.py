"""Score retrieval (and, if asked, citations) on the questions in evals/questions.json. Only reads the database.

    cd backend; uv run python -m scripts.eval                       # retrieval; no AI calls after the first run
    cd backend; uv run python -m scripts.eval --answers 10          # and the citations in 10 answers from the LLM
    cd backend; uv run python -m scripts.eval --compare OLD NEW     # two saved runs, by file name
    cd backend; uv run python -m scripts.eval --nodes OWNER/REPO    # what is indexed, for writing questions

The repos must be indexed already, in the database .env points at.
"""

import argparse
import json
import logging
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from threading import Event

import httpx

from app import db, retrieval
from app.config import settings
from app.embeddings import embed
from app.lang.base import SECTION_SEP
from app.llm import ask_llm

EVALS = Path(__file__).resolve().parents[1] / "evals"
QUESTIONS = EVALS / "questions.json"
RUNS = EVALS / "runs"
CACHE = EVALS / ".cache" / "embeddings.json"  # gitignored
KINDS = ("file", "class", "function", "route", "chunk", "section", "skill")
# recall: share of the expected nodes among the top-k hits. mrr: 1 / rank of the first expected one (0 if none).
# context: share of the expected nodes anywhere in the prompt, so neighbours too. cited: share the answer cites.
METRICS = ("recall", "mrr", "context", "cited")
WORKERS = 4  # questions at a time: the database is the live one, and free LLM tiers allow few requests a minute


def indexed_nodes(repo_id: str) -> list[dict]:
    return [n for kind in KINDS for n in db.list_nodes(repo_id, kind)]


def span(node: dict) -> tuple:
    """What a node is compared by: its place in the source, so a route is as good as its handler (the same code)."""
    return node["path"], node["start_line"], node["end_line"]


def find_expected(path: str, name: str, nodes: list[dict]) -> dict | None:
    """The indexed node a question expects. A name can be shared with `@overload` stubs: the longest is the function."""
    named = [n for n in nodes if n["path"] == path and n["name"] == name]
    return max(named, key=lambda n: n["end_line"] - n["start_line"], default=None)


def found(expected: set[tuple], nodes: list[dict]) -> float:
    """Share of the expected nodes that are among these."""
    return len(expected & {span(n) for n in nodes}) / len(expected)


def reciprocal_rank(expected: set[tuple], hits: list[dict]) -> float:
    return next((1 / rank for rank, n in enumerate(hits, 1) if span(n) in expected), 0.0)


def spread(count: int, n: int) -> list[int]:
    """n positions evenly over count, the same every time, so that two runs answer the same questions."""
    n = min(n, count)
    return [i * count // n for i in range(n)]


def averages(rows: list[dict]) -> dict[str, float]:
    """The mean of each metric, over the rows that have it."""
    values = {m: [r[m] for r in rows if m in r] for m in METRICS}
    return {m: sum(v) / len(v) for m, v in values.items() if v}


def question_vectors(questions: list[str]) -> list[list[float]]:
    """Embeds only the questions this model hasn't embedded before."""
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    known = cache.setdefault(f"{settings.embedding_provider}/{settings.embedding_model}", {})
    if new := [q for q in dict.fromkeys(questions) if q not in known]:
        print(f"Embedding {len(new)} new questions…", flush=True)
        known.update(zip(new, embed(new)))
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_text(json.dumps(cache), encoding="utf-8")
    return [known[q] for q in questions]


def cite(todo: list[tuple[dict, set[tuple], retrieval.Asked]]) -> None:
    """Ask the LLM and add `cited` to each row. A rate or daily limit ends it; any other failure skips one question."""
    limited = Event()

    def one(item: tuple[dict, set[tuple], retrieval.Asked]) -> None:
        row, expected, asked = item
        if limited.is_set():
            return
        try:
            order = retrieval.thread(ask_llm(asked.prompt, retrieval.SYSTEM), len(asked.nodes))[1]
        except (httpx.HTTPError, KeyError, IndexError) as e:
            why = type(e).__name__
            if isinstance(e, httpx.HTTPStatusError) and e.response.status_code == 429:
                limited.set()
                why = "the LLM limit is used up, stopping"
            print(f"  No answer ({why}): {row['question']}", flush=True)
            return
        row["cited"] = found(expected, [asked.nodes[i - 1] for i in order])

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(one, todo))


def run(answers: int) -> dict | None:
    """Score every question whose repo is indexed. None if there are none, or one expects a node that isn't there."""
    rows, repo_ids, spans, viewed, missing, skipped = [], [], [], [], [], {}
    for name, questions in json.loads(QUESTIONS.read_text(encoding="utf-8")).items():
        repo = db.find_repo(f"https://github.com/{name}")
        if not repo or repo["status"] != "ready":
            skipped[name] = "it isn't indexed in this database"
            continue
        nodes = indexed_nodes(repo["id"])
        # The whole file can't stand in for a section: with a few long files it is always a hit, and the prompt cuts it.
        if not any(n["kind"] == "section" for n in nodes) and any(SECTION_SEP in node for q in questions for _, node in q["expect"]):
            skipped[name] = "it was indexed without Markdown sections; index it again"
            continue
        for q in questions:
            about = [q["about"]] if "about" in q else []  # what the visitor is looking at when they ask
            wanted = q["expect"] + about
            there = [find_expected(path, node, nodes) for path, node in wanted]
            missing += [f"{name}: {path} {node}" for (path, node), n in zip(wanted, there) if not n]
            rows.append({"repo": name, "kind": q["kind"], "question": q["question"]})
            repo_ids.append(repo["id"])
            spans.append({span(n) for n in there[: len(q["expect"])] if n})
            viewed.append(there[-1] if about else None)
    for name, why in skipped.items():
        print(f"Skipped {name}: {why}")
    if missing:  # scored, it would look like retrieval's fault
        print("Expected, but not indexed:", *sorted(set(missing)), sep="\n  ")
        return None
    if not rows:
        return None

    texts = [r["question"] for r in rows]
    vectors = question_vectors([retrieval.search_text(t, v) for t, v in zip(texts, viewed)])
    viewed = [v and db.get_node(v["id"]) for v in viewed]  # with its code this time
    with ThreadPoolExecutor(WORKERS) as pool:
        asked = list(pool.map(retrieval.prepare, repo_ids, texts, vectors, viewed))
    for row, expected, a in zip(rows, spans, asked):
        row["recall"] = found(expected, a.hits)
        row["mrr"] = reciprocal_rank(expected, a.hits)
        row["context"] = found(expected, a.nodes)
        # To see what came instead of a missed node.
        row["hits"], row["neighbors"] = ([f"{n['path']} {n['name']}" for n in part] for part in (a.hits, a.nodes[len(a.hits) :]))
    if answers:
        cite([(rows[i], spans[i], asked[i]) for i in spread(len(rows), answers)])
    return {
        "date": datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"),
        "embedding_model": settings.embedding_model,
        "llm_model": settings.llm_model if answers else None,
        "top_k": retrieval.TOP_K,
        "skipped": skipped,
        "questions": rows,
    }


def report(result: dict) -> None:
    """The averages over all questions, per repo and per kind of question."""
    rows = result["questions"]
    groups = {"all": rows}
    for key in ("repo", "kind"):
        for r in rows:
            groups.setdefault(r[key], []).append(r)
    print(f"\n{result['date']}, {result['embedding_model']}, LLM {result['llm_model'] or 'not used'}, top {result['top_k']}")
    print(f"{'':36}{'questions':>9}" + "".join(f"{m:>9}" for m in METRICS))
    for name, group in groups.items():
        a = averages(group)
        print(f"{name:36}{len(group):>9}" + "".join(f"{a[m]:>9.3f}" if m in a else f"{'-':>9}" for m in METRICS))
    if result["llm_model"]:
        print(f"cited is over {sum('cited' in r for r in rows)} answers")


def compare(old: dict, new: dict) -> None:
    """Both runs' averages on the questions they share, and the questions that changed."""
    before = {(r["repo"], r["question"]): r for r in old["questions"]}
    pairs = [(before[k], r) for r in new["questions"] if (k := (r["repo"], r["question"])) in before]
    print(f"{len(pairs)} questions in both runs (old: {len(old['questions'])}, new: {len(new['questions'])})")
    for m in METRICS:
        both = [(o, n) for o, n in pairs if m in o and m in n]
        if not both:
            continue
        a, b = averages([o for o, _ in both])[m], averages([n for _, n in both])[m]
        print(f"\n{m}: {a:.3f} -> {b:.3f} ({b - a:+.3f}, {len(both)} questions)")
        for o, n in both:
            if o[m] != n[m]:
                print(f"  {o[m]:.2f} -> {n[m]:.2f}  {n['repo']}: {n['question']}")


def load_run(name: str) -> dict:
    return json.loads((RUNS / f"{name.removesuffix('.json')}.json").read_text(encoding="utf-8"))


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(errors="replace")  # a Windows console can't print every heading
    parser = argparse.ArgumentParser(prog="scripts.eval", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--answers", type=int, default=0, metavar="N", help="also ask the LLM N of the questions")
    parser.add_argument("--compare", nargs=2, metavar=("OLD", "NEW"), help="compare two runs saved in evals/runs")
    parser.add_argument("--nodes", metavar="OWNER/REPO", help="list a repo's indexed nodes")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.WARNING, format="  %(message)s")

    if args.compare:
        compare(*map(load_run, args.compare))
        return 0
    if args.nodes:
        if not (repo := db.find_repo(f"https://github.com/{args.nodes}")):
            print(f"{args.nodes} isn't indexed in this database")
            return 1
        for n in indexed_nodes(repo["id"]):
            print(n["kind"], n["path"], n["name"], f"{n['start_line']}-{n['end_line']}", sep="\t")
        return 0
    if not (result := run(max(0, args.answers))):
        return 1
    report(result)
    RUNS.mkdir(parents=True, exist_ok=True)
    path = RUNS / f"{datetime.now(UTC):%Y-%m-%dT%H%M%S}.json"
    path.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved as {path.stem}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
