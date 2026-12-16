import logging
from collections.abc import Callable

import httpx

from app import db
from app.languages import language_of
from app.llm import ask_llm

log = logging.getLogger(__name__)

MAX_CODE_CHARS = 6000
SYSTEM = "You summarize code for a developer new to the codebase. Plain prose, 2-3 sentences, no preamble."


def summarize(node: dict, before_ai: Callable[[], None] = lambda: None) -> str:
    """The node's cached summary, or a new one from the LLM (then cached). Made on first open, never at index time.
    before_ai: called only when the LLM is needed; raises to refuse."""
    cache = True
    try:
        if cached := db.get_summary(node["id"]):
            return cached
    except httpx.HTTPStatusError as e:  # DB without migrations/003: summarize anyway, just don't cache
        log.warning("Summary cache unavailable (run migrations/003_node_summaries.sql?): %s", e)
        cache = False
    before_ai()
    text = ask_llm(
        f"What does this {node['kind']} ({node['path']}:{node['start_line']}) do?\n\n"
        f"```{language_of(node['path']) or ''}\n{node['code'][:MAX_CODE_CHARS]}\n```",
        SYSTEM,
    ).strip()
    if cache:
        try:
            db.set_summary(node["id"], text)
        except httpx.HTTPStatusError as e:  # the user still gets the summary they waited for
            log.warning("Could not cache summary for %s: %s", node["id"], e)
    return text
