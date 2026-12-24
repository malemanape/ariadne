"""What every language spec produces and provides. Structure comes from parsing, never the LLM."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

SECTION_SEP = " › "  # joins a section to its parent headings; rarely in a heading itself


@dataclass(frozen=True)
class Registration:
    """A route written apart from its handler: Express's `app.get("/x", show)`, Django's `path("x/", views.show)`. Or a
    mount, which serves another router's routes under a path: `app.use("/x", router)`, `path("x/", include("shop.urls"))`."""

    method: str  # "GET", ...; "ANY"; "" for a mount
    path: str  # joined to its mounts' paths as is
    on: str  # the router or URL list it is added to, as written
    # What it leads to, as (import as written, name in that file); an import of "" is this file. The first one in the repo counts.
    targets: tuple[tuple[str, str], ...]
    start_line: int
    end_line: int
    code: str


@dataclass
class Node:
    kind: Literal["file", "class", "function", "route", "chunk", "section", "skill"]
    # file: its path; class/function: qualified, e.g. "Greeter.greet"; route: "GET /users"; chunk: "a.md:1-80";
    # section: its heading under its parents, joined by SECTION_SEP ("Install › From source"); skill: its frontmatter name
    name: str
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
    handler: str = ""  # route nodes only: the qualified name of the function that serves it, when its decorators say so
    registers: list[Registration] = field(default_factory=list)  # file nodes only; becomes route nodes, not stored on the row
    targets: tuple[tuple[str, str], ...] = ()  # route nodes made from a Registration: its targets
    # References as written, each (edge kind, target): ("links", "docs/a.md"), ("embeds", "img/x.png"), ("mentions", "sign").
    # Not stored on the row; turned into edges when the target is a repo file or symbol.
    refs: list[tuple[str, str]] = field(default_factory=list)
    summary: str | None = None  # stored; set from the source when it says it (a skill's description), else made on demand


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
    # {path: source} of every file in the repo -> a resolve_import that knows its project files (go.mod, tsconfig.json)
    for_project: Callable[[dict[str, str]], Callable[[str, str, dict[str, str]], str | None]] | None = None


def resolve_nothing(*_) -> None:
    """A resolver for a language with no imports or calls to resolve."""
