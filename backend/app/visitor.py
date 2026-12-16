"""Bring your own key: the visitor's Gemini key, for the length of one request (or one indexing job).

It arrives in the X-Gemini-Key header and lives in a context variable, so it's never in a database row, a log line, an
error message or a function's arguments. Only llm.py and embeddings.py read it, to call Gemini.
"""

import re
from contextvars import ContextVar

from fastapi import HTTPException, Request

from app.config import settings

HEADER = "X-Gemini-Key"
# Checked here because a header value httpx can't send would be quoted in its error message.
SHAPE = re.compile(r"[\w.-]{10,200}", re.ASCII)
_key: ContextVar[str | None] = ContextVar("visitor_gemini_key", default=None)

# The UI offers its key dialog next to any message that says "Gemini key" (frontend/src/ErrorNote.tsx).
BAD_KEY = "That Gemini key doesn't work. Check it for typos, or get a new free one at Google AI Studio."


async def read_key(request: Request) -> None:
    """A dependency of every route. Async, so the variable is set in the request's own context."""
    key = request.headers.get(HEADER) or None
    if key and not SHAPE.fullmatch(key):
        raise HTTPException(400, BAD_KEY)
    _key.set(key)


def has_key() -> bool:
    return _key.get() is not None


def gemini_key() -> str | None:
    """The visitor's key if this request brought one, else the owner's."""
    return _key.get() or settings.gemini_api_key
