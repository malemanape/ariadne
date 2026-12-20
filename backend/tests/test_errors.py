import json

import httpx
import pytest

from app.errors import DATABASE_DOWN, ai_problem, indexing_problem
from app.github import RateLimited, TooBig


def http_error(url: str, status: int) -> httpx.HTTPStatusError:
    request = httpx.Request("GET", url)
    return httpx.HTTPStatusError(f"{status} for {url}", request=request, response=httpx.Response(status, request=request))


@pytest.mark.parametrize(("error", "says"), [
    (ValueError("No readable text files found in this repo"), "No readable text files"),
    (TooBig(30_500, []), "Pick a folder"),
    (RateLimited(0), "GitHub's request limit"),
    (http_error("https://api.github.com/repos/o/r", 403), "GitHub"),
    (http_error("https://generativelanguage.googleapis.com/v1beta/models/x", 503), "The AI is busy"),
    (http_error("https://secret-project.supabase.co/rest/v1/nodes", 400), "Something went wrong"),
    (json.JSONDecodeError("Expecting value", "", 0), "Something went wrong"),  # a ValueError, but not one of ours
    (KeyError("default_branch"), "Something went wrong"),
])
def test_indexing_problems_are_plain_words_without_raw_details(error, says):
    message = indexing_problem(error)
    assert says in message
    assert not any(raw in message for raw in ("http", "Expecting", "default_branch", "40"))


def test_a_database_failure_is_not_blamed_on_the_ai():
    assert ai_problem(http_error("http://localhost/rest/v1/rpc/match_nodes", 500)) == (503, DATABASE_DOWN)


def test_a_slow_ai_says_so():
    e = httpx.ReadTimeout("timed out", request=httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/models/x"))
    assert ai_problem(e) == (503, "The AI is taking too long right now. Try again in a minute.")
