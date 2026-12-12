"""Source file -> nodes. Each language with a spec (app/lang) is parsed by it; any other text file is plain."""

from app.lang import spec_for
from app.lang.base import Node


def parse_file(path: str, source: str) -> list[Node]:
    """A file its language spec parses -> [file node, then definitions in source order]. Any other text file ->
    [file node, then its chunks if it is long]."""
    spec = spec_for(path)
    return spec.parse(path, source) if spec else _plain(path, source)


CHUNK_CHARS = 4000  # about a screen of prose: small enough that one chunk is about one thing


def _plain(path: str, source: str) -> list[Node]:
    """A file with no parsed structure: one node, plus line-aligned chunks of ~CHUNK_CHARS when it is longer."""
    lines = source.splitlines()
    file_node = Node("file", path, path, 1, max(1, len(lines)), source)
    if len(source) <= CHUNK_CHARS:
        return [file_node]
    chunks, start, size = [], 0, 0
    for i, line in enumerate(lines):
        size += len(line) + 1
        if size >= CHUNK_CHARS or i == len(lines) - 1:
            chunks.append(Node("chunk", f"{path}:{start + 1}-{i + 1}", path, start + 1, i + 1, "\n".join(lines[start : i + 1])))
            start, size = i + 1, 0
    return [file_node, *chunks]
