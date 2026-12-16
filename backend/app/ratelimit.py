import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

from app.config import settings

# shortcut: in-process sliding windows, so limits are per worker and reset on restart; move to Redis/Postgres for multi-instance.
_hits: dict[str, deque[float]] = defaultdict(deque)
_lock = threading.Lock()  # sync routes run in a thread pool


def client_ip(request: Request) -> str:
    """The visitor's IP: from CLIENT_IP_HEADER behind a proxy, else the connection's."""
    if settings.client_ip_header and (ip := request.headers.get(settings.client_ip_header)):
        return ip
    return request.client.host if request.client else "unknown"


def check(request: Request, bucket: str, limit: int, window: float) -> None:
    """Allow `limit` calls per `window` seconds per client IP and bucket; otherwise 429 with Retry-After."""
    key, now = f"{bucket}:{client_ip(request)}", time.monotonic()
    with _lock:
        hits = _hits[key]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            wait = int(hits[0] + window - now) + 1
            raise HTTPException(429, f"Too many requests; try again in {wait}s.", headers={"Retry-After": str(wait)})
        hits.append(now)
