import logging
import re
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass

from app import db
from app.embeddings import embed
from app.languages import language_of
from app.llm import ask_llm, stream_llm

log = logging.getLogger(__name__)

TOP_K = 8
# 1-hop expansion: up to this many neighbours of the top-k hits, most-linked first.
MAX_NEIGHBORS = 6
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


def answer(repo_id: str, question: str) -> dict:
    """Embed the question -> top-k similar nodes + their 1-hop neighbours -> ask the LLM with them as context."""
    asked = prepare(repo_id, question)
    return finish(asked, ask_llm(asked.prompt, SYSTEM))


def stream(asked: Asked) -> Iterator[str]:
    """The reply to a prepared question, piece by piece; pass the joined pieces to finish()."""
    start = time.monotonic()
    for i, piece in enumerate(stream_llm(asked.prompt, SYSTEM)):
        if i == 0:
            _note_slow("first words from the LLM", start)
        yield piece


def _note_slow(what: str, start: float) -> None:
    if (took := time.monotonic() - start) >= SLOW:
        log.warning("Slow answer: %s took %.1fs", what, took)


def prepare(repo_id: str, question: str, vector: list[float] | None = None) -> Asked:
    """vector: the question's embedding, when there is one already (scripts/eval.py keeps them)."""
    start = time.monotonic()
    if vector is None:
        vector = embed([question], timeout=EMBED_TIMEOUT)[0]
        _note_slow("embedding the question", start)
    start = time.monotonic()
    hits = db.match_nodes(repo_id, vector, k=TOP_K)
    nodes = hits + neighbors(hits)
    _note_slow("searching the database", start)
    context = "\n\n".join(
        f"[{i}] {n['path']}:{n['start_line']}-{n['end_line']} ({n['kind']} {n['name']})\n"
        f"```{language_of(n['path']) or ''}\n{n['code'][: MAX_CODE_CHARS if i <= len(hits) else NEIGHBOR_CODE_CHARS]}\n```"
        for i, n in enumerate(nodes, 1)
    )
    return Asked(f"Code excerpts:\n\n{context}\n\nQuestion: {question}", hits, nodes)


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


def neighbors(hits: list[dict]) -> list[dict]:
    """Nodes one edge away from the hits (not hits themselves), ranked by how many hits they touch."""
    hit_ids = {n["id"] for n in hits}
    counts = Counter(
        other
        for e in db.edges_touching(list(hit_ids))
        for end, other in ((e["source_id"], e["target_id"]), (e["target_id"], e["source_id"]))
        if end in hit_ids and other not in hit_ids
    )
    ids = [i for i, _ in counts.most_common(MAX_NEIGHBORS)]
    by_id = {n["id"]: n for n in db.get_nodes(ids)}
    return [by_id[i] for i in ids if i in by_id]
