# Ariadne — Build Plan

> Follow the thread through any codebase.

## Goal
Help developers understand an unfamiliar codebase in minutes instead of hours: paste a GitHub repo URL, explore it as an interactive graph, and ask questions whose answers light up "the thread" (the path through the code).

**Core design rule:** the graph (nodes/edges) is built by tree-sitter parsing, never by the LLM. The LLM only summarizes and answers.

## Stack
- **Backend:** Python 3.12, FastAPI, `uv`, Pydantic, `pydantic-settings`, httpx, `tree-sitter` + `tree-sitter-language-pack`
- **Database:** Supabase Postgres + `pgvector` (tables: `repos`, `nodes`, `edges`)
- **Frontend:** React + Vite + TypeScript, Tailwind, React Flow (`@xyflow/react`) + dagre
- **AI:** all LLM calls through `backend/app/llm.py::ask_llm()`, all embeddings through `backend/app/embeddings.py::embed()`. Free tiers during development (Gemini / Groq / Ollama).
- **Progress:** Server-Sent Events · **Deploy:** Vercel (frontend) + Render/Railway (backend)
- **Dev OS:** Windows, PowerShell

## How to work
One task per Claude Code session. Plan first, check the **Done when** line, commit, then move on. Don't start the next task until the current one's "Done when" is true.

---

## Phase 0 — Setup
### 0.1 Scaffold the repo
- `backend/`: `uv init` (Python 3.12), FastAPI app in `backend/app/main.py` with `GET /health`
- `frontend/`: Vite + React + TypeScript, Tailwind
- Root: `.gitignore` (Python, Node, `.env`), `.env.example`
- **Done when:** both dev servers run and `GET /health` returns `{"status": "ok"}`

### 0.2 Config
- `backend/app/config.py` with `pydantic-settings` reading `.env`: LLM provider/model/keys, Supabase URL/key, optional GitHub token
- **Done when:** the app starts, and fails with a clear message if a required setting is missing

### 0.3 CI pipeline
- `.github/workflows/ci.yml` runs on push and pull_request, with no secrets (tests mock everything)
- Backend job (`backend/`): set up uv → `uv sync` → `ruff check` → `uv run pytest`; `ruff` is a dev dependency
- Frontend job (`frontend/`): `npm ci` → `npm run lint` → `npm run build`
- **Done when:** the workflow file passes locally-runnable checks

## Phase 1 — RAG over a repo (text answers)
### 1.1 AI abstractions
- `llm.py` → `ask_llm(prompt, system)`; `embeddings.py` → `embed(texts: list[str])` (batched)
- Free provider first. Lock in the embedding dimension here — the DB depends on it.
- **Done when:** a small script gets an answer and a vector back

### 1.2 GitHub fetcher (`github.py`)
- Parse `owner/repo` from URL, get default branch + file tree, download `.py` files only
- Skip `venv`, `.venv`, `node_modules`, `__pycache__`, `migrations`, files > ~200 KB; cap ~300 files
- **Done when:** tests pass (HTTP mocked) and a real small repo returns its file list

### 1.3 Parser (`parser.py`)
- tree-sitter extracts file, class and function nodes: name, path, start/end line, code, imports
- **Done when:** tests on fixture Python files return the expected nodes

### 1.4 Database
- `backend/migrations/001_init.sql`: enable `pgvector`; tables `repos`, `nodes` (with `embedding vector(N)`), `edges`; `match_nodes()` similarity function
- `db.py` insert/query helpers
- **Done when:** migration runs on Supabase and helpers can insert and read a node

### 1.5 Indexing pipeline (`indexer.py`)
- fetch → parse → embed (batched) → store; repo status `pending → indexing → ready | failed`
- `POST /repos {url}` starts indexing in the background; `GET /repos/{id}` returns status
- **Done when:** indexing a small real repo ends in `ready` with nodes in the DB

### 1.6 Ask endpoint (`retrieval.py`)
- `POST /repos/{id}/ask {question}`: embed question → top-k similar nodes → prompt with code + `file:line` refs → `ask_llm`
- Returns `{answer, sources: [{node_id, file_path, start_line}]}`
- **Done when:** "How does X work?" on a known repo gives a correct answer with correct sources

### 1.7 Minimal UI
- Repo URL input, indexing status, chat box, answers with clickable sources
- **Milestone:** end-to-end RAG demo → tag `v0.1`

## Phase 2 — Graph view
- **2.1 Edges:** resolve `import` statements to files (`imports`), plus `contains` (file → class → function)
- **2.2 Graph API:** `GET /repos/{id}/graph?level=file` → `{nodes, edges}` plain JSON
- **2.3 Graph UI:** React Flow + dagre, left-to-right, file level first
- **2.4 Side panel:** click node → path, lines, code snippet, imports / imported by
- **Milestone:** tag `v0.2`

## Phase 3 — The thread
- **3.1** Retrieval expands 1 hop through `edges`
- **3.2** Answer `node_ids` light up as a numbered path; everything else dims
- **3.3** Function-level call edges + Files / Functions zoom toggle
- **3.4** SSE progress: Fetching → Parsing → Embedding → Ready
- **Milestone:** tag `v0.3`

## Phase 4 — Ship it
- ✅ Cached node summaries (lazy, on first open); example repo buttons on the landing page
- ✅ Rate limiting, answer caching
- ✅ README with architecture and "why AST, not LLM"
- ⏸ **Postponed (local-only for now):** deploy (Vercel + Render/Railway + Supabase), bring-your-own-key, README GIF
- **Milestone:** tag `v1.0` (local)

## Phase 5 — New features
- ✅ **5.1 Animate the thread:** play an answer's thread step by step (step 1, its edge, step 2, …) with play / pause / step controls, in the accent color; respect `prefers-reduced-motion`.
  **Done when:** an answer's thread can be played and stepped through, and with reduced motion it shows all steps at once.
- ✅ **5.2 Blast radius:** pick a node to highlight what "may be affected": follow reverse edges (`imported by`, `called by`) a few hops out. The LLM explains, from the code, why each may be affected; the set itself comes from the parsed edges.
  **Done when:** selecting `want_bytes` in itsdangerous highlights its callers and their importers, each with a one-line reason.
- ✅ **5.3 Guided tour:** an ordered walk through a repo's key nodes (entry points, then the most-connected files), with an LLM-written blurb per stop; reuses the thread UI.
  **Done when:** a fresh repo offers "Take the tour" and walks 5–8 stops with next / back.
- ✅ **5.4 Git hotspots:** color nodes by recent change frequency (commits per file from the GitHub API) to show where work and risk concentrate.
  **Done when:** a hotspot toggle shades files by commit count over a recent window, with a legend.
- ✅ **5.5 Framework-specific parsing:** tree-sitter rules for common frameworks (FastAPI / Flask routes, Django URLconf → view) that add route nodes and edges, still parse-only.
  **Done when:** a FastAPI repo shows `GET /path` route nodes linked to their handler functions.

## Phase 6 — Every repo gets a city (languages and docs)
Today only `.py` files are fetched, so a docs-only or skills repo indexes nothing. Same rule as always: structure comes from parsing, never the LLM.
- ✅ **6.1 Plain files:** fetch any text file (extension allow-list, size cap); chunk by size and embed; node kind `file` with its language. No floors, no edges.
  **Done when:** a markdown-only repo indexes, shows its files, and answers questions about them.
  Long files become `chunk` nodes (`migrations/005_chunks.sql`); the language comes from `app/languages.py`, not a column.
- ✅ **6.2 One spec per language:** refactor `parser.py` so each language is a spec (definitions, calls, imports, resolver). No behaviour change.
  **Done when:** all Python tests pass unchanged.
  Specs live in `backend/app/lang/` (`base.py`: `Node`, `LanguageSpec`; `python.py`; `__init__.py`: `spec_for`).
- ✅ **6.3 Markdown:** headings become `section` nodes (top level = floors, nested = rooms); `[text](x.md)` links become `links` edges, images `embeds`, backtick mentions of known paths or symbols `mentions`. Chunk by section.
  **Done when:** a docs repo shows sections and link edges, and answers cite sections.
  Needs `migrations/006_markdown.sql`. A line scanner (ATX + setext headings, frontmatter and fences skipped); reference-style links and HTML tags are missed.
- ✅ **6.4 Skills:** `SKILL.md` frontmatter becomes a `skill` node (name, description); files in its folder get `uses` edges.
  **Done when:** a skills repo shows one compound per skill with its description on hover.
  Needs `migrations/007_skills.sql`. In 2D a skill is a node leading its cluster of `uses` edges; the walled compound comes with 7.3.
- ✅ **6.5 Many languages at once:** classes and functions for every grammar that ships a tags query (tree-sitter-language-pack).
  **Done when:** a JS repo and a Go repo show their classes and functions.
  `app/lang/generic.py` uses the pack's tree-sitter structure extraction (grammars download on first use; a grammar that won't load leaves the file plain). Checked on `rs/xid` and `lukeed/clsx`.
- ✅ **6.6 Imports, one language at a time:** JS/TS, then Java, Go, Rust, C/C++. Each its own small resolver with tests.
  **Done when:** each language's sample repo shows correct import edges.
  `app/lang/imports.py`; checked on ky (TS), javapoet, chi, anyhow, cJSON. Its gaps (Java same-package references, a Go module's root package, TS path aliases) were closed in 11.1.
- ✅ **6.7 Other shapes:** config files (`.yaml`, `.json`, `.toml`: top-level keys), notebooks (cells as floors), binaries as sealed markers.

## Phase 7 — The archipelago (3D)
Design: `docs/design/pixel-3d.md` and the Claude Design canvas "Ariadne smooth pixel 3D".
- ✅ **7.1 Smooth pixel style:** the pixel pass (palette, Bayer dither, depth outlines; pixel size 2; screen scaling), smooth builders replace `voxels.ts`, one fixed pixel size (1.5 CSS px; the earlier 1–4 control was removed).
- ✅ **7.2 Moods per mode:** golden hour (map, tour, thread), night (hotspots), dusk (blast radius).
- ✅ **7.3 Islands:** folders are islands; subfolders are islands up to 2 levels deep, deeper ones are walled districts; single-child folder chains collapse into one island (`src/main/java/com/acme`); the front-door file (`__init__.py`, `index.js`, `README.md`) is the island's centre; zoomed out, islands become labelled shapes.
- ✅ **7.4 Bridges and roads:** imports within a folder are roads; imports across folders are bridges, sturdier with more imports (rope 1, wood 2–9, stone 10+).
- ✅ **7.5 Building types:** keep (code), library (docs), library with banner (skill), workshop (config), house (other text), crate (binary), ferry dock (submodule).
- ✅ **7.6 Interiors:** cutaways that show structure, not just decoration. Each interior has a key that says what every detail means.
  - Keep (code): floors = classes, desks = functions; gold staircases = inheritance (parent floor to child floor); white strings between desks = calls; curtains = private functions (`_name`); a banner and rug in each class's colour; windows show the current mood's sky.
  - Library (docs): floors = headings, tables = sections, doorways = links; locked chests = code blocks; framed paintings = embedded images; banners, rugs and windows as in keeps.
  **Done when:** inside `signer.py`, the stairs from `SigningAlgorithm` to `NoneAlgorithm` and `HMACAlgorithm` and the call strings from `Signer.unsign` are visible and named in the key.
- ✅ **7.7 Characters:** Ariadne (shrinking yarn ball, lantern, reactions), the Minotaur (blast origin, double axe), Daedalus (builds the city while indexing), critters (birds, fireflies).
- ✅ **7.8 Motion:** flow beads along the thread (caller to callee), arrival pulse, blast ring wave, hotspots that breathe; reduced motion turns all of it into steady highlights.

- ✅ **B.1 Shared look (Stage B, before 7.9):** the spec palette and its four fonts, panel / button / field / label styles, applied to every existing view; a top bar with the wordmark and repo chip (the 2D/3D toggle moves there in 7.16).
  **Done when:** no grey or oklch colours are left, every text/background pair the UI uses passes 4.5:1 (`theme.test.ts`), and index → ask → play the thread → tour → blast radius still works.
- ✅ **7.9 First screens:** start (paste a link; Daedalus waits on an empty island; example repos), indexing (Daedalus raises the city: keeps rise in scaffolding as files are parsed; steps fetch, parse, embed, link with a file count), problems (not found, private, too big, nothing readable), each with one clear sentence and a way forward.
  **Done when:** a new user can go from an empty page to the archipelago without reading any docs.
  Stage B uses the renders in `docs/design/screens/` as static backdrops; the live scenes (Daedalus building) come with 7.1 and 7.7. "Explore the city so far" waits for partial graphs during indexing.
- ✅ **7.10 Moving between levels:** archipelago, then an island (the camera glides to its plaza), then inside a building (the walls fade in place, then the camera zooms in), with "Back" at every level and the 2D graph one click away.
- ✅ **7.11 Modes across islands:** the thread crosses bridges (the bridge glows while Ariadne is on it), blast rings spread over bridges into other folders, hotspots light whole islands at night.
- ✅ **7.12 Hover and click:** a hover card (name, one-line summary, line count, "Open code"); clicking opens a code panel beside the scene with the cited lines highlighted; folder names as banners on the islands.
  Stage B: the hover card and code panel are in the 2D graph; the 3D card and the island banners come with the Phase 7 scene (7.1, 7.3).
- ✅ **7.13 Small interior details:** beads showing which way a call goes, scrolls for docstrings, brass plaques for decorators, a workbench for `__init__`.
- ✅ **7.14 List view:** the same structure as a plain list (folders, files, classes, functions, with calls and inheritance written out) for screen readers, reduced motion, or a quick read.

- ✅ **7.15 Routes as gates:** each route is a gate on its island's rim with a banner (method and path, coloured by method) and a road to its handler's keep; requests come from outside the city.
  **Done when:** the FastAPI template shows `GET /items/{id}` as a gate with a road to `read_item` in `items.py`.
- ✅ **7.16 The 2D view matches:** the React Flow graph uses the same palette, Space Grotesk labels, the orange thread, the hover card and the code panel; the top bar's 2D/3D toggle keeps your place.
  **Done when:** switching 2D and 3D mid-answer keeps the same step selected.
  The pixel size is fixed (spec: The pixel look).

## Phase 8 — Finish and verify (Stage E)
- ✅ **8.1 Other repo types:** a docs-only repo, a skills repo, a JS/TS repo and a Java repo each index, show their islands and buildings, and answer a question (checked by hand, Dec 20).
- ✅ **8.2 Big repo:** a repo near the 300-file cap stays usable (checked by hand, Dec 20).
- ✅ **8.3 Smaller first load:** the 2D and 3D views load on demand; the first load dropped from 1.3 MB to about 290 kB.
- ✅ **8.4 Feedback while working:** one `Busy` note ("Opening the city…", "Thinking about your question…") for every wait; the 3D overlay is painted before the city build freezes the page.
- ✅ **8.5 Accessibility and simplicity pass:** a UX review against Nielsen's heuristics and WCAG 2.2 AA, then: a one-row top bar with a Menu, "Legend" instead of a second "Key", clearer labels (Simple view, Present, Only the thread, How to move), fewer 3D overlays, merged thread badges, starter questions, Try again on errors, a phone layout.
- ✅ **8.6 README:** current screenshots and a GIF of the thread.

## Phase 9 — Answer quality (Stage F)
- ✅ **9.1 Streaming answers:** `POST /repos/{id}/ask` with `Accept: text/event-stream` sends the answer as Server-Sent Events while the model writes it (`delta`, then `done` with the sources and thread, or `error`); `llm.py::stream_llm()` streams from Gemini, Groq and Ollama. Rate limits, quotas, the BYO key and the answer cache run before the first byte, as for JSON; a broken-off answer isn't cached. The UI shows the text as it arrives, draws the thread at `done`, says "Answer ready" once, and falls back to plain JSON if the stream gives nothing.
  **Done when:** an answer's first words appear before it's finished, and the thread lights up when it is.

- ✅ **9.2 Evaluation harness:** `uv run python -m scripts.eval` (from `backend/`), read-only on the database. 20 to 30 questions each for itsdangerous, `full-stack-fastapi-template` and one docs repo (`the-art-of-command-line`), kept in the repo, each with the nodes (path and name) a good answer must cite; mix exact names, "how does X work" and "where is X used". It scores retrieval (recall@8 and MRR; embeddings only, cached in a gitignored file so a re-run is free) and, with `--answers N`, citations on N questions through the LLM. Runs are saved as small JSON files so two can be compared (`--compare`). Before writing questions, check that the expected nodes exist in the real source.
  **Done when:** it runs in one command, its own logic is tested without a network, and the baseline scores are in the README with the date, the model and the number of questions.
  Baseline (24 Dec 2026, `backend/evals/runs/2026-12-24T010545.json`): recall@8 0.789, MRR 0.642, in the prompt 0.845 over 51 questions; cited 0.850 over 10 answers. The docs repo's 25 questions wait for a re-index: its copy in the database has no sections.
- ✅ **9.3 Hybrid search:** keyword search next to the vector search, the two lists merged (reciprocal rank fusion), so exact names like `want_bytes` are always found. Prefer PostgREST filters that need no migration.
  **Done when:** 9.2 shows a measured gain on the same questions, or it is dropped and the numbers are written down here.
  Gain (24 Dec 2026, `backend/evals/runs/2026-12-24T011308.json`, same 51 questions): recall@8 0.789 → 0.922, MRR 0.642 → 0.749, in the prompt 0.845 → 0.938; "where is X used" recall 0.481 → 1.000. No question scored lower on these three. Cited 0.850 → 0.900 over the same 10 questions. No migration.
- ✅ **9.4 Smarter graph retrieval:** the 1-hop expansion picks by edge type (callers, callees, parent class, inherits) and keeps what fits the question.
  **Done when:** as 9.3: a measured gain, or dropped with its numbers.
  Gain, a small one (24 Dec 2026, `backend/evals/runs/2026-12-24T013255.json`, same 51 questions): in the prompt 0.938 → 0.961, "how does X work" 0.856 → 0.909; two questions better, none lower. Recall@8 (0.922) and MRR (0.749) can't change, as only the neighbours do. Cited stayed 0.900 over the same 10 questions. Dropped: counting a neighbour double when it is also similar to the question (0.954, less than edge types alone). No migration.
- ✅ **9.5 Ask about what you're looking at:** the ask box sends the current view (selected file, class or function, or the current thread step); retrieval always includes that node and its neighbours; a chip says what "this" is ("Asking about: class Signer · signer.py") and can be removed. The answer cache key includes it.
  **Done when:** with `Signer` in `signer.py` selected, "what does this do?" retrieves `Signer` first, and the chip is there and removable by keyboard.
  Checked (24 Dec 2026, `backend/evals/runs/2026-12-24T013844.json` before, `2026-12-24T013932.json` after): on the indexed itsdangerous, `Signer` went from 4th to 1st. Over five "this" questions: recall@8 0.267 → 0.800, MRR 0.090 → 0.667, in the prompt 0.267 → 1.000. The other 51 questions score the same as in 9.4. No migration.
- ✅ **9.6 Cost and speed panel:** tokens, cache hits and time per step of each answer (embedding, search, first words, total), logged on the server and shown in a small panel off by default (`?dev=1`). Never a key or a question in the log.
  **Done when:** an answer shows its timings and tokens with `?dev=1`, and nothing shows without it.
  Checked (24 Dec 2026) by tests with a mocked backend and LLM; not yet with a real answer in a browser. No migration.

## Phase 10 — Show it (Stage G)
- ✅ **10.1 Live demo:** ariadne-dun.vercel.app, backend on Render, example cities ready to open.
- ✅ **10.2 Re-index only what changed:** "Refresh" compares the repo's current commit with the one indexed (GitHub's tree gives a hash per file), re-embeds changed files only, and rebuilds the edges. A failed refresh leaves the old city working. It has the same limits and key rules as indexing.
  Needs `migrations/012_refresh.sql`; until it is run, the app doesn't offer Refresh.
  **Done when:** a test shows that changing 1 file of 10 embeds only that file's nodes, and that deleted files go.
- ✅ **10.3 Export a thread:** as a PNG (title, repo, question, numbered steps), and as a short WebM clip of Ariadne walking it where the browser can record a canvas. Made in the browser; nothing is uploaded.
  **Done when:** both download from a finished answer, and the clip button is hidden where recording isn't supported.
  Checked (24 Dec 2026) by tests with a stand-in canvas and recorder; not yet in a real browser. No migration.
- ✅ **10.4 Shareable links:** `/r/<owner>/<repo>` opens that city, with `?ask=…` filling in the question. An answer that is already cached shows at once; otherwise the visitor presses Ask, so a link can't spend anyone's allowance. A Copy link button; Back and Forward work; Vercel serves these paths.
  **Done when:** a link to an example with a question opens in a fresh browser with the question ready.
  Checked (24 Dec 2026) by tests with a mocked backend; not yet in a real browser or on Vercel. No migration.

## Phase 11 — Bigger features (Stage H)
Each on its own branch, with a mockup or screenshot in `docs/design/` when it adds a screen.
- ✅ **11.1 Language gaps:** Java same-package references, a Go module's root package (`go.mod`), TypeScript path aliases (`tsconfig.json`).
  **Done when:** each has a resolver test on a small sample that fails without it.
  Checked (24 Dec 2026) by tests on small samples; not yet on a real repo. No migration; cities built before need a rebuild to show the new links.
- ✅ **11.2 More framework routes:** Express, Spring and Django URLconf as gates, like FastAPI and Flask.
  **Done when:** each framework's sample shows its routes with an edge to the right handler.
  Checked (24 Dec 2026) by tests on a small sample of each; not yet on a real repo or on screen. No migration; cities built before need a rebuild to show the new gates.
- ✅ **11.3 MCP server:** `uv run python -m app.mcp_server` (stdio, runs locally with the owner's `.env`): tools to list repos, search, read a node, get the callers and callees, and the blast radius. Read-only and no LLM calls: the calling agent does the thinking. The `mcp` Python package is the one new dependency this plan allows.
  **Done when:** a test calls every tool through the MCP client in memory, and the README shows how to add it to Claude Code.
  Checked (24 Dec 2026) by tests with a mocked database, and it starts over stdio; not yet in Claude Code or on the real database. No migration.
- ✅ **11.4 Explain this PR:** paste a pull request link of an indexed repo: its changed files light up with their blast radius, and a thread runs through the change. The files and lines come from the GitHub API and the graph; one LLM call explains.
  **Done when:** a mocked PR lights up the right nodes, also when it adds or deletes files.
  Checked (24 Dec 2026) by tests with a mocked GitHub, database and LLM; not yet with a real pull request or in a browser. No migration.
- ✅ **11.5 Compare two versions:** pick two commits or branches of an indexed repo: buildings added, removed or changed. Structure only: no embeddings, no LLM.
  **Done when:** two fixture trees give the right three lists, and the view shows them with more than colour.
  Checked (24 Dec 2026) by tests with a mocked GitHub; not yet with a real repo or in a browser. No migration.

## Phase 12 — Design touches
Small, with reduced motion respected, and none may slow the 3D view.
- ✅ **12.1 Faded past threads:** earlier questions leave dim strands on the ground.
  Checked (24 Dec 2026) by tests: all strands together are one draw call in the 300-file repo. Not yet seen in a browser.
- ✅ **12.2 Sky changes between modes:** Hotspots fades the sunset to night, Blast radius turns the sun red, over about a second.
  Checked (24 Dec 2026) by tests, the draw-call test included. Not yet seen in a browser.
- ✅ **12.3 Ariadne reacts:** she looks up when a keep lights, steps back as a blast spreads, and waves when indexing finishes.
  Checked (24 Dec 2026) by tests, the draw-call test included. Not yet seen in a browser.
- ✅ **12.4 Drawbridge** on the entry keep (`__init__.py`, `index.js`), and **Ariadne's portrait** in the ask panel header, holding the thread.
  Checked (24 Dec 2026) by tests, the draw-call test included. Not yet seen in a browser.
  **Done when (each):** a test covers its logic, and the draw-call test of a big repo still passes.

## Later
Hover-to-focus, search.

## Cost rules
1. LLM and embeddings are swappable (one function each)
2. Develop on free tiers
3. Protect the live demo: pre-indexed repos, caching, rate limiting, BYO key
4. Set a monthly spending limit on any paid API
5. v1 indexes small/medium repos only; skip junk files; re-embed only changed files
