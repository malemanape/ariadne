import logging

from app import db
from app.embeddings import BATCH_SIZE, embed
from app.github import fetch_repo
from app.parser import parse_file

log = logging.getLogger(__name__)

# shortcut: long nodes (whole files) are cut for embedding; providers truncate anyway. Chunk them if retrieval on big files is poor.
MAX_EMBED_CHARS = 8000


def index_repo(repo_id: str, url: str) -> None:
    """fetch -> parse -> embed -> store. Ends in `ready` or `failed`; never raises (runs as a background task)."""
    try:
        db.set_status(repo_id, "indexing")
        _, files = fetch_repo(url)
        nodes = [n for path, src in files.items() for n in parse_file(path, src)]
        # Embed and insert per batch to keep each request (and memory) bounded.
        for i in range(0, len(nodes), BATCH_SIZE):
            chunk = nodes[i : i + BATCH_SIZE]
            texts = [f"{n.kind} {n.name} ({n.path})\n{n.code}"[:MAX_EMBED_CHARS] for n in chunk]
            db.insert_nodes(repo_id, chunk, embed(texts))
        db.set_status(repo_id, "ready")
    except Exception as e:
        log.exception("Indexing %s failed", url)
        db.set_status(repo_id, "failed", str(e) or type(e).__name__)
