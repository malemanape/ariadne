import re

import httpx

from app.config import settings
from app.retry import send_with_retry
from app.visitor import gemini_key

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

_client = httpx.Client(timeout=120)
# One line of a numbered reply: "3: text", "[3] text", "3. text".
NUMBERED_LINE = re.compile(r"^\s*\[?(\d+)\]?\s*[:.)-]\s*(.+?)\s*$", re.MULTILINE)


def _key(name: str) -> str:
    key = getattr(settings, f"{name}_api_key")
    if not key:
        raise RuntimeError(f"LLM_PROVIDER={name} needs {name.upper()}_API_KEY in .env")
    return key


def _post(url: str, **kwargs) -> httpx.Response:
    return send_with_retry(lambda: _client.post(url, **kwargs), settings.llm_max_retries, "LLM")


def check_gemini_key() -> None:
    """Raises if Gemini refuses this request's key. Lists one model: free, and no prompt is sent."""
    _client.get(GEMINI_URL, params={"pageSize": 1}, headers={"x-goog-api-key": gemini_key() or ""}).raise_for_status()


def numbered_lines(reply: str, ids: list[str]) -> dict[str, str]:
    """A reply of numbered lines -> {ids[n - 1]: text}, the first line for each number in range."""
    out: dict[str, str] = {}
    for m in NUMBERED_LINE.finditer(reply):
        if 1 <= (n := int(m.group(1))) <= len(ids):
            out.setdefault(ids[n - 1], m.group(2))
    return out


def ask_llm(prompt: str, system: str = "") -> str:
    """The only place the app talks to an LLM. Provider comes from LLM_PROVIDER."""
    provider, model = settings.llm_provider, settings.llm_model
    messages = [{"role": "system", "content": system}] if system else []
    messages.append({"role": "user", "content": prompt})

    if provider == "gemini":
        body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}]}
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        r = _post(
            f"{GEMINI_URL}/{model}:generateContent",
            headers={"x-goog-api-key": gemini_key() or _key("gemini")},
            json=body,
        )
        return r.json()["candidates"][0]["content"]["parts"][0]["text"]

    if provider == "groq":
        r = _post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {_key('groq')}"},
            json={"model": model, "messages": messages},
        )
        return r.json()["choices"][0]["message"]["content"]

    r = _post(
        f"{settings.ollama_url}/api/chat",
        json={"model": model, "messages": messages, "stream": False},
    )
    return r.json()["message"]["content"]
