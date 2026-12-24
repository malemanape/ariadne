# Changelog

## Unreleased

### Fixed
- A line break pasted along with a key or token no longer breaks every request that uses it, nor puts the key in the log.
- Questions about a small repo can't come back empty once the database holds many repos: search within a repo is exact.
- Embedding a question has its own 20 s limit; it could wait for minutes before.
- `LLM_FALLBACK_MODEL` also takes over from a model that goes silent, not only one that says it's overloaded.
- A citation group with a number that is no excerpt no longer points at the wrong step.
- Long Gemini replies that come in several parts are read whole (tours, summaries, JSON answers).
- No second scrollbar on the page after an answer; the start screen's still picture doesn't repeat in tall windows.

### Added
- Slow steps of an answer are logged by name; a long wait says it's still working; optional `LLM_THINKING_LEVEL`.
- `scripts/eval.py` scores retrieval and citations on 76 fixed questions about three repos; the baseline is in the README.
- "Refresh from GitHub" in the Menu re-indexes only the files that changed; the old city stays open until the new one is complete.
- Shareable links: `/r/<owner>/<repo>` opens a city and `?ask=` fills in a question. "Copy link" buttons, and Back and Forward work.
- More import links: TypeScript path aliases (`tsconfig.json`), a Go module's root package (`go.mod`), and Java/Kotlin types of the same package.
- An MCP server (`uv run python -m app.mcp_server`): Claude Code and other agents can search an indexed repo, read its code, and follow calls and the blast radius. Read-only; setup is in the README.

### Upgrading
- Run `backend/migrations/011_exact_search.sql`. No re-index needed.
- Run `backend/migrations/012_refresh.sql` to get Refresh. No re-index needed.

## v2.0.0 — 2026-12-20: live on the web

Ariadne is public: [ariadne-dun.vercel.app](https://ariadne-dun.vercel.app).

### Added
- **The pixel city in 3D** (three.js): islands and districts for folders, keeps for files, roads and bridges for imports, gates for web routes, a sky that changes with the mode. Move between the archipelago, an island and a building.
- **Inside a file**: floors are classes, rooms are functions, with beads, scrolls and workbenches that show structure.
- **Present mode** flies the camera along the thread; the cast (Ariadne and friends) walks it.
- **Streaming answers** over SSE, with a JSON fallback.
- **List view**, `Ctrl K` jump to any file or function, a hover card and a code panel.
- **Many languages**: classes and functions for 16 languages, imports for JS/TS, Java/Kotlin, Go, Rust and C/C++; Markdown, skills, notebooks, config files and plain-text repos.
- **Blast radius** with "Explain why", **guided tour**, **hotspots**, and **FastAPI/Flask routes** (with same-file router prefixes).
- **Ready for the public**: bring-your-own Gemini key, rate limits, a daily cap, an answer cache, example repos, a "waking up" screen, error and 404 pages, a logo.

### Changed
- First load is about 5× smaller: the 3D view loads only when opened.
- Loading notes everywhere something takes time, starter questions, clearer controls and legend after a UX and accessibility pass (0 axe violations on the main screens).

### Fixed (pre-release check)
- The 3D view says it needs WebGL instead of building forever on devices without it.
- Leaving a repo mid-answer no longer drops that answer into the next repo; its stream is stopped.
- Answer streams close as soon as the answer is done; Tab stays inside the key dialog and Jump to.
- Security headers on Vercel stop other sites from framing the app (and its key dialog).
- A repo link with `.` or `..` as owner or name is refused.
- Every LLM call has a total time limit (`LLM_TIMEOUT`, 90 s), retry waits are capped, and an optional `LLM_FALLBACK_MODEL` takes over when the main model stays overloaded.
- GitHub calls pause while its rate limit is used up, with a clear message; uncached Hotspots are limited per visitor.
- Two visitors adding the same repo at once get one city; the rate limiter no longer grows without end.

### Deploy
- Frontend on Vercel, backend on Render (Singapore), database on Supabase. See `docs/deploy.md`.
- Run `backend/migrations/010_grants.sql` on an existing database.
- Set `GITHUB_TOKEN` on Render (no scopes needed) so Hotspots keep working.

## v1.0 — 2026-12-07: first complete local version

Paste a GitHub repo, get its graph from tree-sitter, ask a question, and the answer lights up a numbered thread through the code.
