"""What went wrong, in words a visitor can act on. Raw errors go to the log only."""

import httpx

from app.config import settings
from app.github import RateLimited, TooBig
from app.visitor import BAD_KEY, has_key

GEMINI_HOST = "generativelanguage.googleapis.com"
DATABASE_DOWN = "Ariadne's database isn't answering. Try again in a minute."
KEY_USED_UP = "Your Gemini key has used up its allowance for now. Free keys refill every day: try again later, or use another Gemini key."
SHARED_USED_UP = "Ariadne's shared allowance is used up for now. Add your own free Gemini key to keep going, or come back later."


def _host(e: httpx.HTTPError) -> str:
    try:
        return e.request.url.host
    except RuntimeError:  # raised without a request
        return ""


def from_gemini(e: Exception) -> bool:
    return isinstance(e, httpx.HTTPError) and _host(e) == GEMINI_HOST


def ai_problem(e: httpx.HTTPError) -> tuple[int, str]:
    """An AI provider's failure -> (status, message) for our own response."""
    if _host(e) == httpx.URL(settings.supabase_url).host:  # the database, read on the way to the AI
        return 503, DATABASE_DOWN
    if isinstance(e, httpx.TimeoutException):
        return 503, "The AI is taking too long right now. Try again in a minute."
    if not isinstance(e, httpx.HTTPStatusError):
        return 503, "Can't reach the AI right now. Try again in a minute."
    status = e.response.status_code
    theirs = has_key() and from_gemini(e)  # the visitor's key was the one refused
    if theirs and (status in (401, 403) or (status == 400 and "API_KEY" in e.response.text)):
        return 400, BAD_KEY
    if theirs and status == 429:
        return 429, KEY_USED_UP
    if status == 429 and settings.public_site:
        return 429, SHARED_USED_UP
    return 503, "The AI is busy right now. Try again in a minute."


def indexing_problem(e: Exception) -> str:
    """Why a repo couldn't be indexed. Saved with the repo and shown on the problem screen."""
    if type(e) in (ValueError, TooBig, RateLimited):  # ours, written to be read; subclasses (a JSON error, say) aren't
        return str(e)
    if from_gemini(e):
        return ai_problem(e)[1]
    if isinstance(e, httpx.HTTPError) and "github" in _host(e):
        return "GitHub isn't answering, or is limiting requests. Try again in a few minutes."
    return "Something went wrong while building this city. Try again in a minute."
