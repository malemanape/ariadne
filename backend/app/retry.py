import logging
import re
import time
from collections.abc import Callable

import httpx

log = logging.getLogger(__name__)

RETRY_STATUSES = {429, 503}  # rate-limited, overloaded: both clear up if we wait
MAX_BACKOFF = 60.0  # seconds


def send_with_retry(
    send: Callable[[], httpx.Response], retries: int, what: str, deadline: float | None = None,
) -> httpx.Response:
    """Call send(); on 429/503 wait (Retry-After, else exponential backoff; at most MAX_BACKOFF) and retry. Raises on
    final failure. deadline: a time.monotonic() after which no retry starts, so a waiting user gets an answer."""
    for attempt in range(retries + 1):
        r = send()
        if r.status_code not in RETRY_STATUSES or attempt == retries:
            break
        if r.status_code == 429 and "PerDay" in r.text:  # Gemini's daily quota: waiting a minute won't help
            break
        wait = min(MAX_BACKOFF, _retry_after(r) or 2.0**attempt)  # a server may ask for an hour
        if deadline is not None and time.monotonic() + wait >= deadline:
            break
        log.warning("%s got %d; retry %d in %.1fs", what, r.status_code, attempt + 1, wait)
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
