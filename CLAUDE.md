# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Ariadne helps developers understand an unfamiliar codebase in minutes: paste a GitHub repo URL, explore it as an interactive graph,
and ask questions whose answers light up "the thread" — a numbered path through the code.

**Core rule:** the graph (nodes/edges) is built by tree-sitter parsing, never by the LLM. The LLM only summarizes and answers.

Full plan, task order and "Done when" criteria: `docs/plan.md`. Read the current task there before starting.

**Current task:** Phase 5 done (5.1–5.5) and the pixel-art 3D view is in (`Graph3D.tsx`, `src/three/`). Next: frontend tests. Deployment (Phase 4) is postponed: Ariadne runs locally only for now.

## Workflow

One plan task per session. Plan first, meet that task's **Done when** line, commit, then stop. Don't start the next task early.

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
    llm.py          # ask_llm(prompt, system)
    embeddings.py   # embed(texts) — batched
    retry.py        # 429/503 retry with Retry-After, shared by llm and embeddings
    github.py       # URL -> owner/repo, file tree, download .py files
    parser.py       # tree-sitter -> file/class/function nodes + imports + calls + route decorators
    db.py           # insert/query helpers
    indexer.py      # fetch -> parse -> embed -> store, edges (contains/imports/calls), live PROGRESS
    retrieval.py    # top-k + 1 hop -> ask_llm -> answer + the thread (cited node_ids)
    summaries.py    # lazy node summaries, cached in nodes.summary
    impact.py       # blast radius: parsed edges walked backwards, optional one-call LLM reasons
    repo_map.py     # files -> classes (floors) -> functions (rooms), for the 3D view
    tour.py         # guided tour: stops from the import graph, one-call LLM blurbs
    ratelimit.py    # per-IP sliding-window limits
  migrations/       # 001_init.sql, 002_call_edges.sql, 003_node_summaries.sql, 004_routes.sql
  tests/
frontend/           # Vite + React + TS
.env.example
```

## Conventions

- All LLM calls go only through `backend/app/llm.py::ask_llm()`; all embeddings only through `backend/app/embeddings.py::embed()`. Providers must stay swappable.
- The embedding dimension is locked in task 1.1 and baked into `nodes.embedding vector(N)`; changing it needs a migration.
- v1 indexes Python repos only (`.py`). Skip `venv`, `.venv`, `node_modules`, `__pycache__`, `migrations`, `tests` dirs, `test_*.py` files, files > ~200 KB; cap ~300 files.
- Secrets live only in `.env` (gitignored); `.env.example` lists the keys with no values.
- Tests mock external HTTP (GitHub, LLM providers).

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
```
