"""What every language spec produces and provides. Structure comes from parsing, never the LLM."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal


@dataclass
class Node:
    kind: Literal["file", "class", "function", "route", "chunk"]
    name: str  # file: its path; class/function: qualified, e.g. "Greeter.greet"; route: "GET /users"; chunk: "a.md:1-80"
    path: str
    start_line: int  # 1-based, inclusive; decorators included
    end_line: int
    code: str
    imports: list[str] = field(default_factory=list)  # file nodes only, modules as written (".utils", "os.path")
    # Function nodes only: callees as written, reduced to "f", "self.f" / "cls.f", or "x.f" for any other x.f(...).
    # Not stored on the node row; only turned into `calls` edges.
    calls: list[str] = field(default_factory=list)
    # Function nodes only: web routes its decorators register, as (method, path). Also not stored on the row.
    routes: list[tuple[str, str]] = field(default_factory=list)
    handler: str = ""  # route nodes only: the qualified name of the function that serves it


@dataclass(frozen=True)
class LanguageSpec:
    """One language: how to parse a file into nodes, and how to resolve its imports and calls to repo nodes."""

    name: str
    parse: Callable[[str, str], list[Node]]  # (path, source) -> [file node, then definitions in source order]
    module_path: Callable[[str], str]  # file path -> the key its imports are matched on ("pkg/mod")
    # (import as written, importer's path, {module key: path} of the same language) -> repo file path, or None
    resolve_import: Callable[[str, str, dict[str, str]], str | None]
    # (callee as written, calling node, {(path, name): function id}, files the caller imports) -> function id, or None
    resolve_call: Callable[[str, Node, dict[tuple[str, str], str], list[str]], str | None]
