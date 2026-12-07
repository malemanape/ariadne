from collections import Counter

from app import db
from app.embeddings import embed
from app.llm import ask_llm

TOP_K = 8
# 1-hop expansion: up to this many neighbours of the top-k hits, most-linked first.
MAX_NEIGHBORS = 6
# shortcut: each node's code is cut so whole-file nodes don't blow the prompt; raise if answers miss details.
MAX_CODE_CHARS = 4000
NEIGHBOR_CODE_CHARS = 1500  # neighbours are context, not the answer: keep them short

SYSTEM = (
    "You answer questions about a codebase using only the numbered code excerpts given. "
    "Cite excerpts as path:line, e.g. app/main.py:12. If the excerpts don't contain the answer, say so."
)


def answer(repo_id: str, question: str) -> dict:
    """Embed the question -> top-k similar nodes + their 1-hop neighbours -> ask the LLM with them as context."""
    hits = db.match_nodes(repo_id, embed([question])[0], k=TOP_K)
    nodes = hits + neighbors(hits)
    context = "\n\n".join(
        f"[{i}] {n['path']}:{n['start_line']}-{n['end_line']} ({n['kind']} {n['name']})\n"
        f"```python\n{n['code'][: MAX_CODE_CHARS if i <= len(hits) else NEIGHBOR_CODE_CHARS]}\n```"
        for i, n in enumerate(nodes, 1)
    )
    text = ask_llm(f"Code excerpts:\n\n{context}\n\nQuestion: {question}", SYSTEM)
    sources = [{"node_id": n["id"], "file_path": n["path"], "start_line": n["start_line"]} for n in nodes]
    return {"answer": text, "sources": sources}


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
