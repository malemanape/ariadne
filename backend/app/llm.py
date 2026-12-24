import json
import logging
import re
import time
from collections.abc import Iterable, Iterator
from functools import partial

import httpx

from app.config import settings
from app.retry import send_with_retry
from app.visitor import gemini_key

log = logging.getLogger(__name__)
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

_client = httpx.Client(timeout=120)  # each call sets its own, from LLM_TIMEOUT
# One line of a numbered reply: "3: text", "[3] text", "3. text".
NUMBERED_LINE = re.compile(r"^\s*\[?(\d+)\]?\s*[:.)-]\s*(.+?)\s*$", re.MULTILINE)


def _key(name: str) -> str:
    key = getattr(settings, f"{name}_api_key")
    if not key:
        raise RuntimeError(f"LLM_PROVIDER={name} needs {name.upper()}_API_KEY in .env")
    return key


def _deadline() -> float:
    """When a call, retries included, must be done by: someone is waiting on it."""
    return time.monotonic() + settings.llm_timeout


def _timeout(deadline: float) -> httpx.Timeout:
    """httpx times each connect and read, not a whole call: none of them may outlast the deadline."""
    left = max(1.0, deadline - time.monotonic())
    return httpx.Timeout(left, connect=min(10.0, left))


def _send(prompt: str, system: str, stream: bool) -> httpx.Response:
    """One call, retried on 429/503; if LLM_MODEL stays overloaded (503) or silent for half of LLM_TIMEOUT,
    LLM_FALLBACK_MODEL gets the rest of the time."""
    end = _deadline()
    fallback = settings.llm_fallback_model
    models = [settings.llm_model] + ([fallback] if fallback and fallback != settings.llm_model else [])
    for i, model in enumerate(models):
        last = i == len(models) - 1
        deadline = end if last else end - settings.llm_timeout / 2
        url, args = _request(prompt, system, stream, model)
        try:
            return send_with_retry(partial(_open if stream else _post, url, args, deadline), settings.llm_max_retries, "LLM", deadline)
        except httpx.HTTPStatusError as e:
            if e.response.status_code != 503 or last:
                raise
            log.warning("LLM %s is overloaded; trying %s", model, models[i + 1])
        except httpx.TimeoutException:
            if last:
                raise
            log.warning("LLM %s didn't answer in time; trying %s", model, models[i + 1])
    raise AssertionError("unreachable")


def check_gemini_key() -> None:
    """Raises if Gemini refuses this request's key. Lists one model: free, and no prompt is sent."""
    headers = {"x-goog-api-key": gemini_key() or ""}
    _client.get(GEMINI_URL, params={"pageSize": 1}, headers=headers, timeout=15).raise_for_status()


def numbered_lines(reply: str, ids: list[str]) -> dict[str, str]:
    """A reply of numbered lines -> {ids[n - 1]: text}, the first line for each number in range."""
    out: dict[str, str] = {}
    for m in NUMBERED_LINE.finditer(reply):
        if 1 <= (n := int(m.group(1))) <= len(ids):
            out.setdefault(ids[n - 1], m.group(2))
    return out


def _request(prompt: str, system: str, stream: bool, model: str) -> tuple[str, dict]:
    """URL and httpx arguments for one call to the provider in LLM_PROVIDER."""
    provider = settings.llm_provider
    messages = [{"role": "system", "content": system}] if system else []
    messages.append({"role": "user", "content": prompt})

    if provider == "gemini":
        body: dict = {"contents": [{"role": "user", "parts": [{"text": prompt}]}]}
        if system:
            body["systemInstruction"] = {"parts": [{"text": system}]}
        if settings.llm_thinking_level and model == settings.llm_model:  # the fallback may be a model that refuses it
            body["generationConfig"] = {"thinkingConfig": {"thinkingLevel": settings.llm_thinking_level}}
        method = "streamGenerateContent" if stream else "generateContent"
        args: dict = {"headers": {"x-goog-api-key": gemini_key() or _key("gemini")}, "json": body}
        if stream:
            args["params"] = {"alt": "sse"}  # server-sent events instead of one JSON array that ends with the reply
        return f"{GEMINI_URL}/{model}:{method}", args

    if provider == "groq":
        body = {"model": model, "messages": messages} | ({"stream": True} if stream else {})
        return GROQ_URL, {"headers": {"Authorization": f"Bearer {_key('groq')}"}, "json": body}

    return f"{settings.ollama_url}/api/chat", {"json": {"model": model, "messages": messages, "stream": stream}}


def ask_llm(prompt: str, system: str = "", usage: dict | None = None) -> str:
    """The only place the app talks to an LLM. Provider comes from LLM_PROVIDER.
    usage: a dict to add the tokens used to (see _tokens)."""
    r = _send(prompt, system, stream=False).json()
    if usage is not None:
        usage.update(_tokens(r))
    if settings.llm_provider == "gemini":
        # A long reply can come in several parts; one without any text is an error, as it was with parts[0].
        texts = [p["text"] for p in r["candidates"][0]["content"]["parts"] if "text" in p and not p.get("thought")]
        if not texts:
            raise KeyError("no text")
        return "".join(texts)
    if settings.llm_provider == "groq":
        return r["choices"][0]["message"]["content"]
    return r["message"]["content"]


def stream_llm(prompt: str, system: str = "", usage: dict | None = None) -> Iterator[str]:
    """ask_llm, but the reply arrives in pieces as the model writes it. Nothing is sent until the first piece is asked
    for; 429/503 are retried before the first piece only, since a reply can't be taken back once it's shown.
    usage is complete once the last piece is read."""
    r = _send(prompt, system, stream=True)  # LLM_TIMEOUT runs to the first piece; then each may take what was left
    try:
        if settings.llm_provider == "ollama":  # newline-delimited JSON, not SSE
            events = (json.loads(line) for line in r.iter_lines() if line.strip())
        else:
            events = (json.loads(d) for d in sse_data(r.iter_lines()) if d != "[DONE]")  # [DONE]: Groq's last event
        for event in events:
            if usage is not None:
                usage.update(_tokens(event))  # Gemini counts up in every event, the others say it once at the end
            if text := _piece(event):
                yield text
    finally:
        r.close()


def _post(url: str, args: dict, deadline: float) -> httpx.Response:
    return _client.post(url, timeout=_timeout(deadline), **args)


def _open(url: str, args: dict, deadline: float) -> httpx.Response:
    """Send without reading the body. A refusal is read whole, so retry.py can look at its text and raise with it."""
    r = _client.send(_client.build_request("POST", url, timeout=_timeout(deadline), **args), stream=True)
    if r.is_error:
        r.read()
        r.close()
    return r


def sse_data(lines: Iterable[str]) -> Iterator[str]:
    """The data of each server-sent event; an event's data lines are joined with newlines, as the SSE spec says."""
    data: list[str] = []
    for line in lines:
        if line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))
        elif not line and data:
            yield "\n".join(data)
            data = []
    if data:
        yield "\n".join(data)


def _tokens(reply: dict) -> dict[str, int]:
    """The tokens a reply (or one streamed event) says it used, whichever provider sent it; what it doesn't say is left out.
    cached_tokens: the part of input_tokens the provider had in its own cache."""
    if settings.llm_provider == "gemini":
        u = reply.get("usageMetadata") or {}
        written = (u.get("candidatesTokenCount") or 0) + (u.get("thoughtsTokenCount") or 0)  # thinking is paid for too
        counts = (u.get("promptTokenCount"), written, u.get("cachedContentTokenCount"))
    elif settings.llm_provider == "groq":  # x_groq: where a stream has it
        u = reply.get("usage") or (reply.get("x_groq") or {}).get("usage") or {}
        counts = (u.get("prompt_tokens"), u.get("completion_tokens"), (u.get("prompt_tokens_details") or {}).get("cached_tokens"))
    else:
        counts = (reply.get("prompt_eval_count"), reply.get("eval_count"), None)
    return {name: n for name, n in zip(("input_tokens", "output_tokens", "cached_tokens"), counts) if n}


def _piece(event: dict) -> str:
    """The text in one streamed event, whichever provider sent it. Events without text (usage, finish reasons) give ""."""
    if "error" in event:  # a failure after the reply began; its message may quote the request, so it isn't kept
        raise ValueError("the LLM stopped with an error mid-reply")
    if settings.llm_provider == "gemini":
        candidates = event.get("candidates") or [{}]
        return "".join(p.get("text", "") for p in candidates[0].get("content", {}).get("parts", []))
    if settings.llm_provider == "groq":
        choices = event.get("choices") or [{}]
        return choices[0].get("delta", {}).get("content") or ""
    return event.get("message", {}).get("content", "")
