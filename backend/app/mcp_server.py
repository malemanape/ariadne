"""Ariadne's graph as MCP tools, so a coding agent (Claude Code, say) can look things up in it.

    cd backend; uv run python -m app.mcp_server        # stdio: the agent starts it, see the README

It runs on your own computer with your .env. It only reads the database and never calls the LLM: the agent does the
thinking. A search does embed its query, like a question in the app.
"""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Any
from uuid import UUID

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp_types import ToolAnnotations
from pydantic import Field

from app import db, impact, retrieval
from app.embeddings import embed
from app.errors import ai_problem

log = logging.getLogger(__name__)

MAX_QUERY = 500  # characters, like a question in the app
# shortcut: longer code is cut, as agents refuse very long results; its functions, sections or chunks can be read one by
# one. Add a line range to read_node if that isn't enough.
MAX_CODE_CHARS = 30_000
READ_ONLY = ToolAnnotations(read_only_hint=True)

mcp = MCPServer(
    "ariadne",
    instructions=(
        "Ariadne's map of code repositories: files, classes, functions, docs sections and web routes (nodes), and the "
        "links between them, parsed from the source. Start with list_repos, then search a repo, then use a node's id "
        "with the other tools. Lines and code are from when the repo was indexed. Calls are traced for Python only."
    ),
    log_level=None,  # Python's default: warnings and errors, on stderr
)


@contextmanager
def _plain_errors() -> Iterator[None]:
    """A database or embedding failure, in the words the app uses."""
    try:
        yield
    except httpx.HTTPError as e:
        log.warning("MCP tool failed: %r", e)
        raise ToolError(ai_problem(e)[1]) from None


def _node(node_id: UUID) -> dict:
    if not (node := db.get_node(str(node_id))):
        raise ToolError("There is no node with this id. Ids change when a repo is indexed again: search for it.")
    return node


@mcp.tool(annotations=READ_ONLY)
@_plain_errors()
def list_repos() -> dict[str, Any]:
    """The repos that are indexed: the id the search tool needs, and the GitHub address."""
    return {"repos": db.list_ready_repos()}


@mcp.tool(annotations=READ_ONLY)
@_plain_errors()
def search(repo_id: UUID, query: Annotated[str, Field(min_length=1, max_length=MAX_QUERY)]) -> dict[str, Any]:
    """The nodes of a repo that fit a question or a name best, best first, without their code. Searches by meaning, and
    by exact name for words that look like code (`want_bytes`, Signer.sign, load())."""
    repo = db.get_repo(str(repo_id))
    if not repo or repo["status"] != "ready":
        raise ToolError("There is no indexed repo with this id. list_repos has the ids.")
    try:
        vector = embed([query], timeout=retrieval.EMBED_TIMEOUT)[0]
    except RuntimeError as e:  # no key in .env, or a model with other dimensions: the message says which
        raise ToolError(str(e)) from None
    fields = ("id", "kind", "name", "path", "start_line", "end_line")
    return {"nodes": [{f: n[f] for f in fields} for n in retrieval.search(repo["id"], query, vector)]}


@mcp.tool(annotations=READ_ONLY)
@_plain_errors()
def read_node(node_id: UUID) -> dict[str, Any]:
    """One node with its code. `truncated` is true if the code was too long to give whole: then read the functions,
    sections or chunks inside it, which callers_and_callees lists under links_to."""
    node = _node(node_id)
    return node | {"code": node["code"][:MAX_CODE_CHARS], "truncated": len(node["code"]) > MAX_CODE_CHARS}


@mcp.tool(annotations=READ_ONLY)
@_plain_errors()
def callers_and_callees(node_id: UUID) -> dict[str, Any]:
    """What calls a node and what it calls, one step away. Every other link is in linked_from and links_to, with its
    kind as `edge`: contains, imports, inherits, handles (a web route and its handler), links and so on."""
    node = _node(node_id)
    links = db.node_links(node["id"])
    into = [link["source"] | {"edge": link["kind"]} for link in links if link["target"]["id"] == node["id"]]
    out = [link["target"] | {"edge": link["kind"]} for link in links if link["source"]["id"] == node["id"]]
    return {
        "callers": [n for n in into if n["edge"] == "calls"],
        "callees": [n for n in out if n["edge"] == "calls"],
        "linked_from": [n for n in into if n["edge"] != "calls"],
        "links_to": [n for n in out if n["edge"] != "calls"],
    }


@mcp.tool(annotations=READ_ONLY)
@_plain_errors()
def blast_radius(node_id: UUID, hops: Annotated[int, Field(ge=1, le=5)] = impact.MAX_HOPS) -> dict[str, Any]:
    """What may be affected if a node changes, nearest first: imports, calls, containment and routes walked backwards.
    `via` is the kind of link and `from` the id of the node it was reached from. It says "may": dynamic calls are missed.
    `truncated` is true if there was more than fits."""
    node = _node(node_id)
    return impact.for_node(node["repo_id"], node["id"], hops)


if __name__ == "__main__":
    mcp.run()
