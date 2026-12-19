"""Markdown: headings become `section` nodes (nested by level); links, images and backtick mentions become refs.

# shortcut: a line scanner, not a full CommonMark parser. ATX (`## x`) and setext (`x` over `===`/`---`) headings,
# fenced code skipped; reference-style links ([x][1]) and HTML <a>/<img> are missed. Swap in tree-sitter-markdown if
# docs repos show gaps.
"""

import re

from app.lang.base import SECTION_SEP, LanguageSpec, Node, resolve_nothing

ATX = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$")
SETEXT = re.compile(r"^ {0,3}(=+|-+)[ \t]*$")
FENCE = re.compile(r"^ {0,3}(```|~~~)")
LINK = re.compile(r"(!?)\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\)")
CODE = re.compile(r"`([^`\n]+)`")


def parse(path: str, source: str) -> list[Node]:
    """[file node (refs before the first heading), then one section per heading in source order]."""
    lines = source.splitlines()
    headings = _headings(lines)  # (index of the heading's first line, level, text)
    file_node = Node("file", path, path, 1, max(1, len(lines)), source)
    sections, parents = [], []  # parents: (level, qualified name) of the open headings
    for k, (i, level, text) in enumerate(headings):
        end = headings[k + 1][0] if k + 1 < len(headings) else len(lines)  # own text only, up to the next heading
        while parents and parents[-1][0] >= level:
            parents.pop()
        name = SECTION_SEP.join([p[1] for p in parents][-1:] + [text])  # the parent's qualified name + this heading
        parents.append((level, name))
        body = lines[i:end]
        sections.append(Node("section", name, path, i + 1, max(i + 1, end), "\n".join(body), refs=_refs(body)))
    file_node.refs = _refs(lines[: headings[0][0]] if headings else lines)
    return [file_node, *_skill(path, lines), *sections]


def _skill(path: str, lines: list[str]) -> list[Node]:
    """A SKILL.md with a `name` in its frontmatter -> one `skill` node, its description as the summary."""
    end = frontmatter_end(lines)
    meta = _frontmatter(lines[1 : end - 1]) if end else {}
    if path.rpartition("/")[2] != "SKILL.md" or not meta.get("name"):
        return []
    return [Node("skill", meta["name"], path, 1, end, "\n".join(lines[:end]), summary=meta.get("description"))]


def _frontmatter(lines: list[str]) -> dict[str, str]:
    """Top-level `key: value` pairs of a YAML block; `>` / `|` block values joined into one line."""
    # shortcut: not a YAML parser; nested maps and lists are skipped. Enough for SKILL.md name / description.
    out, key = {}, None
    for line in lines:
        if key and (line.startswith((" ", "\t")) or not line.strip()):
            out[key] = (out[key] + " " + line.strip()).strip()
        elif m := re.match(r"^([\w-]+):\s*(.*)$", line):
            value = m.group(2).strip()
            key = m.group(1) if value in ("", ">", "|", ">-", "|-") else None
            out[m.group(1)] = "" if key else value.strip("\"'")
        else:
            key = None
    return out


def frontmatter_end(lines: list[str]) -> int:
    """Index of the first line after a leading `---` YAML block (0 if there is none)."""
    if lines and lines[0].strip() == "---":
        return next((j + 1 for j in range(1, len(lines)) if lines[j].strip() in ("---", "...")), 0)
    return 0


def _headings(lines: list[str]) -> list[tuple[int, int, str]]:
    out, fenced, skip = [], False, frontmatter_end(lines)
    for i, line in enumerate(lines):
        if i < skip:
            continue
        if FENCE.match(line):
            fenced = not fenced
        elif fenced:
            continue
        elif m := ATX.match(line):
            out.append((i, len(m.group(1)), m.group(2).strip()))
        elif i > skip and SETEXT.match(line) and lines[i - 1].strip() and not ATX.match(lines[i - 1]) and not (out and out[-1][0] == i - 1):
            out.append((i - 1, 1 if line.strip()[0] == "=" else 2, lines[i - 1].strip()))
    return out


def _refs(lines: list[str]) -> list[tuple[str, str]]:
    """Links, images and backtick mentions in these lines, outside fenced code, deduped in order."""
    out, fenced = [], False
    for line in lines:
        if FENCE.match(line):
            fenced = not fenced
            continue
        if fenced:
            continue
        out += [("embeds" if bang else "links", target) for bang, target in LINK.findall(line)]
        out += [("mentions", m.strip()) for m in CODE.findall(LINK.sub("", line))]
    return list(dict.fromkeys(out))


# Links resolve as paths (indexer), not as imports; markdown has no calls.
SPEC = LanguageSpec("markdown", parse, lambda path: path, resolve_nothing, resolve_nothing)
