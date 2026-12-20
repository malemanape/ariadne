from fastapi.testclient import TestClient
from starlette.requests import Request

from app import ratelimit
from app.main import app


def test_health():
    assert TestClient(app).get("/health").json() == {"status": "ok"}


def test_only_the_frontend_origin_may_call_from_a_browser():
    def allowed(origin: str) -> str | None:
        return TestClient(app).get("/health", headers={"Origin": origin}).headers.get("access-control-allow-origin")

    assert allowed("https://ariadne.test") == "https://ariadne.test"
    assert allowed("https://evil.test") is None


def test_client_ip_comes_from_the_proxy_header_only_when_configured(monkeypatch):
    request = Request({"type": "http", "client": ("10.0.0.1", 1), "headers": [(b"cf-connecting-ip", b"203.0.113.9")]})
    assert ratelimit.client_ip(request) == "10.0.0.1"
    monkeypatch.setattr(ratelimit.settings, "client_ip_header", "CF-Connecting-IP")
    assert ratelimit.client_ip(request) == "203.0.113.9"


def test_a_forwarded_list_gives_the_entry_our_proxy_added(monkeypatch):
    header = [(b"x-forwarded-for", b"1.2.3.4, 203.0.113.9")]
    request = Request({"type": "http", "client": ("10.0.0.1", 1), "headers": header})
    monkeypatch.setattr(ratelimit.settings, "client_ip_header", "X-Forwarded-For")
    assert ratelimit.client_ip(request) == "203.0.113.9"


def test_windows_of_quiet_visitors_are_dropped(monkeypatch):
    from collections import defaultdict, deque

    now = ratelimit.time.monotonic()
    hits = defaultdict(deque, {f"ask:10.0.0.{i}": deque([now - ratelimit.MAX_WINDOW - 1]) for i in range(3)})
    hits["ask:10.0.0.9"] = deque([now])  # still in its window: kept
    monkeypatch.setattr(ratelimit, "_hits", hits)
    monkeypatch.setattr(ratelimit, "SWEEP_AT", 4)
    request = Request({"type": "http", "client": ("10.0.0.5", 1), "headers": []})
    ratelimit.check(request, "ask", 5, 60)
    assert set(hits) == {"ask:10.0.0.9", "ask:10.0.0.5"}
