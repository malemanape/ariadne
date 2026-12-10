"""The repo as a map for the 3D view: files, each with its classes (floors) and their functions (rooms).

Everything comes from parsed nodes and `contains` edges: no LLM, nothing new to index.
"""


def build(files: list[dict], classes: list[dict], functions: list[dict], contains: list[dict], imports: list[dict]) -> dict:
    """{files: [{id, path, lines, sections: [{class: {id, name} | None, functions: [{id, name}]}]}], imports: [{source_id, target_id}]}

    A file's first section holds its top-level functions (class None); then one per class, in source order.
    Nested classes get their own section too, so every method has a floor.
    """
    children: dict[str, list[str]] = {}
    for e in contains:
        children.setdefault(e["source_id"], []).append(e["target_id"])
    fn_by_id = {f["id"]: f for f in functions}

    def fns(owner_id: str) -> list[dict]:
        kids = sorted((fn_by_id[c] for c in children.get(owner_id, ()) if c in fn_by_id), key=lambda f: f["start_line"])
        return [{"id": f["id"], "name": f["name"].rpartition(".")[2]} for f in kids]

    classes_by_path: dict[str, list[dict]] = {}
    for c in sorted(classes, key=lambda c: c["start_line"]):
        classes_by_path.setdefault(c["path"], []).append(c)
    out = []
    for f in files:
        sections = [{"class": None, "functions": fns(f["id"])}]
        sections += [{"class": {"id": c["id"], "name": c["name"]}, "functions": fns(c["id"])} for c in classes_by_path.get(f["path"], [])]
        if len(sections) > 1 and not sections[0]["functions"]:
            sections = sections[1:]  # no top-level functions: no empty ground floor
        out.append({"id": f["id"], "path": f["path"], "lines": f["end_line"], "sections": sections})
    return {"files": out, "imports": [{"source_id": e["source_id"], "target_id": e["target_id"]} for e in imports]}
