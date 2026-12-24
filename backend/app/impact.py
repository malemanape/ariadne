"""Blast radius: what *may* be affected if a node changes or breaks.

Built only from parsed edges, never by the LLM: walk them backwards from the node.
If A imports or calls B, a change to B may reach A. If a file or class contains B,
the container is reached too, so on the next hop so are the files that import it.
Static analysis misses dynamic calls, so this is "may be affected", not "will break".
"""

from collections import deque

from app import db
from app.languages import language_of
from app.llm import ask_llm, numbered_lines

MAX_HOPS = 3
MAX_AFFECTED = 50  # keeps the graph highlight and any LLM prompt small
EDGE_KINDS = ("imports", "calls", "contains", "handles")  # handles: a route reaches its handler
EXPLAIN_MAX = 15  # only the nearest nodes get an LLM reason: one call, small prompt
EXPLAIN_CODE_CHARS = 3000
EXPLAIN_SYSTEM = (
    "You explain change impact in a codebase. You get a target's code and a numbered list of places that "
    "depend on it. For each number, write one short line on why that place may be affected if the target "
    "changes or breaks. Hedge: it *may* be affected. Reply only with lines like `3: reason`."
)


def blast_radius(start: str | list[str], edges: list[dict], max_hops: int = MAX_HOPS, limit: int = MAX_AFFECTED) -> list[dict]:
    """Nodes reached from `start` (one node or several) against edge direction, closest first: [{id, hops, via, from}]."""
    starts = [start] if isinstance(start, str) else start
    reached_from: dict[str, list[tuple[str, str]]] = {}
    for e in edges:  # every kind points from the dependent (or container) to what it depends on
        reached_from.setdefault(e["target_id"], []).append((e["source_id"], e["kind"]))

    seen = set(starts)
    found: list[dict] = []
    queue = deque((s, 0) for s in starts)
    while queue and len(found) < limit:
        node, hops = queue.popleft()
        if hops == max_hops:
            continue
        for other, kind in sorted(reached_from.get(node, [])):  # stable order whatever order the DB returns edges in
            if other in seen:
                continue
            seen.add(other)
            found.append({"id": other, "hops": hops + 1, "via": kind, "from": node})
            if len(found) == limit:
                break
            queue.append((other, hops + 1))
    return found


def for_node(repo_id: str, node_id: str, max_hops: int = MAX_HOPS) -> dict:
    """Blast radius of one node, each affected node with its kind, name and location."""
    return {"node_id": node_id, "max_hops": max_hops} | for_nodes(repo_id, [node_id], max_hops)


def for_nodes(repo_id: str, node_ids: list[str], max_hops: int = MAX_HOPS) -> dict:
    """What several nodes that change together may affect: {affected, truncated}."""
    edges = [e for kind in EDGE_KINDS for e in db.list_edges(repo_id, kind)]
    found = blast_radius(node_ids, edges, max_hops)
    info = {n["id"]: n for n in db.get_nodes_brief([f["id"] for f in found])}
    affected = [info[f["id"]] | f for f in found if f["id"] in info]
    return {"affected": affected, "truncated": len(found) == MAX_AFFECTED}


def explain(target: dict, affected: list[dict]) -> dict[str, str]:
    """One LLM call -> {node id: one-line reason} for the nearest EXPLAIN_MAX affected nodes."""
    items = affected[:EXPLAIN_MAX]
    if not items:
        return {}
    names = {target["id"]: target["name"]} | {a["id"]: a["name"] for a in affected}
    listing = "\n".join(
        f"{i}. {a['kind']} {a['name']} ({a['path']}): {a['via']} {names.get(a['from'], 'it')}"
        for i, a in enumerate(items, 1)
    )
    prompt = (
        f"Target: {target['kind']} {target['name']} ({target['path']})\n"
        f"```{language_of(target['path']) or ''}\n{target['code'][:EXPLAIN_CODE_CHARS]}\n```\n\n"
        f"Places that depend on it (how they are linked):\n{listing}"
    )
    return numbered_lines(ask_llm(prompt, EXPLAIN_SYSTEM), [a["id"] for a in items])
