"""File name -> language, for every text file Ariadne reads. A file not named here is not fetched."""

import posixpath

LANGUAGES = {
    ".py": "python", ".md": "markdown", ".markdown": "markdown", ".rst": "rst", ".txt": "text",
    ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".ts": "typescript", ".tsx": "typescript", ".go": "go", ".java": "java", ".kt": "kotlin", ".rs": "rust",
    ".c": "c", ".h": "c", ".cpp": "cpp", ".cc": "cpp", ".hpp": "cpp", ".cs": "csharp", ".rb": "ruby",
    ".php": "php", ".swift": "swift", ".scala": "scala", ".lua": "lua", ".sh": "bash", ".bash": "bash",
    ".sql": "sql", ".html": "html", ".css": "css", ".scss": "scss", ".vue": "vue", ".svelte": "svelte",
    ".yaml": "yaml", ".yml": "yaml", ".json": "json", ".toml": "toml", ".ini": "ini", ".cfg": "ini", ".xml": "xml",
}
NAMES = {"README": "text", "LICENSE": "text", "Dockerfile": "dockerfile", "Makefile": "make"}
# Generated files: big, noisy, and nothing to learn from.
SKIP_NAMES = {"package-lock.json", "pnpm-lock.yaml", "yarn.lock", "composer.lock"}


def language_of(path: str) -> str | None:
    """'docs/intro.md' -> 'markdown'; None for files Ariadne doesn't read (binaries, lockfiles, minified code)."""
    name = path.rpartition("/")[2]
    if name in SKIP_NAMES or name.endswith(".min.js"):
        return None
    return LANGUAGES.get(posixpath.splitext(name)[1].lower()) or NAMES.get(name)
