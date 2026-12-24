import logging
import re
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field

from app import db
from app.embeddings import embed
from app.languages import language_of
from app.llm import ask_llm, stream_llm

log = logging.getLogger(__name__)

TOP_K = 8
# Similarity and keyword hits are merged by rank: this many of each, and the usual constant of reciprocal rank fusion.
FUSED = 24
RRF_K = 60
# `anything` in backticks, or a word with an underscore, a capital inside, a dot inside, or a call's bracket after it.
CODE_NAME = re.compile(
    r"`([^\W\d][\w.]*\w)(?:\(\))?`"
    r"|\b((?=\w*_\w|\w*[a-z0-9][A-Z]|\w*[A-Z]{2}[a-z]{2}|\w{2,}\.\w|\w+\()[^\W\d](?:[\w.]*\w)?)"
)
# 1-hop expansion: up to this many neighbours of the top-k hits, the ones worth most first.
MAX_NEIGHBORS = 6
# What an edge makes the node at its other end worth: (if the hit is the edge's source, if it is its target).
LINK_WORTH = {
    "calls": (6, 4),  # a function it calls, a caller
    "class contains": (4, 4),  # a method, the class around it
    "inherits": (4, 2),  # a base class, a subclass
    "file contains": (2, 1),  # what a file defines, the file around it
}
OTHER_WORTH = (2, 2)  # imports, links, sections and the rest
VIEWED_WORTH = 1000  # added to a neighbour of the node the visitor is looking at: more than any sum of the above
# shortcut: each node's code is cut so whole-file nodes don't blow the prompt; raise if answers miss details.
MAX_CODE_CHARS = 4000
EMBED_TIMEOUT = 20.0  # seconds to embed one short question, retries included; normally well under one
SLOW = 10.0  # seconds: a step slower than this is logged, to tell which one kept a visitor waiting
NEIGHBOR_CODE_CHARS = 1500  # neighbours are context, not the answer: keep them short

SYSTEM = (
    "You answer questions about a codebase using only the numbered code excerpts given. "
    "Cite an excerpt by its number in square brackets, e.g. [3], right after the claim it supports. "
    "Explain in the order the code runs, so your citations trace the path through the code. "
    "If the excerpts don't contain the answer, say so."
)
CITATION = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")  # [3] or [3, 5]


@dataclass
class Asked:
    """A question with its context, ready for the LLM: what answer() needs before and after the call."""

    prompt: str
    hits: list[dict]
    nodes: list[dict]  # hits, then neighbours; excerpt [i] is nodes[i - 1]
    # What it took: embedding_ms, search_ms, first_words_ms, and the LLM's token counts. Numbers only: it is logged.
    stats: dict[str, int] = field(default_factory=dict)


def answer(repo_id: str, question: str, viewed: dict | None = None) -> dict:
    """Embed the question -> top-k similar nodes + their 1-hop neighbours -> ask the LLM with them as context."""
    asked = prepare(repo_id, question, viewed=viewed)
    return finish(asked, ask_llm(asked.prompt, SYSTEM, asked.stats)) | {"stats": asked.stats}


def stream(asked: Asked) -> Iterator[str]:
    """The reply to a prepared question, piece by piece; pass the joined pieces to finish()."""
    start = time.monotonic()
    for i, piece in enumerate(stream_llm(asked.prompt, SYSTEM, asked.stats)):
        if i == 0:
            asked.stats["first_words_ms"] = _took("first words from the LLM", start)
        yield piece


def _took(what: str, start: float) -> int:
    """Milliseconds since start; a slow step is logged by name."""
    if (took := time.monotonic() - start) >= SLOW:
        log.warning("Slow answer: %s took %.1fs", what, took)
    return round(took * 1000)


def search_text(question: str, viewed: dict | None) -> str:
    """What to search for: "what does this do?" alone says nothing, so it gets the name of what "this" is."""
    return f"{question} ({viewed['kind']} `{viewed['name']}`)" if viewed else question


def prepare(repo_id: str, question: str, vector: list[float] | None = None, viewed: dict | None = None) -> Asked:
    """vector: the embedding of search_text(), when there is one already (scripts/eval.py keeps them).
    viewed: the node the visitor is looking at, with its code: always the first hit, its neighbours before others'."""
    text = search_text(question, viewed)
    stats = {}
    start = time.monotonic()
    if vector is None:
        vector = embed([text], timeout=EMBED_TIMEOUT)[0]
        stats["embedding_ms"] = _took("embedding the question", start)
    start = time.monotonic()
    hits = search(repo_id, text, vector)
    if viewed:
        hits = [viewed, *(n for n in hits if n["id"] != viewed["id"])][:TOP_K]
        question = f'{question}\n(The reader is looking at excerpt [1], the {viewed["kind"]} {viewed["name"]}: "this" or "it" means that.)'
    nodes = hits + neighbors(hits, viewed and viewed["id"])
    stats["search_ms"] = _took("searching the database", start)
    context = "\n\n".join(
        f"[{i}] {n['path']}:{n['start_line']}-{n['end_line']} ({n['kind']} {n['name']})\n"
        f"```{language_of(n['path']) or ''}\n{n['code'][: MAX_CODE_CHARS if i <= len(hits) else NEIGHBOR_CODE_CHARS]}\n```"
        for i, n in enumerate(nodes, 1)
    )
    return Asked(f"Code excerpts:\n\n{context}\n\nQuestion: {question}", hits, nodes, stats)


def search(repo_id: str, question: str, vector: list[float]) -> list[dict]:
    """The top-k nodes: by similarity and, if the question names code, by keyword too (reciprocal rank fusion)."""
    words = code_names(question)
    if not words:
        return db.match_nodes(repo_id, vector, k=TOP_K)
    similar = db.match_nodes(repo_id, vector, k=FUSED)
    named = by_keyword(db.nodes_with_words(repo_id, words), words)[:FUSED]
    scores = Counter()
    for ranked in (similar, named):
        for rank, n in enumerate(ranked, 1):
            scores[n["id"]] += 1 / (RRF_K + rank)
    ids = [i for i, _ in scores.most_common(TOP_K)]
    by_id = {n["id"]: n for n in similar}
    by_id |= {n["id"]: n for n in db.get_nodes([i for i in ids if i not in by_id])}  # keyword hits come without code
    return [by_id[i] for i in ids if i in by_id]


def code_names(question: str) -> list[str]:
    """The words of a question that look like names in code: want_bytes, SignatureExpired, signer.py, `sign`, sign()."""
    return list(dict.fromkeys(quoted or word for quoted, word in CODE_NAME.findall(question)))


def by_keyword(nodes: list[dict], words: list[str]) -> list[dict]:
    """Nodes that have the words, best first: what is called that, then the smallest piece of code that uses it."""
    ends = tuple(sep + w for w in words for sep in "./")  # Signer.sign and src/signer.py go by sign and signer.py

    def order(n: dict) -> tuple:
        lines = n["end_line"] - n["start_line"]
        # Of several with the name the longest first: the others may be `@overload` stubs.
        return (0, -lines) if f".{n['name']}".endswith(ends) else (1, lines)

    kept = []
    for n in sorted(nodes, key=order):
        # A class or file has every word its functions have: the function says where.
        # shortcut: a file that also uses the word outside them is dropped too; look at its code if that matters.
        if not any(n["path"] == k["path"] and n["start_line"] <= k["start_line"] and k["end_line"] <= n["end_line"] for k in kept):
            kept.append(n)
    return kept


def finish(asked: Asked, reply: str) -> dict:
    """The finished reply -> the answer, its sources and the thread, from the citations in it."""
    nodes = asked.nodes
    text, order = thread(reply, len(nodes))
    # No citations: list the hits as sources, but there's no thread to draw.
    shown = [nodes[i - 1] for i in order] or asked.hits
    sources = [
        {"node_id": n["id"], "kind": n["kind"], "name": n["name"], "file_path": n["path"], "start_line": n["start_line"], "end_line": n["end_line"]}
        for n in shown
    ]
    # Every piece of code the answer was based on (hits and neighbours), for "Based on N pieces of code in M files".
    read = {"chunks": len(nodes), "files": sorted({n["path"] for n in nodes})}
    return {"answer": text, "sources": sources, "node_ids": [nodes[i - 1]["id"] for i in order], "read": read}


def thread(text: str, count: int) -> tuple[str, list[int]]:
    """Excerpt numbers in order of first citation, and the text renumbered to match (first cited -> [1])."""
    order = []
    for m in CITATION.finditer(text):
        for n in map(int, m.group(1).split(",")):
            if 1 <= n <= count and n not in order:
                order.append(n)
    step = {n: k for k, n in enumerate(order, 1)}

    def renumber(m: re.Match) -> str:
        # Numbers that are no excerpt are dropped from a group: left in, [2, 9] would point at whatever is step 2 now.
        known = [step[n] for n in map(int, m.group(1).split(",")) if n in step]
        return "[" + ", ".join(map(str, known)) + "]" if known else m.group(0)

    return CITATION.sub(renumber, text), order


def neighbors(hits: list[dict], viewed_id: str | None = None) -> list[dict]:
    """Nodes one edge away from the hits (not hits themselves), ranked by how they are linked to them; those of the
    viewed node first."""
    rank = {n["id"]: i for i, n in enumerate(hits)}
    worth = Counter()
    # The best hit's edges first: of neighbours worth the same, the first one counted wins.
    for e in sorted(db.edges_touching(list(rank)), key=lambda e: min(rank.get(e[end], TOP_K) for end in ("source_id", "target_id"))):
        kind = f"{e['source']['kind']} contains" if e["kind"] == "contains" else e["kind"]
        as_source, as_target = LINK_WORTH.get(kind, OTHER_WORTH)
        for end, other, points in ((e["source_id"], e["target_id"], as_source), (e["target_id"], e["source_id"], as_target)):
            if end in rank and other not in rank:
                worth[other] += points + (VIEWED_WORTH if end == viewed_id else 0)
    ids = [i for i, _ in worth.most_common(2 * MAX_NEIGHBORS)]  # spare ones, as some may be dropped below
    by_id = {n["id"]: n for n in db.get_nodes(ids)}
    kept = {}  # by place: a route and its handler are the same lines, so one of them is enough
    for n in hits + [by_id[i] for i in ids if i in by_id]:
        kept.setdefault((n["path"], n["start_line"], n["end_line"]), n)
    return [n for n in kept.values() if n["id"] not in rank][:MAX_NEIGHBORS]
