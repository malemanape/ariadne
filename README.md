# Ariadne

> Follow the thread through any codebase.

Ariadne helps you understand an unfamiliar codebase in minutes instead of hours. Paste a GitHub repo URL and you get its code as an interactive graph. Ask a question and the answer lights up **the thread**: a numbered path through the files and functions involved, so you can see the flow as well as read about it.

Python gets the full picture: classes, functions, imports, calls and inheritance. JavaScript/TypeScript, Java/Kotlin, Go, Rust and C/C++ get classes, functions and imports; C#, Ruby, PHP, Swift, Scala, Lua and Bash get classes and functions. Docs (Markdown headings and links), skills, notebooks and config files get their own structure, and any other text file can still be asked about.

![Ariadne walking the thread for "How does signing a value work?" through itsdangerous](docs/screenshots/thread.gif)

## A look around

| Start | The thread in 2D |
|---|---|
| ![Start screen: paste a GitHub link or try an example](docs/screenshots/start.jpg) | ![An answer's five steps as numbered badges beside signer.py and timed.py](docs/screenshots/thread-2d.png) |
| **The thread in the 3D city** | **Blast radius, with reasons** |
| ![The same answer as orange yarn between the keeps of the itsdangerous island](docs/screenshots/thread-3d.jpg) | ![Five files that may be affected if encoding.py changes, each with a one-line reason](docs/screenshots/blast-radius.jpg) |
| **Inside a file** | **Routes and their handlers** |
| ![A file opened up: one floor per class, one room per function](docs/screenshots/3d-inside.png) | ![FastAPI / Flask routes leading into their handlers](docs/screenshots/routes.png) |

Screens are from the real app on `pallets/itsdangerous`. Design notes for the 3D view: [`docs/design/pixel-3d.md`](docs/design/pixel-3d.md).

## What you can do

- **Explore the graph.** Files and their imports, or functions and their calls (Files / Functions toggle). The graph is laid out left to right.
- **See the web routes.** FastAPI and Flask route decorators (`@app.get("/users")`, `@bp.route("/login", methods=[...])`) become route nodes like `GET /users`, linked to the function that handles them, in the Functions view, in answers and in the blast radius. A same-file `APIRouter(prefix=...)` or Blueprint `url_prefix` is applied (`GET /items/{id}`); prefixes added in another file (`include_router(..., prefix=...)`) aren't yet. Parsed, not guessed: needs migration `004_routes.sql`.
- **Open any node.** The side panel shows its path and lines, the code, a short AI summary (made the first time you open it, then cached), and what it imports / is imported by (or calls / is called by).
- **See what a change may break.** In the side panel, "Show what may be affected" walks imports, calls and containment backwards from a node and highlights the blast radius on the graph in its own color; "Explain why" adds a one-line reason for the nearest ones (one LLM call). It says *may*: static analysis misses dynamic calls.
- **Take the tour.** "Take the tour" walks you through a repo's key files in reading order (entry points first, then the most-imported files, following imports), one stop at a time with a short blurb each. Stops come from the parsed graph; the blurbs are one LLM call, cached per repo.
- **Spot the hotspots.** The Hotspots toggle shades files by how many of the latest 30 commits changed them (read from the GitHub API once per repo), so you see where work and risk concentrate.
- **Walk it in 3D.** The 3D toggle turns the repo into a pixel-art city: folders are platforms, files are keeps (one floor per class), imports are paths on the floor, recent commits light the windows. Answers and tours are walked by Ariadne leaving red yarn; a blast radius turns keeps amber. Click a keep to step inside: floors are classes, rooms are functions. Respects reduced motion.
- **Ask how something works.** Three starter questions, made from the parsed code, get you going. The answer cites its steps as `[1]`, `[2]`, …; the same numbers appear on the graph, the path between them is drawn in the accent color, and everything else dims.
- **Watch indexing happen.** Fetching → Parsing → Embedding (n/total) → Ready, streamed live.

## The design rule: AST, not LLM

**The graph is built by parsing, never by the LLM.** tree-sitter reads every file. Nodes (files, classes, functions) and edges (`contains`, `imports`, `calls`) come straight from the syntax tree, and import and call targets are resolved by deterministic rules.

Why:

- **It's true.** An edge exists because the code says so. An LLM asked to "map this repo" invents plausible imports and drops real ones, and you can't tell which.
- **It's repeatable.** The same commit always gives the same graph, so you can trust the picture and compare it across commits.
- **It's cheap and fast.** Parsing a few hundred files takes seconds and costs nothing; there's no token bill for structure.

The LLM does only two jobs it is good at: **summarizing** a node and **answering** a question from retrieved code. Even then, the thread it returns has to point at real nodes, because it can only cite excerpts it was given.

## Architecture

```
GitHub ──fetch files─▶ parser (tree-sitter) ──nodes──▶ embed() ──▶ Supabase Postgres + pgvector
                             │                                   (repos, nodes, edges)
                             └──imports / calls──▶ edges ───────────────▲
                                                                        │
Browser (React + React Flow + dagre)                                    │
  ├─ POST /repos            start indexing (background task) ──────────┤
  ├─ GET  /repos/{id}/events SSE progress                               │
  ├─ GET  /repos/{id}/graph  ?level=file|function  ◀────────────────────┤
  ├─ GET  /repos/{id}/nodes/{node}  (+ /summary, lazy LLM, cached) ◀────┤
  ├─ GET  /repos/{id}/nodes/{node}/impact  blast radius (+ ?explain) ◀──┤
  ├─ GET  /repos/{id}/tour   guided tour stops + blurbs (cached) ◀───────┤
  ├─ GET  /repos/{id}/hotspots  changes per file, latest commits (GitHub)
  └─ POST /repos/{id}/ask   embed question → top-k by similarity
                            → + 1 hop through edges → ask_llm() → cited steps = the thread
                            Accept: text/event-stream → stream_llm(): SSE `delta` {text} as it's written,
                            then `done` {answer, sources, node_ids} (or `error` {detail}); JSON otherwise
```

| Piece | Where |
|---|---|
| API, routes, rate limits, answer cache, streamed answers (SSE) | `backend/app/main.py`, `ratelimit.py` |
| Fetch → parse → embed → store, live progress | `github.py`, `parser.py`, `indexer.py` |
| Retrieval and the thread | `retrieval.py` |
| Node summaries | `summaries.py` |
| Blast radius | `impact.py` |
| Guided tour | `tour.py` |
| The only LLM calls / the only embedding call | `llm.py::ask_llm()` and `stream_llm()`, `embeddings.py::embed()` (Gemini, Groq or Ollama; swappable via `.env`) |
| DB access (Supabase REST) | `db.py`, `migrations/*.sql` |
| UI | `frontend/src/` (`App.tsx`, `Graph.tsx`, `NodePanel.tsx`, `BlastRadius.tsx`, `ThreadPlayer.tsx`, `Tour.tsx`) |
| 3D view | `frontend/src/Graph3D.tsx`, `frontend/src/three/` (`scene.ts`, `builders.ts`); data from `GET /repos/{id}/map` (`repo_map.py`) |

Stack: Python 3.12 · FastAPI · uv · tree-sitter · Supabase Postgres + pgvector · React + Vite + TypeScript · Tailwind · React Flow + dagre.

## Run it locally

Prerequisites: [uv](https://docs.astral.sh/uv/), Node 24+, a Supabase project, and a free Gemini API key (or Groq / Ollama).

1. **Configure.** Copy `.env.example` to `.env` in the repo root and fill in at least:
   ```
   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-3.8-flash        # any chat model your key can use
   GEMINI_API_KEY=...
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_KEY=<secret / service_role key>
   ```
   Embeddings default to Gemini `gemini-embedding-001` at 768 dimensions. On a free tier, `EMBEDDING_BATCH_SIZE=20` and `EMBEDDING_BATCH_DELAY=15` avoid 429s.
2. **Create the tables.** In Supabase → SQL Editor, run every file in `backend/migrations/` in number order.
3. **Start the backend** (http://127.0.0.1:8000):
   ```powershell
   cd backend; uv sync; uv run fastapi dev app/main.py
   ```
4. **Start the frontend** (http://localhost:5173; `/api` is proxied to the backend):
   ```powershell
   cd frontend; npm install; npm run dev
   ```
5. Click an example (e.g. `pallets/itsdangerous`), wait for the city, then ask *"How does signing work?"* or pick a starter question.

Checks (the same as CI):
```powershell
cd backend; uv run ruff check; uv run pytest
cd frontend; npm run lint; npm test; npm run build
```
Tests mock every external call (GitHub, LLM, Supabase), so they need no keys.

## Limits (v1)

- Calls and inheritance are traced for Python only; other languages stop at imports or at classes and functions (see the top). Skips `venv`, `node_modules`, `migrations`, tests, lockfiles, minified files and files over 200 KB, and indexes at most 300 files (bigger repos let you pick a folder).
- Call edges are resolved without type inference: same-file calls, `self.method()` and functions from imported files. Inherited methods and `obj.method()` are missed.
- The indexing queue and the short rate limits (5 new indexes per hour, 6 questions per minute per IP) live in process memory, so run one backend worker.

## Deploy it

Vercel (frontend), Render's free plan (backend) and Supabase: steps and every environment variable are in [`docs/deploy.md`](docs/deploy.md). On a public site, visitors explore the example repos for free and bring their own Gemini key for anything else; the key stays in their browser.

The plan and build order are in [`docs/plan.md`](docs/plan.md); the build log is in [`docs/progress.md`](docs/progress.md).
