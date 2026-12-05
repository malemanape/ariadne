import httpx

from app.config import settings

# Locked: baked into nodes.embedding vector(768). Changing it needs a migration.
# Gemini is asked for 768 dims; Ollama's nomic-embed-text is natively 768.
EMBEDDING_DIM = 768
BATCH_SIZE = 100  # Gemini batchEmbedContents max

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"

_client = httpx.Client(timeout=120)


def _embed_batch(texts: list[str]) -> list[list[float]]:
    model = settings.embedding_model
    if settings.embedding_provider == "gemini":
        if not settings.gemini_api_key:
            raise RuntimeError("EMBEDDING_PROVIDER=gemini needs GEMINI_API_KEY in .env")
        r = _client.post(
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
        r.raise_for_status()
        return [e["values"] for e in r.json()["embeddings"]]

    r = _client.post(f"{settings.ollama_url}/api/embed", json={"model": model, "input": texts})
    r.raise_for_status()
    return r.json()["embeddings"]


def embed(texts: list[str]) -> list[list[float]]:
    """The only place the app creates embeddings. One vector per text, in order."""
    vectors = []
    for i in range(0, len(texts), BATCH_SIZE):
        batch = texts[i : i + BATCH_SIZE]
        out = _embed_batch(batch)
        if len(out) != len(batch) or any(len(v) != EMBEDDING_DIM for v in out):
            raise RuntimeError(
                f"{settings.embedding_model} returned {len(out)} vectors of dim "
                f"{len(out[0]) if out else 0}; expected {len(batch)} x {EMBEDDING_DIM}"
            )
        vectors.extend(out)
    return vectors
