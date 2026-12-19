"""Jupyter notebooks: each cell becomes a `section` (a floor), named by its heading or its number.

The file reads as a script in the percent format (`# %% [markdown] Title`, then the cell's source), so line numbers
in the code panel and in answers point at cells; outputs are left out.
"""

import json
import re

from app.lang.base import LanguageSpec, Node, resolve_nothing

HEADING = re.compile(r"^\s*#{1,6}\s+(.+?)\s*#*\s*$", re.MULTILINE)


def parse(path: str, source: str) -> list[Node]:
    try:
        cells = json.loads(source).get("cells", [])
    except (ValueError, AttributeError):  # not a notebook after all: keep the file, no floors
        return [Node("file", path, path, 1, max(1, len(source.splitlines())), source)]
    text, sections, line = [], [], 1
    for n, cell in enumerate(cells, 1):
        kind = cell.get("cell_type", "code")
        body = "".join(cell.get("source", [])) if isinstance(cell.get("source"), list) else cell.get("source", "")
        heading = HEADING.search(body) if kind == "markdown" else None
        name = heading.group(1) if heading else f"Cell {n} · {kind}"
        block = [f"# %% [{kind}] {name}" if kind != "code" else f"# %% {name}", *body.splitlines()]
        sections.append(Node("section", name, path, line, line + len(block) - 1, "\n".join(block)))
        text += [*block, ""]
        line += len(block) + 1
    script = "\n".join(text)
    return [Node("file", path, path, 1, max(1, len(text)), script), *sections]


SPEC = LanguageSpec("notebook", parse, lambda path: path, resolve_nothing, resolve_nothing)
