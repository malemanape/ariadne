import asyncio
import hashlib
import json
import logging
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
NEEDS_KEY_TO_BUILD = "Building a new city needs your own free Gemini key. The example repos are ready to explore without one."
NEEDS_KEY_TO_ASK = "This city runs on your own free Gemini key. Add one to ask questions, or try an example repo without one."
FREE_QUESTIONS_USED = "You've used today's free questions. Add your own free Gemini key to keep asking, or come back tomorrow."
MAX_QUESTION = 500  # characters


class RepoIn(BaseModel):
    url: str = Field(max_length=300)


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=MAX_QUESTION)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, e: RequestValidationError):
    """Plain words instead of pydantic's list, which would also repeat what was sent."""
    fields = {err["loc"][-1] for err in e.errors()}
    if "question" in fields:
        message = f"Ask a question of up to {MAX_QUESTION} characters."
    elif "url" in fields:
        message = "Paste a GitHub repo link, like https://github.com/owner/repo."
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
        return existing
    if settings.public_site and not visitor.has_key():
        raise HTTPException(403, NEEDS_KEY_TO_BUILD)
    ratelimit.check(request, "index", *INDEX_LIMIT)  # only new indexing costs quota; known repos above are free
    if existing:
        db.delete_repo(existing["id"])  # retry a failed index from scratch
    repo = db.create_repo(url, owner, name)
    indexer.enqueue(repo["id"], url)
    return repo


def _repo_or_404(repo_id: UUID) -> dict:
    repo = db.get_repo(str(repo_id))
    if not repo:
        raise HTTPException(404, "Repo not found")
    return repo


@app.get("/repos/{repo_id}")
def read_repo(repo_id: UUID):
    return _repo_or_404(repo_id)


@app.get("/repos/{repo_id}/events")
async def repo_events(repo_id: UUID):
    """Server-Sent Events: one `data: {"stage": ...}` per change until `ready` or `failed`, then the stream ends."""
    repo = await run_in_threadpool(_repo_or_404, repo_id)

    async def stream():
        last = None
        while True:
            if (p := indexer.PROGRESS.get(repo["id"])) is None:  # not indexed by this process: use what the DB has
                r = await run_in_threadpool(db.get_repo, repo["id"]) or {"status": "failed", "error": "Repo was deleted"}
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


@app.post("/repos/{repo_id}/ask")
def ask(repo_id: UUID, body: AskIn, request: Request):
    repo = _repo_or_404(repo_id)
    if repo["status"] != "ready":
        raise HTTPException(409, f"Repo is {repo['status']}, not ready")
    # Same repo + same question (case and spacing ignored) -> the same answer, free and not rate-limited.
    key = "ask:" + hashlib.sha256(" ".join(body.question.lower().split()).encode()).hexdigest()
    if (cached := _cached(repo["id"], key)) is not None:
        return cached
    _allow_ai(request, repo, "question")
    with _ai_errors("Ask"):
        result = retrieval.answer(repo["id"], body.question)
    _remember(repo["id"], key, result)
    return result


@contextmanager
def _ai_errors(what: str):
    """Provider failures -> a clear message the UI can show."""
    try:
        yield
    except (httpx.HTTPStatusError, httpx.TransportError) as e:
        log.warning("%s failed: %r", what, e)
        raise HTTPException(*ai_problem(e)) from None
    except (KeyError, IndexError) as e:  # a reply without text: Gemini filtered it, say
        log.warning("%s: unexpected reply, %r", what, e)
        raise HTTPException(503, "The AI gave no answer this time. Try again, or word it differently.") from None


@app.get("/repos/{repo_id}/tour")
def repo_tour(repo_id: UUID, request: Request):
    """A guided tour: key files in reading order (from the import graph), each with an LLM blurb. Cached per repo."""
    repo = _repo_or_404(repo_id)
    if repo["status"] != "ready":
        raise HTTPException(409, f"Repo is {repo['status']}, not ready")
    if (cached := _cached(repo["id"], "tour")) is not None:
        return cached
    stops = tour.pick_stops(db.list_nodes(repo["id"], "file"), db.list_edges(repo["id"], "imports"))
    code = {n["id"]: n for n in db.get_nodes([s["id"] for s in stops])}
    stops = [s | {"code": code[s["id"]]["code"]} for s in stops if s["id"] in code]
    _allow_ai(request, repo, "extra")
    with _ai_errors("Tour"):
        text = tour.blurbs(stops)
    result = {"stops": [
        {"node_id": s["id"], "file_path": s["path"], "start_line": s["start_line"], "blurb": text.get(s["id"])}
        for s in stops
    ]}
    _remember(repo["id"], "tour", result)
    return result


@app.get("/repos/{repo_id}/hotspots")
def repo_hotspots(repo_id: UUID):
    """How many of the latest commits touched each file (from the GitHub API). Cached per repo."""
    repo = _repo_or_404(repo_id)
    if (cached := _cached(repo["id"], "hotspots")) is not None:
        return cached
    try:
        result = github.recent_changes(repo["owner"], repo["name"])
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Hotspots for %s failed: %s", repo["url"], e)
        raise HTTPException(503, "Couldn't read commit history from GitHub; it may be rate-limiting. Try again later.") from None
    _remember(repo["id"], "hotspots", result)
    return result


@app.get("/repos/{repo_id}/map")
def repo_map_view(repo_id: UUID):
    """Files with their classes and functions, and the edges between them: what the 3D view builds its city and rooms from."""
    repo = _repo_or_404(repo_id)
    if repo["status"] != "ready":
        raise HTTPException(409, f"Repo is {repo['status']}, not ready")
    rid = repo["id"]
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
    and the calls between them.
    Plain JSON for React Flow."""
    repo = _repo_or_404(repo_id)
    if repo["status"] != "ready":
        raise HTTPException(409, f"Repo is {repo['status']}, not ready")
    if level == "file":
        rid = repo["id"]
        # Code imports, doc links, and each skill with the files it uses (skills first, so they lead their cluster).
        edges = db.list_edges(rid, "imports") + db.list_edges(rid, "links") + db.list_edges(rid, "uses")
        return {"nodes": db.list_nodes(rid, "skill") + db.list_nodes(rid, "file"), "edges": edges}
    return {
        "nodes": db.list_nodes(repo["id"], "route") + db.list_nodes(repo["id"], "function"),
        "edges": db.list_edges(repo["id"], "handles") + db.list_edges(repo["id"], "calls"),
    }


def _node_or_404(repo_id: UUID, node_id: UUID) -> dict:
    node = db.get_node(str(node_id))
    if not node or node["repo_id"] != str(repo_id):
        raise HTTPException(404, "Node not found")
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
