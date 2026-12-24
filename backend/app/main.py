import asyncio
import hashlib
import json
import logging
import time
from collections.abc import Iterable, Iterator
from contextlib import asynccontextmanager, contextmanager
from typing import Literal
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app import (
    db,
    github,
    impact,
    indexer,
    llm,
    pr,
    ratelimit,
    repo_map,
    retrieval,
    summaries,
    tour,
    visitor,
)
from app.config import settings
from app.errors import DATABASE_DOWN, SHARED_USED_UP, ai_problem
from app.github import PART, parse_repo_url, part_of
from app.lang.base import SECTION_SEP

log = logging.getLogger(__name__)
# Uvicorn prints its own logger at INFO. The app's loggers show warnings only, and turning INFO on for all of them would
# also print httpx's request URLs, which can hold words of a question.
server_log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await run_in_threadpool(indexer.recover)  # before any request can queue a new job
    indexer.start_worker()
    yield


app = FastAPI(title="Ariadne", lifespan=lifespan, dependencies=[Depends(visitor.read_key)])
app.add_middleware(ratelimit.BodyLimit, max_bytes=10_000)  # the largest real request is a 500-character question
if settings.frontend_origin:
    app.add_middleware(
        CORSMiddleware, allow_origins=[settings.frontend_origin], allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", visitor.HEADER],
    )
EVENTS_POLL_SECONDS = 0.5
# Per client IP, (calls, seconds): protect the free-tier LLM and embedding quotas.
INDEX_LIMIT = (5, 3600)
ASK_LIMIT = (6, 60)
SUMMARY_LIMIT = (30, 60)  # one per file or function opened for the first time
KEY_CHECK_LIMIT = (10, 60)
HOTSPOTS_LIMIT = (10, 3600)  # a new repo's hotspots cost ~31 GitHub requests, from a limit the whole site shares
PR_LIMIT = (20, 3600)  # one or two GitHub requests each, from the same limit
COMPARE_LIMIT = (20, 3600)  # two GitHub requests to list the versions, four or more to compare two, from the same limit
NEEDS_KEY_TO_BUILD = "Building a new city needs your own free Gemini key. The example repos are ready to explore without one."
NEEDS_KEY_TO_REFRESH = "Refreshing a city needs your own free Gemini key, like building one."
NO_REFRESH = "Refresh isn't set up on this server yet."  # migrations/012_refresh.sql hasn't been run
NEEDS_KEY_TO_ASK = "This city runs on your own free Gemini key. Add one to ask questions, or try an example repo without one."
FREE_QUESTIONS_USED = "You've used today's free questions. Add your own free Gemini key to keep asking, or come back tomorrow."
NOT_BUILT = "Nobody has built this city yet, or it was cleared away after a quiet month. You can build it now."
NO_ANSWER = "The AI gave no answer this time. Try again, or word it differently."
GONE = "This city isn't here any more. Try again from the start screen to rebuild it."
MAX_QUESTION = 500  # characters


class RepoIn(BaseModel):
    url: str = Field(max_length=300)
    build: bool = True  # False: opened from a shared link, which may show a city but never start (and pay for) one


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=MAX_QUESTION)
    node_id: UUID | None = None  # what the visitor is looking at: "this" in the question
    dev: bool = False  # send `stats` with the answer, for the ?dev=1 panel


class PullIn(BaseModel):
    link: str = Field(max_length=300)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, e: RequestValidationError):
    """Plain words instead of pydantic's list, which would also repeat what was sent."""
    fields = {err["loc"][-1] for err in e.errors()}
    if "question" in fields:
        message = f"Ask a question of up to {MAX_QUESTION} characters."
    elif "url" in fields:
        message = "Paste a GitHub repo link, like https://github.com/owner/repo."
    elif "link" in fields:
        message = github.NOT_A_PR
    elif fields & {"old", "new"}:
        message = "Name two versions to compare: branches, tags or commits."
    else:
        message = "Ariadne didn't understand that request."
    return JSONResponse({"detail": message}, 422)


@app.exception_handler(httpx.HTTPError)
def database_down(_: Request, e: httpx.HTTPError):
    """AI and GitHub failures are handled where they happen, so this is Supabase: paused, down or missing a migration."""
    log.error("Database call failed: %r", e)
    return JSONResponse({"detail": DATABASE_DOWN}, 503)


def _cached(repo_id: str, key: str) -> dict | None:
    try:
        return db.get_cached(repo_id, key)
    except httpx.HTTPError as e:  # make it again rather than fail
        log.warning("Cache unavailable (run migrations/009_ship.sql?): %s", e)
        return None


def _remember(repo_id: str, key: str, value: dict) -> None:
    try:
        db.set_cached(repo_id, key, value)
    except httpx.HTTPError as e:  # the visitor still gets what they waited for
        log.warning("Couldn't cache %s: %s", key, e)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/key/check")
def check_key(request: Request):
    """Does Gemini accept the key in the X-Gemini-Key header? Asked once, when a visitor adds it."""
    ratelimit.check(request, "key", *KEY_CHECK_LIMIT)
    if not visitor.has_key():
        raise HTTPException(400, visitor.BAD_KEY)
    with _ai_errors("Key check"):
        llm.check_gemini_key()
    return {"ok": True}


def _allow_ai(request: Request, repo: dict, kind: Literal["question", "summary", "extra"]) -> None:
    """Before any AI call for a visitor. On the public site the owner's key pays for the example repos only, within a
    few questions per visitor and a cap for the whole site."""
    owner_pays = settings.public_site and not visitor.has_key()
    if owner_pays and not repo.get("is_example"):
        raise HTTPException(403, NEEDS_KEY_TO_ASK)
    if kind == "summary":
        ratelimit.check(request, "summary", *SUMMARY_LIMIT)
    else:
        ratelimit.check(request, "ask", *ASK_LIMIT)
    if not owner_pays:
        return
    if kind == "question":
        if not db.take_quota("visitor questions", ratelimit.visitor_id(request), settings.free_questions_per_day):
            raise HTTPException(429, FREE_QUESTIONS_USED)
        within_cap = db.take_quota("site questions", "", settings.daily_question_cap)
    else:
        within_cap = db.take_quota("site extras", "", settings.daily_extras_cap)
    if not within_cap:
        raise HTTPException(429, SHARED_USED_UP)


def _allow_indexing(request: Request, needs_key: str) -> None:
    """Before building or refreshing a city: on the public site only with the visitor's own key, and a few an hour."""
    if settings.public_site and not visitor.has_key():
        raise HTTPException(403, needs_key)
    ratelimit.check(request, "index", *INDEX_LIMIT)


@app.post("/repos", status_code=202)
def add_repo(body: RepoIn, request: Request):
    try:
        owner, name = parse_repo_url(body.url)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    url = f"https://github.com/{owner}/{name}"  # canonical, so URL variants share one row
    if part := part_of(body.url):  # one folder of a huge repo: a city of its own
        url += PART + part
    existing = db.find_repo(url)
    if existing and existing["status"] != "failed":
        try:
            db.touch_repo(existing["id"])
        except httpx.HTTPError as e:  # opening it matters more
            log.warning("Couldn't note that %s was opened (run migrations/009_ship.sql?): %s", url, e)
        return existing
    if not body.build:
        raise HTTPException(404, NOT_BUILT)
    _allow_indexing(request, NEEDS_KEY_TO_BUILD)  # only new indexing costs quota; known repos above are free
    if existing:
        db.delete_repo(existing["id"])  # retry a failed index from scratch
    try:
        repo = db.create_repo(url, owner, name)
    except httpx.HTTPStatusError as e:
        if e.response.status_code != 409 or not (repo := db.find_repo(url)):  # 409: added at the same moment by another request
            raise
        return repo
    indexer.enqueue(repo["id"], url)
    return repo


def _repo_or_404(repo_id: UUID) -> dict:
    repo = db.get_repo(str(repo_id))
    if not repo:
        raise HTTPException(404, GONE)
    return repo


def _ready_repo(repo_id: UUID) -> dict:
    repo = _repo_or_404(repo_id)
    if repo["status"] != "ready":
        raise HTTPException(409, "This city isn't built yet. Try again when it's ready.")
    return repo


@app.get("/repos/{repo_id}")
def read_repo(repo_id: UUID):
    return _repo_or_404(repo_id)


@app.post("/repos/{repo_id}/refresh", status_code=202)
def refresh_repo(repo_id: UUID, request: Request):
    """Re-index what changed on GitHub since this city was built. The city stays open meanwhile. Follow it on /events,
    which ends in `ready` with `changed` (how many files) or `failed`; without `changed`, a restart cut it off."""
    repo = _ready_repo(repo_id)
    if "commit_sha" not in repo:
        raise HTTPException(503, NO_REFRESH)
    if not indexer.refreshing(repo["id"]):  # else follow the one that is running
        _allow_indexing(request, NEEDS_KEY_TO_REFRESH)
        indexer.enqueue_refresh(repo["id"])
    return {"id": repo["id"]}


@app.get("/repos/{repo_id}/events")
async def repo_events(repo_id: UUID):
    """Server-Sent Events: one `data: {"stage": ...}` per change until `ready` or `failed`, then the stream ends."""
    repo = await run_in_threadpool(_repo_or_404, repo_id)

    async def stream():
        last = None
        while True:
            if (p := indexer.PROGRESS.get(repo["id"])) is None:  # not indexed by this process: use what the DB has
                r = await run_in_threadpool(db.get_repo, repo["id"]) or {"status": "failed", "error": GONE}
                saved = r.get("progress") or {}
                p = {"stage": r["status"]} | ({"error": r["error"]} if r.get("error") else {})
                if r["status"] == "indexing":
                    p = saved or p
                elif r["status"] == "failed" and "parts" in saved:
                    p["parts"] = saved["parts"]
            if p != last:
                yield f"data: {json.dumps(p)}\n\n"
                last = p
            if p["stage"] in ("ready", "failed"):
                return
            await asyncio.sleep(EVENTS_POLL_SECONDS)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


def _answer_key(body: AskIn) -> str:
    """Same question (case and spacing ignored) + same thing in view -> the same answer."""
    same = " ".join(body.question.lower().split()) + (f"\n{body.node_id}" if body.node_id else "")
    return "ask:" + hashlib.sha256(same.encode()).hexdigest()


@app.post("/repos/{repo_id}/saved-answer")
def saved_answer(repo_id: UUID, body: AskIn) -> dict | None:
    """The cached answer to a question, or null. A shared link looks here, so opening one never calls the AI. It's a POST
    to keep the question out of the access log."""
    start = time.monotonic()
    cached = _cached(_ready_repo(repo_id)["id"], _answer_key(body))
    return cached and _measured(cached, {}, start, body.dev, from_cache=True)


@app.post("/repos/{repo_id}/ask")
def ask(repo_id: UUID, body: AskIn, request: Request):
    """The answer as JSON; or, with `Accept: text/event-stream`, as it's written (see _answer_events)."""
    start = time.monotonic()
    repo = _ready_repo(repo_id)
    streaming = "text/event-stream" in request.headers.get("accept", "")
    key = _answer_key(body)
    if (cached := _cached(repo["id"], key)) is not None:  # free and not rate-limited
        cached = _measured(cached, {}, start, body.dev, from_cache=True)
        return _sse([_event("delta", {"text": cached["answer"]}), _event("done", cached)]) if streaming else cached
    viewed = _node_or_404(repo_id, body.node_id) if body.node_id else None
    _allow_ai(request, repo, "question")
    if not streaming:
        with _ai_errors("Ask"):
            result = retrieval.answer(repo["id"], body.question, viewed)
        stats = result.pop("stats", {})  # about this request, so not part of what is cached
        _remember(repo["id"], key, result)
        return _measured(result, stats, start, body.dev)
    # Everything up to the first piece runs before the response starts, so its failures get the JSON route's statuses.
    with _ai_errors("Ask", ValueError):  # ValueError: a streamed event that isn't JSON, or an error event
        asked = retrieval.prepare(repo["id"], body.question, viewed=viewed)
        pieces = retrieval.stream(asked)
        if (first := next(pieces, None)) is None:
            raise KeyError("no text")
    return _sse(_answer_events(repo["id"], key, asked, first, pieces, start, body.dev))


def _measured(result: dict, stats: dict, start: float, dev: bool, from_cache: bool = False) -> dict:
    """Logs what an answer took and cost (never the question or a key), and adds it to the answer if `dev` asked for it."""
    stats = stats | {"from_cache": from_cache, "total_ms": round((time.monotonic() - start) * 1000)}
    server_log.info("Answer: %s", json.dumps(stats))
    return result | {"stats": stats} if dev else result


def _answer_events(
    repo_id: str, key: str, asked: retrieval.Asked, first: str, rest: Iterator[str], start: float, dev: bool,
) -> Iterator[str]:
    """`delta` {text} per piece, then `done` {answer, sources, node_ids, read, and stats if `dev`}; `error` {detail} if the
    reply breaks off."""
    pieces = [first]
    yield _event("delta", {"text": first})
    try:
        for piece in rest:
            pieces.append(piece)
            yield _event("delta", {"text": piece})
    except Exception as e:  # the status line is already sent: say it in an event, and keep a half answer out of the cache
        if (problem := _ai_problem("Ask", e)) is None:
            log.exception("Ask stream failed")
            problem = (500, "Something went wrong on the server. Try again in a minute.")
        yield _event("error", {"detail": problem[1]})
        return
    result = retrieval.finish(asked, "".join(pieces))
    _remember(repo_id, key, result)
    yield _event("done", _measured(result, asked.stats, start, dev))


def _event(name: str, data: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(data)}\n\n"


def _sse(events: Iterable[str]) -> StreamingResponse:
    # X-Accel-Buffering: tells nginx-style proxies to pass each event on instead of holding the whole reply.
    return StreamingResponse(events, media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _ai_problem(what: str, e: Exception) -> tuple[int, str] | None:
    """A provider failure -> (status, message) the UI can show, or None if it isn't one."""
    if isinstance(e, (httpx.HTTPStatusError, httpx.TransportError)):
        log.warning("%s failed: %r", what, e)
        return ai_problem(e)
    if isinstance(e, (KeyError, IndexError, ValueError)):  # a reply without text: Gemini filtered it, say
        log.warning("%s: unexpected reply, %r", what, e)
        return 503, NO_ANSWER
    return None


@contextmanager
def _ai_errors(what: str, *also: type[Exception]):
    """Provider failures -> a clear message the UI can show."""
    try:
        yield
    except (httpx.HTTPStatusError, httpx.TransportError, KeyError, IndexError, *also) as e:
        raise HTTPException(*_ai_problem(what, e)) from None


@app.get("/repos/{repo_id}/tour")
def repo_tour(repo_id: UUID, request: Request):
    """A guided tour: key files in reading order (from the import graph), each with an LLM blurb. Cached per repo."""
    repo = _ready_repo(repo_id)
    if (cached := _cached(repo["id"], "tour")) is not None:
        return cached
    _allow_ai(request, repo, "extra")
    with _ai_errors("Tour"):
        result = tour.build(repo["id"])
    _remember(repo["id"], "tour", result)
    return result


@app.get("/repos/{repo_id}/hotspots")
def repo_hotspots(repo_id: UUID, request: Request):
    """How many of the latest commits touched each file (from the GitHub API). Cached per repo."""
    repo = _repo_or_404(repo_id)
    if (cached := _cached(repo["id"], "hotspots")) is not None:
        return cached
    ratelimit.check(request, "hotspots", *HOTSPOTS_LIMIT)
    try:
        result = github.recent_changes(repo["owner"], repo["name"])
    except (httpx.HTTPError, ValueError) as e:
        token = "" if settings.github_token else " (no GITHUB_TOKEN: 60 GitHub requests an hour for the server's IP)"
        log.warning("Hotspots for %s failed: %s%s", repo["url"], e, token)
        if isinstance(e, github.RateLimited):
            raise HTTPException(503, str(e)) from None
        raise HTTPException(503, "Couldn't read the commit history from GitHub; it may be busy. Try again later.") from None
    _remember(repo["id"], "hotspots", result)
    return result


@app.post("/repos/{repo_id}/pr")
def explain_pull_request(repo_id: UUID, body: PullIn, request: Request):
    """A pull request of this repo: what it changes here, the blast radius of that, and an explanation with its thread.
    Cached per commit of the pull request. It counts as a question."""
    repo = _ready_repo(repo_id)
    try:
        owner, name, number = github.parse_pr_url(body.link)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    if (owner.lower(), name.lower()) != (repo["owner"].lower(), repo["name"].lower()):
        raise HTTPException(400, f"That pull request belongs to {owner}/{name}, but this city is {repo['owner']}/{repo['name']}. Open that repo first.")
    ratelimit.check(request, "pr", *PR_LIMIT)
    try:
        pull = github.pull_request(repo["owner"], repo["name"], number)
        key = f"pr:{number}:{pull['head']['sha']}"
        if (cached := _cached(repo["id"], key)) is not None:
            return cached
        files = github.pull_files(repo["owner"], repo["name"], number)
    except github.RateLimited as e:
        raise HTTPException(503, str(e)) from None
    except ValueError:
        raise HTTPException(404, f"GitHub has no pull request #{number} in this repo.") from None
    except httpx.HTTPError as e:
        log.warning("Pull request %s of %s failed: %r", number, repo["url"], e)
        raise HTTPException(503, "Couldn't read the pull request from GitHub; it may be busy. Try again later.") from None
    _allow_ai(request, repo, "question")
    traced = pr.trace(repo["id"], files)
    with _ai_errors("Pull request"):
        result = pr.explain(pull, files, traced)
    result["pull"] = {"number": number, "title": pull["title"], "total": pull["changed_files"]} | traced
    _remember(repo["id"], key, result)
    return result


@app.get("/repos/{repo_id}/versions")
def repo_versions(repo_id: UUID, request: Request):
    """The branches and latest commits of this repo, to pick two from. Not cached: they move."""
    repo = _ready_repo(repo_id)
    ratelimit.check(request, "versions", *COMPARE_LIMIT)
    with _github_errors(repo, "Couldn't read the branches from GitHub; it may be busy. Try again later."):
        return github.versions(repo["owner"], repo["name"])


@app.get("/repos/{repo_id}/compare")
def compare_versions(repo_id: UUID, request: Request, old: str = Query(min_length=1, max_length=200), new: str = Query(min_length=1, max_length=200)):
    """The files added, removed and changed between two branches, tags or commits. From GitHub's file lists alone: no
    embeddings, no LLM, and nothing is stored."""
    repo = _ready_repo(repo_id)
    ratelimit.check(request, "compare", *COMPARE_LIMIT)
    with _github_errors(repo, "Couldn't read the two versions from GitHub; it may be busy. Try again later."):
        return github.compare(repo["owner"], repo["name"], old.strip(), new.strip(), part_of(repo["url"]))


@contextmanager
def _github_errors(repo: dict, busy: str):
    try:
        yield
    except github.RateLimited as e:
        raise HTTPException(503, str(e)) from None
    except ValueError as e:  # a name GitHub doesn't know
        raise HTTPException(404, str(e)) from None
    except httpx.HTTPError as e:
        log.warning("Reading versions of %s failed: %r", repo["url"], e)
        raise HTTPException(503, busy) from None


@app.get("/repos/{repo_id}/map")
def repo_map_view(repo_id: UUID):
    """Files with their classes and functions, and the edges between them: what the 3D view builds its city and rooms from."""
    rid = _ready_repo(repo_id)["id"]
    # Docs build like code: top headings are floors (as classes are), the sections under them rooms (as functions).
    sections = db.list_nodes(rid, "section")
    top = [s for s in sections if SECTION_SEP not in s["name"]]
    nested = [s for s in sections if SECTION_SEP in s["name"]]
    return repo_map.build(
        db.list_nodes(rid, "file"), db.list_nodes(rid, "class") + top, db.list_nodes(rid, "function") + nested,
        db.list_edges(rid, "contains"), {kind: db.list_edges(rid, kind) for kind in ("imports", "calls", "inherits", "links", "embeds")},
        db.details(rid), db.list_nodes(rid, "route"), db.list_edges(rid, "handles"),
    )


@app.get("/repos/{repo_id}/graph")
def graph(repo_id: UUID, level: Literal["file", "function"] = "file"):
    """Files and the imports (code) or links (docs) between them, or functions (plus the web routes they serve)
    and the calls between them. Plain JSON for React Flow."""
    rid = _ready_repo(repo_id)["id"]
    if level == "file":
        # Code imports, doc links, and each skill with the files it uses (skills first, so they lead their cluster).
        edges = db.list_edges(rid, "imports") + db.list_edges(rid, "links") + db.list_edges(rid, "uses")
        return {"nodes": db.list_nodes(rid, "skill") + db.list_nodes(rid, "file"), "edges": edges}
    routes, functions, handles = db.list_nodes(rid, "route"), db.list_nodes(rid, "function"), db.list_edges(rid, "handles")
    # A Django route may lead to a class; the other classes have no place here.
    views = {e["target_id"] for e in handles} - {f["id"] for f in functions}
    classes = [c for c in db.list_nodes(rid, "class") if c["id"] in views] if views else []
    return {"nodes": routes + classes + functions, "edges": handles + db.list_edges(rid, "calls")}


def _node_or_404(repo_id: UUID, node_id: UUID) -> dict:
    node = db.get_node(str(node_id))
    if not node or node["repo_id"] != str(repo_id):
        raise HTTPException(404, "This file or function isn't in the city any more. Open the repo again to refresh it.")
    return node


@app.get("/repos/{repo_id}/nodes/{node_id}/summary")
def node_summary(repo_id: UUID, node_id: UUID, request: Request):
    """LLM summary of one node: made the first time it's asked for, then served from the DB."""
    node = _node_or_404(repo_id, node_id)
    with _ai_errors("Summary"):
        return {"summary": summaries.summarize(node, lambda: _allow_ai(request, _repo_or_404(repo_id), "summary"))}


@app.get("/repos/{repo_id}/nodes/{node_id}/impact")
def node_impact(
    repo_id: UUID, node_id: UUID, request: Request,
    hops: int = Query(impact.MAX_HOPS, ge=1, le=5), explain: bool = False,
):
    """Blast radius: nodes that may be affected if this one changes, from parsed edges only.

    With `explain=true`, one LLM call adds a one-line `reason` to the nearest ones (rate-limited like /ask).
    """
    node = _node_or_404(repo_id, node_id)
    result = impact.for_node(node["repo_id"], node["id"], hops)
    if explain and result["affected"]:
        _allow_ai(request, _repo_or_404(repo_id), "extra")
        with _ai_errors("Impact"):
            reasons = impact.explain(node, result["affected"])
        for a in result["affected"]:
            a["reason"] = reasons.get(a["id"])
    return result


@app.get("/repos/{repo_id}/nodes/{node_id}")
def read_node(repo_id: UUID, node_id: UUID):
    """One node for the side panel: its code, plus what it links to (`out`) and what links to it (`in`)."""
    node = _node_or_404(repo_id, node_id)
    links = db.node_links(node["id"])
    node["out"] = [link["target"] | {"edge": link["kind"]} for link in links if link["source"]["id"] == node["id"]]
    node["in"] = [link["source"] | {"edge": link["kind"]} for link in links if link["target"]["id"] == node["id"]]
    return node
