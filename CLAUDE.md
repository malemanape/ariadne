# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Ariadne helps developers understand an unfamiliar codebase in minutes: paste a GitHub repo URL, explore it as an interactive graph,
and ask questions whose answers light up "the thread" — a numbered path through the code.

**Core rule:** the graph (nodes/edges) is built by tree-sitter parsing, never by the LLM. The LLM only summarizes and answers.

Full plan, task order and "Done when" criteria: `docs/plan.md`. Read the current task there before starting.

## Where we are

Phases 0–5 are done and merged (tag `v1.0`), plus the voxel 3D view, routes, frontend tests and indexing fixes.
Deployment: the code is ready (`docs/ship.md`, steps in `docs/deploy.md`). The earlier work ran in four stages, in this order:

- **Stage A, check and tidy:** run `backend/migrations/004_routes.sql`, re-index, try every feature with real keys, fix what breaks.
- **Stage B, first impressions:** shared look, start / indexing / problem screens, the 2D graph restyle, hover card and code panel (plan 7.9, 7.12, 7.16).
- **Stage C, every repo gets a city:** Phase 6 in `docs/plan.md` (plain files, markdown, skills, more languages).
- **Stage D, the archipelago:** the rest of Phase 7 (smooth pixel style, moods, islands, interiors, characters, motion).

All four stages are built (every Phase 6 and 7 step is ✅ in the plan), and the app is live (v2.0.0). What is left is Phases 9 to 12
there, run one step per session by `docs/run/run-plan.ps1`; `docs/run/log.md` says what each run left for the owner.
Find the next unchecked step with `/next-step`. The UI target for B and D is in `docs/design/` (see Design below).

## Workflow

One plan task per session. Plan first, meet that task's **Done when** line, commit, then stop. Don't start the next task early.

- Start each stage in plan mode: say what you will change and how you will check it, then wait for an OK.
- One branch per step, from `main`: `feat/…`, `fix/…`, `docs/…`, `test/…`, `chore/…`.
- Small conventional commits (`feat(scope): …`), one idea each. Run `/check` before every commit; never commit red.
- Never push, merge or open PRs: the owner reviews and pushes. When a step is done, list the branch, its commits and the push command.
- Never read or print `.env`; ask the owner to check a value instead.

## Stack

- **Backend:** Python 3.12, FastAPI, `uv`, Pydantic, `pydantic-settings`, httpx, `tree-sitter` + `tree-sitter-language-pack`
- **Database:** Supabase Postgres + `pgvector` (tables `repos`, `nodes`, `edges`; `match_nodes()` similarity function)
- **Frontend:** React + Vite + TypeScript, Tailwind, React Flow (`@xyflow/react`) + dagre (left-to-right)
- **AI:** free tiers during development (Gemini / Groq / Ollama)
- **Progress:** Server-Sent Events · **Deploy:** Vercel (frontend) + Render/Railway (backend)

## Planned layout

```
backend/
  app/
    main.py         # FastAPI app: /health, /repos, /events (SSE), /graph, /nodes (+ /summary), /ask (+ answer cache)
    config.py       # pydantic-settings, reads .env, fails fast on missing settings
    llm.py          # ask_llm(prompt, system), stream_llm(prompt, system)
    embeddings.py   # embed(texts) — batched
    retry.py        # 429/503 retry with Retry-After, shared by llm and embeddings
    github.py       # URL -> owner/repo, file tree, download .py files; compare(): files that differ between two versions
    parser.py       # file -> nodes: a language spec (lang/) if there is one, else plain file + chunks
    lang/           # one spec per language: parse (definitions, calls, imports, routes) + import/call resolvers; routes.py: Express, Spring, Django
    db.py           # insert/query helpers
    indexer.py      # fetch -> parse -> embed -> store, edges (contains/imports/calls), live PROGRESS
    retrieval.py    # top-k (similarity + keyword) + 1 hop -> ask_llm -> answer + the thread (cited node_ids)
    summaries.py    # lazy node summaries, cached in nodes.summary
    impact.py       # blast radius: parsed edges walked backwards, optional one-call LLM reasons
    pr.py           # explain a pull request: its hunks -> changed nodes, their blast radius, one LLM call -> the thread
    repo_map.py     # files -> classes (floors) -> functions (rooms), for the 3D view
    tour.py         # guided tour: stops from the import graph, one-call LLM blurbs
    ratelimit.py    # per-IP sliding-window limits, request size limit
    visitor.py      # bring your own key: the X-Gemini-Key header, per request, never stored or logged
    errors.py       # failures -> plain words for visitors; raw errors go to the log only
    mcp_server.py   # the graph as read-only MCP tools for coding agents: stdio, run locally, no LLM calls
  scripts/          # run by hand: index_examples.py, touch_icon.py, eval.py (scores retrieval; only reads the database)
  evals/            # eval.py's questions and saved runs (gitignored; keep one with `git add -f`)
  migrations/       # 001_init.sql … 012_refresh.sql, run in order
  tests/
frontend/           # Vite + React + TS
.env.example
```

## Conventions

- All LLM calls go only through `backend/app/llm.py` (`ask_llm()`, or `stream_llm()` for answers shown as they are written); all embeddings only through `backend/app/embeddings.py::embed()`. Providers must stay swappable.
- The embedding dimension is locked in task 1.1 and baked into `nodes.embedding vector(N)`; changing it needs a migration.
- Text files on the `app/languages.py` allow-list are indexed (Python first under the cap); only `.py` is parsed into classes and functions so far. Skip `venv`, `.venv`, `node_modules`, `__pycache__`, `migrations`, `tests` dirs, `test_*.py` files, files > ~200 KB; cap ~300 files.
- Secrets live only in `.env` (gitignored); `.env.example` lists the keys with no values.
- Tests mock external HTTP (GitHub, LLM providers).

## Design

- `docs/design/spec.md` is the design source: palette, type, the pixel look, moods, islands, buildings, interiors, characters, screens and the 2D hover.
- `docs/design/screens/*.png` shows the target for each scene; the UI on top of each is described in the spec.
- `docs/design/pixel-smooth-scenes.html` is working three.js reference code for Phase 7 (open it in a browser; URL parameters in its header).
- Match the spec. If something isn't decided there, ask instead of inventing a look; design changes are made on the canvas first.
- The 3D view lives in `frontend/src/three/`: `builders.ts` (smooth shapes), `interiors.ts` (cut-open buildings), `pixel.ts` (the pixel pass), `scene.ts` (the city).
  `frontend/preview.html?repo=<id>` (dev only) shows the city full screen for design checks and screenshots.

## Gotchas

- Windows checkout with `.gitattributes` `* text=auto`: keep CRLF in edited files; don't mix line endings.
- New tables or columns need their migration run in Supabase by the owner, then a re-index.
- The Gemini free tier rate-limits (429): calls retry through `retry.py`; batch embeddings, never loop single calls.
- Install frontend packages with `npm install` from `frontend/` only, never into another project's `node_modules`.
- Tests mock GitHub and the LLM; don't add tests that need network or keys.

## Commands (PowerShell, Windows)

Python is pinned to 3.12 via `backend/.python-version`; pytest runs from `backend/` with `pythonpath = ["."]`.

```powershell
# Backend
cd backend; uv sync
cd backend; uv run fastapi dev app/main.py                    # http://127.0.0.1:8000/health -> {"status": "ok"}
cd backend; uv run pytest                                     # all tests
cd backend; uv run pytest tests/test_parser.py::test_name     # single test

# Frontend
cd frontend; npm install
cd frontend; npm run dev                                      # http://localhost:5173
cd frontend; npm test                                         # component tests (Vitest + Testing Library)
cd frontend; npm run lint; npm run build                      # oxlint, type check and build

# Everything at once, in Claude Code
/check                                                        # backend tests + ruff, frontend lint + tests + build
```
