from dataclasses import asdict
from datetime import UTC, datetime
from uuid import uuid4

import httpx

from app.config import settings
from app.parser import Node

_key = settings.supabase_key
# New sb_secret_ keys go in `apikey` only; legacy service_role JWTs also need the Bearer header.
_headers = {"apikey": _key} | ({"Authorization": f"Bearer {_key}"} if _key.startswith("eyJ") else {})
_client = httpx.Client(base_url=f"{settings.supabase_url.rstrip('/')}/rest/v1", headers=_headers, timeout=30)

_RETURN = {"Prefer": "return=representation"}
# Node fields the parser fills that only become edges, never columns.
NOT_STORED = {"calls", "routes", "handler", "registers", "targets", "refs"}


def _send(method: str, path: str, **kwargs):
    r = _client.request(method, path, **kwargs)
    r.raise_for_status()
    return r.json()


def _first(path: str, params: dict) -> dict | None:
    rows = _send("GET", path, params=params)
    return rows[0] if rows else None


def _update_repo(repo_id: str, fields: dict) -> None:
    _client.patch("/repos", params={"id": f"eq.{repo_id}"}, json=fields).raise_for_status()


def create_repo(url: str, owner: str, name: str) -> dict:
    return _send("POST", "/repos", json={"url": url, "owner": owner, "name": name}, headers=_RETURN)[0]


def get_repo(repo_id: str) -> dict | None:
    return _first("/repos", {"id": f"eq.{repo_id}"})


def find_repo(url: str) -> dict | None:
    return _first("/repos", {"url": f"eq.{url}"})


def set_status(repo_id: str, status: str, error: str | None = None) -> None:
    _update_repo(repo_id, {"status": status, "error": error})


def set_progress(repo_id: str, progress: dict) -> None:
    _update_repo(repo_id, {"progress": progress})


def fail_unfinished(error: str) -> None:
    """Every repo still waiting or indexing -> failed."""
    _client.patch(
        "/repos", params={"status": "in.(pending,indexing)"}, json={"status": "failed", "error": error},
    ).raise_for_status()


def delete_repo(repo_id: str) -> None:
    """Nodes and edges go with it (on delete cascade)."""
    _client.delete("/repos", params={"id": f"eq.{repo_id}"}).raise_for_status()


def set_commit(repo_id: str, commit: str) -> None:
    _update_repo(repo_id, {"commit_sha": commit})


# A refresh keeps its new nodes under a repo row with this in place of a URL, until finish_refresh moves them over.
STAGING = "refresh:"


def create_staging(repo: dict) -> str:
    """A hidden repo row to collect a refresh's new nodes in; returns its id."""
    return create_repo(STAGING + repo["id"], repo["owner"], repo["name"])["id"]


def drop_staging() -> None:
    """Delete every staging row, with the nodes still under it. Only one refresh runs at a time."""
    _client.delete("/repos", params={"url": f"like.{STAGING}*"}).raise_for_status()


def finish_refresh(repo_id: str, staging_id: str | None, commit: str, drop: list[str], edges: list[tuple[str, str, str]]) -> None:
    """Swap a refresh into the city, all or nothing (migrations/012_refresh.sql): staged nodes in, `drop` out, new edges."""
    _client.post("/rpc/finish_refresh", json={
        "p_repo_id": repo_id, "p_staging_id": staging_id, "p_commit": commit, "p_drop": drop,
        "p_edges": [{"source_id": s, "target_id": t, "kind": k} for s, t, k in edges],
    }).raise_for_status()


def mark_example(repo_id: str) -> None:
    _update_repo(repo_id, {"is_example": True})


def touch_repo(repo_id: str) -> None:
    """Opened just now, so the clean-up keeps it."""
    _update_repo(repo_id, {"opened_at": _iso(datetime.now(UTC))})


def delete_unopened(before: datetime) -> int:
    """Delete repos last opened before then, except the examples. Returns how many."""
    stale = {"is_example": "is.false", "opened_at": f"lt.{_iso(before)}"}
    repos = _send("GET", "/repos", params=stale | {"select": "id"})
    for repo in repos:  # one at a time, each a short statement; the filters again, in case it was opened meanwhile
        _client.delete("/repos", params=stale | {"id": f"eq.{repo['id']}"}).raise_for_status()
    return len(repos)


def delete_usage(before: datetime) -> None:
    _client.delete("/daily_usage", params={"day": f"lt.{before.date()}"}).raise_for_status()


def _iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def get_cached(repo_id: str, key: str) -> dict | None:
    row = _first("/repo_cache", {"repo_id": f"eq.{repo_id}", "key": f"eq.{key}", "select": "value"})
    return row["value"] if row else None


def set_cached(repo_id: str, key: str, value: dict) -> None:
    _client.post(
        "/repo_cache", json={"repo_id": repo_id, "key": key, "value": value}, headers={"Prefer": "resolution=merge-duplicates"},
    ).raise_for_status()


def take_quota(bucket: str, visitor: str, limit: int) -> bool:
    """Take one from today's allowance (UTC); False when it's used up."""
    return _send("POST", "/rpc/take_quota", json={"p_bucket": bucket, "p_visitor": visitor, "p_limit": limit})


def insert_nodes(repo_id: str, nodes: list[Node], embeddings: list[list[float]]) -> list[str]:
    """Bulk insert; returns the new node ids in input order."""
    if len(nodes) != len(embeddings):
        raise ValueError(f"{len(nodes)} nodes but {len(embeddings)} embeddings")
    if not nodes:
        return []
    # Ids made here, so we never rely on the order Supabase returns rows in.
    ids = [str(uuid4()) for _ in nodes]
    rows = [
        {k: v for k, v in asdict(n).items() if k not in NOT_STORED} | {"id": i, "repo_id": repo_id, "embedding": e}
        for i, n, e in zip(ids, nodes, embeddings)
    ]
    _client.post("/nodes", json=rows).raise_for_status()
    return ids


def insert_edges(repo_id: str, edges: list[tuple[str, str, str]]) -> None:
    """Bulk insert (source_id, target_id, kind) rows."""
    if edges:
        rows = [{"repo_id": repo_id, "source_id": s, "target_id": t, "kind": k} for s, t, k in edges]
        _client.post("/edges", json=rows).raise_for_status()


def get_node(node_id: str) -> dict | None:
    """One node with its code, without the embedding."""
    return _first("/nodes", {"id": f"eq.{node_id}", "select": "id,repo_id,kind,name,path,start_line,end_line,code"})


def get_summary(node_id: str) -> str | None:
    row = _first("/nodes", {"id": f"eq.{node_id}", "select": "summary"})
    return row["summary"] if row else None


def set_summary(node_id: str, summary: str) -> None:
    _client.patch("/nodes", params={"id": f"eq.{node_id}"}, json={"summary": summary}).raise_for_status()


def node_links(node_id: str) -> list[dict]:
    """Edges touching a node (contains too: a doc's panel lists its sections), with both ends' id/kind/name/path
    embedded (PostgREST FK join)."""
    end = "(id,kind,name,path)"
    return _send(
        "GET", "/edges",
        params={
            "or": f"(source_id.eq.{node_id},target_id.eq.{node_id})",
            "select": f"kind,source:nodes!source_id{end},target:nodes!target_id{end}",
        },
    )


def _nodes(node_ids: list[str], select: str) -> list[dict]:
    if not node_ids:
        return []
    return _send("GET", "/nodes", params={"id": f"in.({','.join(node_ids)})", "select": select})


def get_nodes(node_ids: list[str]) -> list[dict]:
    """Several nodes with code (no embedding), in no particular order."""
    return _nodes(node_ids, "id,kind,name,path,start_line,end_line,code")


def get_nodes_brief(node_ids: list[str]) -> list[dict]:
    """Several nodes without code or embedding, in no particular order."""
    return _nodes(node_ids, "id,kind,name,path,start_line,end_line")


def edges_touching(node_ids: list[str]) -> list[dict]:
    """All edges (any kind) with either end in node_ids, each with its source's kind (PostgREST FK join)."""
    if not node_ids:
        return []
    ids = ",".join(node_ids)
    return _send(
        "GET", "/edges",
        params={
            "or": f"(source_id.in.({ids}),target_id.in.({ids}))",
            "select": "source_id,target_id,kind,source:nodes!source_id(kind)",
        },
    )


def match_nodes(repo_id: str, embedding: list[float], k: int = 8) -> list[dict]:
    """Top-k nodes of a repo by cosine similarity, most similar first."""
    return _send(
        "POST", "/rpc/match_nodes",
        json={"query_embedding": embedding, "match_repo_id": repo_id, "match_count": k},
    )


def nodes_with_words(repo_id: str, words: list[str]) -> list[dict]:
    """Nodes with one of these names in their code or as (the end of) their own name, without code, in no particular
    order. Words are letters, digits, `_` and dots, whole and case-sensitive: `sign` finds neither `signer` nor `Sign`."""
    any_word = "|".join(words).replace(".", "[.]")
    return _send(
        "GET", "/nodes",
        params={
            "repo_id": f"eq.{repo_id}",
            # Quoted, as brackets mean something to PostgREST here; inside quotes it reads \\ as one backslash.
            "or": rf'(name.match."(^|[./])({any_word})$",code.match."\\y({any_word})\\y")',
            "select": "id,kind,name,path,start_line,end_line",
        },
    )


PAGE = 1000  # Supabase returns at most this many rows per request by default


def _all_rows(path: str, params: dict) -> list[dict]:
    """Every row of a query, a page at a time (params must include a stable `order` for paging)."""
    rows, offset = [], 0
    while True:
        page = _send("GET", path, params=params | {"limit": PAGE, "offset": offset})
        rows += page
        if len(page) < PAGE:
            return rows
        offset += PAGE


def list_ready_repos() -> list[dict]:
    """Every city that is built: its id and GitHub address."""
    return _all_rows("/repos", {"status": "eq.ready", "select": "id,url", "order": "url"})


def list_nodes(repo_id: str, kind: str) -> list[dict]:
    """Nodes of one kind, without code or embedding (graph-sized); with the cached summary, for hover cards."""
    return _all_rows(
        "/nodes",
        {"repo_id": f"eq.{repo_id}", "kind": f"eq.{kind}", "select": "id,kind,name,path,start_line,end_line,summary", "order": "path,id"},
    )


def node_places(repo_id: str) -> list[dict]:
    """Every node of a repo: what it is and where, without its code."""
    return _all_rows("/nodes", {"repo_id": f"eq.{repo_id}", "select": "id,kind,name,path,start_line,end_line", "order": "id"})


def file_sources(repo_id: str) -> dict[str, str]:
    """{path: source} of a repo's files, as they were indexed."""
    rows = _all_rows("/nodes", {"repo_id": f"eq.{repo_id}", "kind": "eq.file", "select": "path,code", "order": "id"})
    return {r["path"]: r["code"] for r in rows}


# A Python def or class whose first line is a string. shortcut: a signature with a quote in it ("x: str = 'a'") is
# missed; store a flag at parse time if that matters.
DOCSTRING = r"""^(\s*@[^\n]*\n)*\s*(async\s+)?(def|class)\s[^"']*?:\s*(#[^\n]*)?\n\s*[rRuU]?["']"""
# A Python def whose decorators include typing's `@overload` (or `@t.overload`): a signature, not the function that runs.
OVERLOAD = r"""^(\s*@[^\n]*\n)*\s*@([a-zA-Z_.]+\.)?overload\s*\n"""
# A declaration with no behaviour: an interface, type, enum, protocol or trait (TS, Java, C#, Swift, Rust, Go), or a
# Python class built on Enum, Protocol or TypedDict.
DECLARATION = (
    r"""^\s*((export|declare|default|public|private|protected|internal|abstract|sealed|static|pub)\s+)*"""
    r"""(interface|type|enum|protocol|trait)\s|^\s*class\s+\w+\(([\w.]+\s*,\s*)*[\w.]*(Enum|Protocol|TypedDict)\)"""
)


def details(repo_id: str) -> dict[str, list[str]]:
    """Node ids per small detail inside a building: sections with a fenced code block, functions and classes with a
    docstring, ones with a decorator, and typing overloads. The database looks at the code, so none of it is sent over."""
    filters = {
        "code": {"kind": "eq.section", "or": "(code.like.*```*,code.like.*~~~*)"},
        "documented": {"kind": "in.(function,class)", "code": f"match.{DOCSTRING}"},
        "decorated": {"kind": "in.(function,class)", "code": "like.@*"},
        "overloads": {"kind": "eq.function", "code": f"match.{OVERLOAD}"},
        "declarations": {"kind": "eq.class", "code": f"match.{DECLARATION}"},
    }
    return {
        name: [r["id"] for r in _all_rows("/nodes", {"repo_id": f"eq.{repo_id}", "select": "id", "order": "id"} | f)]
        for name, f in filters.items()
    }


def list_edges(repo_id: str, kind: str) -> list[dict]:
    return _all_rows(
        "/edges",
        {"repo_id": f"eq.{repo_id}", "kind": f"eq.{kind}", "select": "source_id,target_id,kind", "order": "source_id,target_id"},
    )
