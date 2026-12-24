<p align="center">
  <img src="docs/screenshots/banner.png" alt="Ariadne: follow the thread through any codebase" width="100%">
</p>

<p align="center">
  <a href="https://ariadne-dun.vercel.app"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-ariadne--dun.vercel.app-ef7d57?style=for-the-badge"></a>
  <a href="https://github.com/malemanape/ariadne/releases"><img alt="Version" src="https://img.shields.io/badge/version-2.0.0-ffcd75?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-94b0c2?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white">
  <img alt="tree-sitter" src="https://img.shields.io/badge/tree--sitter-parsing-1a1c2c">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="three.js" src="https://img.shields.io/badge/three.js-3D-000000?logo=threedotjs&logoColor=white">
  <img alt="Supabase pgvector" src="https://img.shields.io/badge/Supabase-pgvector-3FCF8E?logo=supabase&logoColor=white">
  <img alt="Gemini" src="https://img.shields.io/badge/Gemini-RAG-8E75B2?logo=googlegemini&logoColor=white">
</p>

<p align="center">
  <b><a href="https://ariadne-dun.vercel.app">Try it</a></b> ·
  <a href="#-what-you-can-do">Features</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-run-it-locally">Run it locally</a> ·
  <a href="#-deploy-it">Deploy</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

Opening a new codebase feels like walking into a labyrinth. In the myth, Ariadne gave Theseus a thread to find his way. **Ariadne** does the same for code.

Paste a GitHub repo URL and it turns into a **pixel-art city** you can explore in 2D, 3D or as a list. Ask a question in plain English and the answer streams in. It also lights up **the thread**: a numbered path through the real files and functions involved, so you can *see* the flow as well as read about it.

It's my first RAG project. Most first RAG projects read a PDF; this one reads code.

<p align="center">
  <img src="docs/screenshots/thread.gif" alt="Ariadne walking the thread for 'How does signing a value work?' through itsdangerous" width="90%">
</p>

## ✨ A look around

| Paste a repo | Ask, and follow the thread |
|---|---|
| ![Start screen: paste a GitHub link or try an example](docs/screenshots/start.jpg) | ![A 9-step answer drawn as a numbered thread through signer.py, encoding.py and timed.py](docs/screenshots/ask-thread.jpg) |
| **The thread in the 3D city** | **Blast radius, with reasons** |
| ![The same answer as orange yarn between the keeps of the itsdangerous island](docs/screenshots/thread-3d.jpg) | ![Files that may be affected if encoding.py changes, each with a one-line reason](docs/screenshots/blast-radius.jpg) |
| **Inside a file** | **The repo as a list** |
| ![A file opened up: one floor per class, one room per function](docs/screenshots/3d-inside.png) | ![List view: folders and files with one-line summaries](docs/screenshots/list-view.jpg) |
| **The thread in 2D** | **Routes and their handlers** |
| ![An answer's steps as numbered badges beside signer.py and timed.py](docs/screenshots/thread-2d.png) | ![FastAPI / Flask routes leading into their handlers](docs/screenshots/routes.png) |

Every screen is from the real app on [`pallets/itsdangerous`](https://github.com/pallets/itsdangerous).

## 🧵 What you can do

- **Ask how something works.** Starter questions, made from the parsed code, get you going. The answer **streams in** as it's written and cites its steps as `[1]`, `[2]`, …; the same numbers appear on the map, the path between them is drawn in thread orange, and everything else dims.
- **Ask about what you're looking at.** With code open, or at a step of the thread, "what does this do?" is enough: a chip above the Ask box says what "this" is, and you can take it away.
- **Play the thread.** Step through an answer one stop at a time (Play, ‹ ›), or press `F` to see only the thread.
- **Save the thread.** Under an answer: "Save as picture" (a PNG with the repo, the question and the numbered steps) or "Save as clip" (a WebM video of the 3D view playing it, where the browser can record one). Both are made in your browser; nothing is uploaded.
- **Share a link.** Every city has its own address, `/r/<owner>/<repo>`, and "Copy link" under an answer adds the question. Whoever opens it sees the saved answer at once, or finds the question ready to send: opening a link never spends anyone's allowance.
- **Walk it in 3D.** The repo becomes a pixel city: folders are islands and districts, files are keeps (one floor per class), imports are roads and bridges, recent commits light the windows. Ariadne walks the answer leaving red yarn, and the threads of your other questions stay on the ground as thin, dim lines. **Present mode** flies the camera along the thread.
- **Step inside a file.** Click a keep: floors are classes, rooms are functions, with the code one click away.
- **See what a change may break.** "Show what may be affected" walks imports, calls and containment backwards from a node and lights up the blast radius; "Explain why" adds a one-line reason for the nearest ones. It says *may*: static analysis misses dynamic calls.
- **Explain a pull request.** Paste the link of a pull request, on the start screen or in the panel of its repo's city. The functions and files it changes light up with their blast radius, and a thread runs through the change. The files and lines come from GitHub and the parsed graph; the LLM only writes the explanation.
- **Compare two versions.** Name two branches, tags or commits: the buildings added, removed or changed between them are listed, and tagged with those words in 2D, 3D and the List. It only compares GitHub's file lists, so it needs no key and no LLM.
- **Spot the hotspots.** Files shaded by how many of the latest 30 commits changed them, so you see where work and risk gather.
- **Take the tour.** Key files in reading order (entry points first, then the most-imported), one stop at a time with a short blurb.
- **Explore your way.** 2D graph (Files / Functions), 3D city, or a plain **List**; `Ctrl K` jumps to any file or function.
- **See the web routes.** Routes of FastAPI, Flask, Django, Express and Spring become nodes like `GET /users`, linked to their handlers, also in another file (and gates in the 3D city).
- **Watch indexing happen.** Fetching → Parsing → Embedding → Ready, streamed live.
- **Keep it current.** "Refresh from GitHub" in the Menu indexes only the files that changed since the city was built. The old city stays open until the new one is complete.

**Languages.** Python gets the full picture: classes, functions, imports, calls and inheritance. JavaScript/TypeScript, Java/Kotlin, Go, Rust and C/C++ get classes, functions and imports (path aliases in `tsconfig.json`, module names in `go.mod` and Java's same-package names included); C#, Ruby, PHP, Swift, Scala, Lua and Bash get classes and functions. Docs (Markdown headings and links), skills, notebooks and config files get their own structure, and any other text file can still be asked about.

## 🧭 How it works

### The design rule: AST, not LLM

**The map is built by parsing, never by the LLM.** tree-sitter reads every file. Nodes (files, classes, functions, routes) and edges (`contains`, `imports`, `calls`, `handles`) come straight from the syntax tree, and import and call targets are resolved by deterministic rules.

- **It's true.** An edge exists because the code says so. An LLM asked to "map this repo" invents plausible imports and drops real ones, and you can't tell which.
- **It's repeatable.** The same commit always gives the same map.
- **It's cheap and fast.** Parsing a few hundred files takes seconds and costs nothing.

The LLM does only the jobs it's good at: **summarizing** a node, **answering** a question from retrieved code, **explaining** a pull request, and short blurbs for the tour and blast radius. Even then, the thread it returns has to point at real nodes, because it can only cite excerpts it was given.

### Retrieval

```
question ─▶ embed() ─▶ top-k nodes by similarity (pgvector)
                      ─▶ merged by rank with a keyword search, if the question names code (`want_bytes`)
                      ─▶ + 1 hop through the parsed edges (calls first, then classes, then imports and files)
                      ─▶ ask_llm() / stream_llm() with numbered excerpts
                      ─▶ cited steps [1] [2] … = the thread on the map
```

### How good is it?

`uv run python -m scripts.eval` (from `backend/`) asks a fixed set of [questions](backend/evals/questions.json), each with the functions, classes or sections a good answer must cite, and scores what retrieval brings back. On 24 December 2026, with `gemini-embedding-001` and 51 questions, before (similarity search only) → after adding the keyword search and picking neighbours by the type of their link:

| Questions | Count | Recall@8 | MRR | In the prompt |
|---|---|---|---|---|
| **All** | 51 | 0.79 → 0.92 | 0.64 → 0.75 | 0.85 → 0.96 |
| By name: "What does `want_bytes` do?" | 16 | 1.00 → 1.00 | 0.80 → 0.94 | 1.00 → 1.00 |
| "How does X work?" | 22 | 0.82 → 0.82 | 0.78 → 0.78 | 0.86 → 0.91 |
| "Where is X used?" | 13 | 0.48 → 1.00 | 0.21 → 0.47 | 0.64 → 1.00 |
| `pallets/itsdangerous` | 25 | 0.69 → 0.88 | 0.59 → 0.69 | 0.80 → 0.94 |
| `fastapi/full-stack-fastapi-template` | 26 | 0.89 → 0.96 | 0.69 → 0.80 | 0.89 → 0.98 |

*Recall@8*: the share of the expected nodes among the 8 hits. *MRR*: 1 / the rank of the first expected one. *In the prompt*: the share that reaches the LLM once neighbours in the graph are added. Over 10 answers from `gemini-3.5-flash-lite`, the citations covered 0.85 of the expected nodes before and 0.90 after; that is a small sample, so read it as a rough check.

Five more questions are about the code that is open ("What does this do?" with `Signer` selected). Sending what is open took them from 0.27 to 0.80 recall, and from 0.27 to 1.00 in the prompt. In two of the five the open code is itself an expected node, so part of that gain is by design.

It is strict: a class or file that contains the expected function doesn't count. 25 more questions, on the docs repo `jlevy/the-art-of-command-line`, are written but not scored yet, because the copy in the database was indexed before Markdown had sections.

The repos must be indexed first. Add `--answers 10` to score citations too, and `--compare OLD NEW` to compare two saved runs.

### Architecture

```
GitHub ──fetch files─▶ parser (tree-sitter) ──nodes──▶ embed() ──▶ Supabase Postgres + pgvector
                             │                                   (repos, nodes, edges)
                             └──imports / calls──▶ edges ───────────────▲
                                                                        │
Browser (React + React Flow + three.js)                                 │
  ├─ POST /repos            start indexing (background task) ──────────┤
  ├─ POST /repos/{id}/refresh  re-index only what changed ──────────────┤
  ├─ GET  /repos/{id}/events SSE progress                               │
  ├─ GET  /repos/{id}/graph  ?level=file|function  ◀────────────────────┤
  ├─ GET  /repos/{id}/map    the 3D city's data ◀───────────────────────┤
  ├─ GET  /repos/{id}/nodes/{node}  (+ /summary, lazy LLM, cached) ◀────┤
  ├─ GET  /repos/{id}/nodes/{node}/impact  blast radius (+ ?explain) ◀──┤
  ├─ GET  /repos/{id}/tour   guided tour stops + blurbs (cached) ◀───────┤
  ├─ GET  /repos/{id}/hotspots  changes per file, latest commits (GitHub)
  ├─ POST /repos/{id}/pr     a pull request: changed places, blast radius, explanation (cached)
  ├─ GET  /repos/{id}/compare  ?old=&new=  files added, removed, changed (GitHub; names to pick from: /versions)
  └─ POST /repos/{id}/ask   Accept: text/event-stream → SSE `delta` … `done` {answer, sources, node_ids}
```

| Piece | Where |
|---|---|
| API, rate limits, answer cache, streamed answers (SSE) | `backend/app/main.py`, `ratelimit.py` |
| Fetch → parse → embed → store, live progress | `github.py`, `parser.py`, `lang/`, `indexer.py` |
| Retrieval and the thread | `retrieval.py` |
| Summaries · blast radius · pull requests · tour · 3D map data | `summaries.py` · `impact.py` · `pr.py` · `tour.py` · `repo_map.py` |
| The only LLM calls / the only embedding call | `llm.py::ask_llm()` and `stream_llm()`, `embeddings.py::embed()` (Gemini, Groq or Ollama, swappable via `.env`) |
| The graph as tools for coding agents (MCP) | `mcp_server.py` |
| Database (Supabase REST) | `db.py`, `migrations/*.sql` |
| UI | `frontend/src/` (`App.tsx`, `Graph.tsx`, `ListView.tsx`, `NodePanel.tsx`, `ThreadPlayer.tsx`, `Tour.tsx`) |
| 3D city | `frontend/src/Graph3D.tsx`, `frontend/src/three/` · design notes in [`docs/design/pixel-3d.md`](docs/design/pixel-3d.md) |

**Stack:** Python 3.12 · FastAPI · uv · tree-sitter · Supabase Postgres + pgvector · Gemini (`gemini-embedding-001`, 768 dims) · React 19 · Vite · TypeScript · Tailwind 4 · React Flow · three.js · Vercel + Render.

## 🛠️ Run it locally

Prerequisites: [uv](https://docs.astral.sh/uv/), Node 24+, a Supabase project, and a free Gemini API key (or Groq / Ollama).

1. **Configure.** Copy `.env.example` to `.env` in the repo root and fill in at least:
   ```
   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-3.8-flash        # any chat model your key can use
   GEMINI_API_KEY=...
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_KEY=<secret / service_role key>
   ```
   Embeddings default to Gemini `gemini-embedding-001` at 768 dimensions. On a free tier, `EMBEDDING_BATCH_SIZE=20` and `EMBEDDING_BATCH_DELAY=15` avoid 429s. An optional `GITHUB_TOKEN` raises GitHub's rate limit for fetching repos and hotspots.
2. **Create the tables.** In Supabase → SQL Editor, run every file in `backend/migrations/` in number order.
3. **Start the backend** (http://127.0.0.1:8000):
   ```powershell
   cd backend; uv sync; uv run fastapi dev app/main.py
   ```
4. **Start the frontend** (http://localhost:5173; `/api` is proxied to the backend):
   ```powershell
   cd frontend; npm install; npm run dev
   ```
5. Click an example (e.g. `pallets/itsdangerous`), wait for the city, then ask *"How does signing work?"* or pick a starter question. With `?dev=1` in the address, each new answer also shows its time per step, its tokens and whether it came from the cache; the backend logs the same numbers for every answer.

**Checks** (the same as CI). Tests mock every external call (GitHub, LLM, Supabase), so they need no keys:
```powershell
cd backend; uv run ruff check; uv run pytest
cd frontend; npm run lint; npm test; npm run build
```

### Use it from Claude Code (MCP)

`backend/app/mcp_server.py` gives a coding agent the same graph as tools. It runs on your own computer with your `.env` (steps 1 and 2 above) and knows the repos you have indexed in the app; the app itself doesn't have to be running. Add it once, with your own path:

```powershell
claude mcp add --scope user ariadne '--' uv run --directory C:/path/to/ariadne/backend python -m app.mcp_server
```

Then `/mcp` in Claude Code should show `ariadne` as connected. Try: *"Use ariadne to find what calls `want_bytes` in itsdangerous, and what a change to it may affect."*

| Tool | Gives |
|---|---|
| `list_repos` | the indexed repos, with their ids |
| `search` | the files, classes, functions and sections that fit a question or a name best |
| `read_node` | one of them with its code (cut at 30,000 characters) |
| `callers_and_callees` | what calls it and what it calls, and its other links (imports, inheritance, routes, …) |
| `blast_radius` | what may be affected if it changes |

They only read, and never call the LLM: the agent does the thinking. `search` embeds its query, so it uses a little of your embedding quota. Other MCP clients can start the same command over stdio.

## 🚀 Deploy it

Vercel (frontend), Render's free plan (backend, `render.yaml`) and Supabase: steps and every environment variable are in [`docs/deploy.md`](docs/deploy.md).

On the public site, visitors explore the example repos for free and **bring their own Gemini key** for anything else; the key stays in their browser and is only sent to the backend with their own requests. Rate limits, a daily cap and an answer cache keep the free tiers alive.

> The backend sleeps after 15 minutes without visitors on Render's free plan. The first visit after that shows a "waking up" screen for about a minute.

## 🚧 Limits

- Calls and inheritance are traced for Python only; other languages stop at imports or at classes and functions.
- Call edges are resolved without type inference: same-file calls, `self.method()` and functions from imported files. Inherited methods and `obj.method()` are missed.
- Skips `venv`, `node_modules`, `migrations`, tests, lockfiles, minified files and files over 200 KB, and indexes at most 300 files (bigger repos let you pick a folder).
- The indexing queue and the short rate limits live in process memory, so run one backend worker.

## 💬 Feedback

This is a working prototype and I'm looking for testers. If something was confusing, slow, broken, or you wish it read something it doesn't yet, [open an issue](https://github.com/malemanape/ariadne/issues) or leave a comment on my post.

## 📄 License

[MIT](LICENSE). Use it, fork it, learn from it.

## 📚 More

- [`CHANGELOG.md`](CHANGELOG.md): what changed in each version.
- [`docs/plan.md`](docs/plan.md): the plan and build order · [`docs/progress.md`](docs/progress.md): the build log.
- [`docs/design/`](docs/design/): the visual spec, mockups and the pixel 3D design notes.

<p align="center"><sub>Built by <a href="https://github.com/malemanape">El. Steven D. Cruz</a> · Saint Louis University, Baguio</sub></p>
