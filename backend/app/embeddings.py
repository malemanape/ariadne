import logging
import re
import time

import httpx

from app.config import settings

log = logging.getLogger(__name__)

# Locked: baked into nodes.embedding vector(768). Changing it needs a migration.
# Gemini is asked for 768 dims; Ollama's nomic-embed-text is natively 768.
EMBEDDING_DIM = 768

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
MAX_BACKOFF = 60.0  # seconds

_client = httpx.Client(timeout=120)
_last_request = 0.0  # time.monotonic() of the last embedding request, for EMBEDDING_BATCH_DELAY


def _post(url: str, **kwargs) -> httpx.Response:
    """POST with pacing (EMBEDDING_BATCH_DELAY) and retries on 429 (Retry-After, else exponential backoff)."""
    global _last_request
    for attempt in range(settings.embedding_max_retries + 1):
        if (pause := _last_request + settings.embedding_batch_delay - time.monotonic()) > 0:
            time.sleep(pause)
        r = _client.post(url, **kwargs)
        _last_request = time.monotonic()
        if r.status_code != 429 or attempt == settings.embedding_max_retries:
            break
        wait = _retry_after(r) or min(MAX_BACKOFF, 2.0**attempt)
        log.warning("Embedding rate-limited (429); retry %d in %.1fs", attempt + 1, wait)
        time.sleep(wait)
    r.raise_for_status()
    return r


def _retry_after(r: httpx.Response) -> float | None:
    """Seconds the server asked us to wait: the Retry-After header, or Gemini's RetryInfo `retryDelay` in the body."""
    header = r.headers.get("retry-after", "")
    if header.replace(".", "", 1).isdigit():
        return float(header)
    # shortcut: an HTTP-date Retry-After falls back to backoff; no provider we use sends one.
    m = re.search(r'"retryDelay":\s*"(\d+(?:\.\d+)?)s"', r.text)
    return float(m.group(1)) if m else None


def _embed_batch(texts: list[str]) -> list[list[float]]:
    model = settings.embedding_model
    if settings.embedding_provider == "gemini":
        if not settings.gemini_api_key:
            raise RuntimeError("EMBEDDING_PROVIDER=gemini needs GEMINI_API_KEY in .env")
        r = _post(
            f"{GEMINI_URL}/{model}:batchEmbedContents",
            headers={"x-goog-api-key": settings.gemini_api_key},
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

    r = _post(f"{settings.ollama_url}/api/embed", json={"model": model, "input": texts})
    return r.json()["embeddings"]


def embed(texts: list[str]) -> list[list[float]]:
    """The only place the app creates embeddings. One vector per text, in order."""
    vectors = []
    size = settings.embedding_batch_size
    for i in range(0, len(texts), size):
        batch = texts[i : i + size]
        out = _embed_batch(batch)
        if len(out) != len(batch) or any(len(v) != EMBEDDING_DIM for v in out):
            raise RuntimeError(
                f"{settings.embedding_model} returned {len(out)} vectors of dim "
                f"{len(out[0]) if out else 0}; expected {len(batch)} x {EMBEDDING_DIM}"
            )
        vectors.extend(out)
    return vectors
