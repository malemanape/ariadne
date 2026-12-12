"""Language specs by name. A language without a spec is read as plain text (parser._plain)."""

from app.lang import markdown, python
from app.lang.base import LanguageSpec
from app.languages import language_of

SPECS: dict[str, LanguageSpec] = {s.name: s for s in (python.SPEC, markdown.SPEC)}


def spec_for(path: str) -> LanguageSpec | None:
    return SPECS.get(language_of(path) or "")
