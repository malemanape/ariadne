from fastapi import FastAPI

from app.config import settings  # noqa: F401  (fail fast at startup)

app = FastAPI(title="Ariadne")


@app.get("/health")
def health():
    return {"status": "ok"}
