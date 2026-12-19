"""Config files (JSON, YAML, TOML): each top-level key becomes a `section` (a workshop's floor), holding its lines.

# shortcut: line scanners, not full parsers; enough to find where each top-level key starts. A key's section runs
# to the line before the next one. Nested keys aren't nodes.
"""

import re

from app.lang.base import LanguageSpec, Node, resolve_nothing

YAML_KEY = re.compile(r"""^(?!-|#|---|\.\.\.)("[^"]+"|'[^']+'|[^\s:][^:]*?)\s*:(?:\s|$)""")
TOML_TABLE = re.compile(r"^\s*\[\[?\s*([^\]]+?)\s*\]\]?")
TOML_KEY = re.compile(r"""^("[^"]+"|[\w.-]+)\s*=""")


def parse(language: str, path: str, source: str) -> list[Node]:
    lines = source.splitlines()
    starts = {"json": _json_keys, "yaml": _yaml_keys, "toml": _toml_keys}[language](source, lines)
    file_node = Node("file", path, path, 1, max(1, len(lines)), source)
    sections = []
    for k, (i, key) in enumerate(starts):
        end = starts[k + 1][0] if k + 1 < len(starts) else len(lines)
        sections.append(Node("section", key, path, i + 1, max(i + 1, end), "\n".join(lines[i:end])))
    return [file_node, *sections]


def _yaml_keys(_source: str, lines: list[str]) -> list[tuple[int, str]]:
    return [(i, m.group(1).strip("\"'")) for i, line in enumerate(lines) if (m := YAML_KEY.match(line))]


def _toml_keys(_source: str, lines: list[str]) -> list[tuple[int, str]]:
    """`[table]` / `[[array]]` headers, and the bare keys before the first table."""
    out, in_table = [], False
    for i, line in enumerate(lines):
        if m := TOML_TABLE.match(line):
            out.append((i, m.group(1)))
            in_table = True
        elif not in_table and (m := TOML_KEY.match(line)):
            out.append((i, m.group(1).strip('"')))
    return list(dict.fromkeys(out))


def _json_keys(source: str, _lines: list[str]) -> list[tuple[int, str]]:
    """Keys of the top-level object, with their line: a character scan that tracks depth and skips string contents."""
    out, depth, line, i = [], 0, 0, 0
    while i < len(source):
        c = source[i]
        if c == "\n":
            line += 1
        elif c in "{[":
            depth += 1
        elif c in "}]":
            depth -= 1
        elif c == '"':
            j = i + 1
            while j < len(source) and source[j] != '"':
                j += 2 if source[j] == "\\" else 1
            rest = source[j + 1 :].lstrip(" \t\r\n")
            if depth == 1 and source.lstrip().startswith("{") and rest.startswith(":"):
                out.append((line, source[i + 1 : j]))
            line += source.count("\n", i, j)
            i = j
        i += 1
    return out


def spec(language: str) -> LanguageSpec:
    return LanguageSpec(language, lambda path, source: parse(language, path, source), lambda path: path, resolve_nothing, resolve_nothing)
