import hmac
import threading
import time
from collections import defaultdict, deque
from datetime import UTC, datetime

from fastapi import HTTPException, Request

from app.config import settings

# shortcut: in-process sliding windows, so limits are per worker and reset on restart; move to Redis/Postgres for multi-instance.
_hits: dict[str, deque[float]] = defaultdict(deque)
_lock = threading.Lock()  # sync routes run in a thread pool
# Windows of visitors gone quiet are dropped once there are this many, so a long-running server doesn't keep one per IP
# it ever saw. MAX_WINDOW: the longest window any limit uses (main.py).
SWEEP_AT = 10_000
MAX_WINDOW = 3600


def client_ip(request: Request) -> str:
    """The visitor's IP: from CLIENT_IP_HEADER behind a proxy, else the connection's.

    A list such as X-Forwarded-For gives its last entry: the one our proxy added. Entries before it came from the
    visitor and can be made up.
    """
    value = request.headers.get(settings.client_ip_header) if settings.client_ip_header else None
    if value and (ip := value.split(",")[-1].strip()):
        return ip
    return request.client.host if request.client else "unknown"


def visitor_id(request: Request) -> str:
    """Tells visitors apart for a day without storing their IP: a keyed hash that changes every day."""
    day = datetime.now(UTC).date()
    return hmac.new(settings.supabase_key.encode(), f"{day} {client_ip(request)}".encode(), "sha256").hexdigest()[:32]


class BodyLimit:
    """ASGI middleware: refuse a request body over `max_bytes`, counted as it arrives."""

    def __init__(self, app, max_bytes: int):
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope, receive, send):
        seen = 0

        async def counted():
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > self.max_bytes:
                raise HTTPException(413, "That request is too big.")
            return message

        await self.app(scope, counted if scope["type"] == "http" else receive, send)


def check(request: Request, bucket: str, limit: int, window: float) -> None:
    """Allow `limit` calls per `window` seconds per client IP and bucket; otherwise 429 with Retry-After."""
    key, now = f"{bucket}:{client_ip(request)}", time.monotonic()
    with _lock:
        if len(_hits) >= SWEEP_AT:
            for stale in [k for k, h in _hits.items() if not h or h[-1] <= now - MAX_WINDOW]:
                del _hits[stale]
        hits = _hits[key]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            wait = int(hits[0] + window - now) + 1
            when = f"{wait} seconds" if wait < 120 else f"{wait // 60 + 1} minutes"
            raise HTTPException(429, f"Too many requests. Try again in {when}.", headers={"Retry-After": str(wait)})
        hits.append(now)
