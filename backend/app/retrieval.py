from app import db
from app.embeddings import embed
from app.llm import ask_llm

TOP_K = 8
# shortcut: each node's code is cut so whole-file nodes don't blow the prompt; raise if answers miss details.
MAX_CODE_CHARS = 4000

SYSTEM = (
    "You answer questions about a codebase using only the numbered code excerpts given. "
    "Cite excerpts as path:line, e.g. app/main.py:12. If the excerpts don't contain the answer, say so."
)


def answer(repo_id: str, question: str) -> dict:
    """Embed the question -> top-k similar nodes -> ask the LLM with those nodes as context."""
    nodes = db.match_nodes(repo_id, embed([question])[0], k=TOP_K)
    context = "\n\n".join(
        f"[{i}] {n['path']}:{n['start_line']}-{n['end_line']} ({n['kind']} {n['name']})\n"
        f"```python\n{n['code'][:MAX_CODE_CHARS]}\n```"
        for i, n in enumerate(nodes, 1)
    )
    text = ask_llm(f"Code excerpts:\n\n{context}\n\nQuestion: {question}", SYSTEM)
    sources = [{"node_id": n["id"], "file_path": n["path"], "start_line": n["start_line"]} for n in nodes]
    return {"answer": text, "sources": sources}
