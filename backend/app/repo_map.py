"""The repo as a map for the 3D view: files, each with its classes (floors) and their functions (rooms).

Everything comes from parsed nodes and edges: no LLM, nothing new to index.
"""

import re

from app.lang.base import SECTION_SEP
from app.languages import language_of

CODE = {"python", "javascript", "typescript", "go", "java", "kotlin", "rust", "c", "cpp", "csharp", "ruby", "php", "swift", "scala", "lua"}
TEST = re.compile(
    r"(^|/)(tests?|__tests__)/|(^|/)test_[^/]*\.py$|_test\.(py|go)$|\.(test|spec)\.[jt]sx?$|Tests?\.(java|cs)$|_spec\.rb$"
)
BY_LANGUAGE = {
    "sql": "data", "bash": "scripts", "make": "scripts", "dockerfile": "scripts",
    "html": "pages", "vue": "pages", "svelte": "pages", "css": "styles", "scss": "styles",
    "yaml": "config", "json": "config", "toml": "config", "ini": "config", "xml": "config", "gomod": "config",
    "markdown": "docs", "rst": "docs", "notebook": "docs",
}


def category(path: str, classes: int, functions: int, declarations: int) -> str:
    """What a file does, from its name and what the parser found in it (counts of classes, top-level functions, and
    classes that only declare a shape), checked in the design's order: tests, types, data, scripts, pages, styles,
    config, docs, classes, functions; "other" for the rest (plain text, binaries, submodules)."""
    lang, name = language_of(path), path.rpartition("/")[2]
    if lang in CODE and TEST.search(path):
        return "tests"
    if lang in CODE and (path.endswith((".d.ts", ".h", ".hpp")) or (classes and classes == declarations and not functions)):
        return "types"
    if lang == "sql" or re.search(r"(^|/)migrations/", path):
        return "data"
    if lang in BY_LANGUAGE:
        return BY_LANGUAGE[lang]
    if re.match(r"readme(\.|$)", name, re.IGNORECASE):
        return "docs"
    if lang in CODE:
        return "classes" if classes else "functions"
    return "other"


def build(
    files: list[dict], classes: list[dict], functions: list[dict], contains: list[dict], edges: dict[str, list[dict]], details: dict[str, list[str]],
    routes: list[dict] = (), handles: list[dict] = (),
) -> dict:
    """{files: [{id, path, lines, category, sections: [{class: {id, name} | None, functions: [{id, name}]}]}], routes: [{id, name, path, handler}],
    per detail (code, documented, decorated, overloads, declarations): [node ids], and per kind in `edges` (imports, calls, inherits, links,
    embeds): [{source_id, target_id}]}

    A file's first section holds its top-level functions (class None); then one per class, in source order.
    Nested classes get their own section too, so every method has a floor.
    """
    children: dict[str, list[str]] = {}
    for e in contains:
        children.setdefault(e["source_id"], []).append(e["target_id"])
    fn_by_id = {f["id"]: f for f in functions}

    def under(owner_id: str) -> list[dict]:  # a doc's sections nest deeper than one level; they share their heading's floor
        return [f for c in children.get(owner_id, ()) if c in fn_by_id for f in (fn_by_id[c], *under(c))]

    def fns(owner_id: str) -> list[dict]:
        kids = sorted(under(owner_id), key=lambda f: f["start_line"])
        return [{"id": f["id"], "name": f["name"].rpartition(SECTION_SEP if f["kind"] == "section" else ".")[2]} for f in kids]

    classes_by_path: dict[str, list[dict]] = {}
    for c in sorted(classes, key=lambda c: c["start_line"]):
        classes_by_path.setdefault(c["path"], []).append(c)
    declared = set(details.get("declarations", ()))
    out = []
    for f in files:
        own = classes_by_path.get(f["path"], [])
        sections = [{"class": None, "functions": fns(f["id"])}]
        sections += [{"class": {"id": c["id"], "name": c["name"]}, "functions": fns(c["id"])} for c in own]
        kind = category(f["path"], len(own), len(sections[0]["functions"]), sum(c["id"] in declared for c in own))
        if len(sections) > 1 and not sections[0]["functions"]:
            sections = sections[1:]  # no top-level functions: no empty ground floor
        out.append({"id": f["id"], "path": f["path"], "lines": f["end_line"], "category": kind, "sections": sections})
    pairs = {kind: [{"source_id": e["source_id"], "target_id": e["target_id"]} for e in es] for kind, es in edges.items()}
    handler = {e["source_id"]: e["target_id"] for e in handles}
    # A gate stands by its handler, which Express and Django often keep in another file than the route.
    home = {n["id"]: n["path"] for n in (*functions, *classes)}
    gates = [{"id": r["id"], "name": r["name"], "path": home.get(handler.get(r["id"]), r["path"]), "handler": handler.get(r["id"])} for r in routes]
    return {"files": out, "routes": gates, **details, **pairs}
