"""Language specs by name. A language without a spec is read as plain text (parser._plain)."""

from app.lang import config, generic, markdown, notebook, python
from app.lang.base import LanguageSpec
from app.languages import language_of

# Code languages tree-sitter-language-pack can structure (6.5); imports and calls per language come in 6.6.
CONFIG = ["json", "yaml", "toml"]  # top-level keys as sections (6.7)
GENERIC = ["javascript", "go", "java", "rust", "c", "csharp", "ruby", "php", "swift", "scala", "lua", "bash"]
SPECS: dict[str, LanguageSpec] = {
    s.name: s for s in (python.SPEC, markdown.SPEC, notebook.SPEC, *map(generic.spec, GENERIC), *map(config.spec, CONFIG))
}
# Languages that import each other's files share one spec (and so one set of module keys).
SPECS |= {"typescript": SPECS["javascript"], "kotlin": SPECS["java"], "cpp": SPECS["c"]}


def spec_for(path: str) -> LanguageSpec | None:
    return SPECS.get(language_of(path) or "")
