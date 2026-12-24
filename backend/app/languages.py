"""File name -> language, for every file Ariadne reads. A file not named here is not fetched.

Binaries are listed as "binary": they become sealed markers (a node with no code) and are never downloaded.
Git submodules are listed as their path plus "/" ("submodule"): a marker too, never fetched.
"""

import posixpath

LANGUAGES = {
    ".py": "python", ".md": "markdown", ".markdown": "markdown", ".rst": "rst", ".txt": "text",
    ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript", ".cjs": "javascript",
    ".ts": "typescript", ".tsx": "typescript", ".go": "go", ".java": "java", ".kt": "kotlin", ".rs": "rust",
    ".c": "c", ".h": "c", ".cpp": "cpp", ".cc": "cpp", ".hpp": "cpp", ".cs": "csharp", ".rb": "ruby",
    ".php": "php", ".swift": "swift", ".scala": "scala", ".lua": "lua", ".sh": "bash", ".bash": "bash",
    ".sql": "sql", ".html": "html", ".css": "css", ".scss": "scss", ".vue": "vue", ".svelte": "svelte",
    ".yaml": "yaml", ".yml": "yaml", ".json": "json", ".toml": "toml", ".ini": "ini", ".cfg": "ini", ".xml": "xml",
    ".ipynb": "notebook",
}
BINARY = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp", ".pdf", ".zip", ".gz", ".tgz", ".tar",
    ".jar", ".whl", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".mp4", ".wav", ".webm", ".mov", ".db", ".sqlite",
}
NAMES = {"README": "text", "LICENSE": "text", "Dockerfile": "dockerfile", "Makefile": "make", "go.mod": "gomod"}
# Generated files: big, noisy, and nothing to learn from.
SKIP_NAMES = {"package-lock.json", "pnpm-lock.yaml", "yarn.lock", "composer.lock"}


def language_of(path: str) -> str | None:
    """'docs/intro.md' -> 'markdown'; 'logo.png' -> 'binary'; None for files Ariadne skips (lockfiles, minified code,
    unknown extensions)."""
    if path.endswith("/"):
        return "submodule"
    name = path.rpartition("/")[2]
    if name in SKIP_NAMES or name.endswith(".min.js"):
        return None
    ext = posixpath.splitext(name)[1].lower()
    return LANGUAGES.get(ext) or NAMES.get(name) or ("binary" if ext in BINARY else None)
