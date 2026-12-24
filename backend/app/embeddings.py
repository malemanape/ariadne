import time

import httpx

from app.config import settings
from app.llm import GEMINI_URL
from app.retry import send_with_retry
from app.visitor import gemini_key

# Locked: baked into nodes.embedding vector(768). Changing it needs a migration.
# Gemini is asked for 768 dims; Ollama's nomic-embed-text is natively 768.
EMBEDDING_DIM = 768

_client = httpx.Client(timeout=120)
_last_request = 0.0  # time.monotonic() of the last embedding request, for EMBEDDING_BATCH_DELAY


def _post(url: str, deadline: float | None, **kwargs) -> httpx.Response:
    """POST with pacing (EMBEDDING_BATCH_DELAY) before every attempt, retried on 429/503 until the deadline, if any."""

    def paced_post() -> httpx.Response:
        global _last_request
        if (pause := _last_request + settings.embedding_batch_delay - time.monotonic()) > 0:
            time.sleep(pause)
        # httpx times each connect and read, not a whole call: none of them may outlast the deadline.
        limit = {} if deadline is None else {"timeout": max(1.0, deadline - time.monotonic())}
        r = _client.post(url, **limit, **kwargs)
        _last_request = time.monotonic()
        return r

    return send_with_retry(paced_post, settings.embedding_max_retries, "Embedding", deadline)


def _embed_batch(texts: list[str], deadline: float | None) -> list[list[float]]:
    model = settings.embedding_model
    if settings.embedding_provider == "gemini":
        if not (key := gemini_key()):
            raise RuntimeError("EMBEDDING_PROVIDER=gemini needs GEMINI_API_KEY in .env")
        r = _post(
            f"{GEMINI_URL}/{model}:batchEmbedContents",
            deadline,
            headers={"x-goog-api-key": key},
            json={
                "requests": [
                    {
                        "model": f"models/{model}",
                        "content": {"parts": [{"text": t}]},
                        "outputDimensionality": EMBEDDING_DIM,
                    }
                    for t in texts
                ]
            },
        )
        return [e["values"] for e in r.json()["embeddings"]]

    r = _post(f"{settings.ollama_url}/api/embed", deadline, json={"model": model, "input": texts})
    return r.json()["embeddings"]


def _batches(texts: list[str]):
    """Consecutive runs of texts, each within EMBEDDING_BATCH_SIZE texts and EMBEDDING_BATCH_CHARS characters."""
    batch, chars = [], 0
    for t in texts:
        if batch and (len(batch) == settings.embedding_batch_size or chars + len(t) > settings.embedding_batch_chars):
            yield batch
            batch, chars = [], 0
        batch.append(t)
        chars += len(t)
    if batch:
        yield batch


def embed(texts: list[str], timeout: float | None = None) -> list[list[float]]:
    """The only place the app creates embeddings. One vector per text, in order.
    timeout: seconds for the whole call, retries included, when someone is waiting on it; indexing sets none."""
    deadline = None if timeout is None else time.monotonic() + timeout
    vectors = []
    for batch in _batches(texts):
        out = _embed_batch(batch, deadline)
        if len(out) != len(batch) or any(len(v) != EMBEDDING_DIM for v in out):
            raise RuntimeError(
                f"{settings.embedding_model} returned {len(out)} vectors of dim "
                f"{len(out[0]) if out else 0}; expected {len(batch)} x {EMBEDDING_DIM}"
            )
        vectors.extend(out)
    return vectors
