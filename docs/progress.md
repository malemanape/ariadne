# Progress

## Summary (2026-12-10, third run): route prefixes, robustness, 3D view in the app

| Branch | Based on | What |
|---|---|---|
| `feat/route-prefixes` | `docs/readme-showcase` | Same-file `APIRouter(prefix=...)` / Blueprint `url_prefix` applied to route paths (checked on the FastAPI template: `GET /items/{id}`) |
| `feat/indexing-robustness` | `feat/route-prefixes` | Repo files download 8 at a time (microblog: 24 files in ~1 s); graph queries page past Supabase's 1,000-row cap |
| `feat/graph-3d` | `feat/indexing-robustness` | `GET /repos/{id}/map`; `three` added; `src/three/voxels.ts` + `scene.ts` (keeps, platforms, imports, Ariadne, inside view, yarn, hotspot windows, pulse); `Graph3D.tsx`; 2D / 3D toggle |

### Needs you
- **Run `npm install` in `frontend/`** once: `three` and `@types/three` were added to package.json and the lockfile only.
- Then try: index a repo, press **3D**, toggle **Hotspots**, take the tour (Ariadne walks it), click a keep to step inside, "Show what may be affected" from the side panel.

### Checks
- Backend: 113 tests pass, ruff clean. Frontend: typecheck, oxlint, build pass with `three` installed; the 3D view was driven in a headless browser (city with hotspots, tour walking, inside view, blast radius) with no console errors.

### Known limits (3D)
- Big repos: every keep is real geometry (no instancing), so hundreds of files will be slow; fine for the small/medium repos v1 targets.
- Keeps show up to 7 floors; a file with more classes is capped at 7 (the inside view shows all of them).
- Thread steps light the step's file; walking into the exact room is prototyped in `docs/design/` but not in the app yet.

## Summary (2026-12-10, second run): graph polish, 5.5 routes, detailed pixel 3D

| Branch | Based on | What |
|---|---|---|
| `fix/graph-polish` | `feat/git-hotspots` | Edges leave nodes on the right and arrive on the left (matches the layout); the graph pans to the current tour / thread step and fits a blast radius; hotspot shades read out to screen readers |
| `feat/routes` | `fix/graph-polish` | 5.5: parser reads FastAPI / Flask route decorators; `route` nodes ("GET /users") with `handles` edges to their handler (migration `004_routes.sql`, indexing still works without it); function graph and blast radius include routes; UI method chips |
| `design/pixel-3d` | `main` | Detailed voxel keeps (floors, windows, doors, battlements, banners, a spire for the entry point), torch-lit checkered platforms with name plaques, lit windows for recent commits, and a voxel Ariadne who walks the thread |

### Checks
- Backend: 107 tests pass, `ruff check` clean. Routes checked on real repos: fastapi/full-stack-fastapi-template and miguelgrinberg/microblog (35 routes, all linked to handlers).
- Frontend: typecheck, oxlint and build pass; the function view with routes, the tour panning and the hotspot legend were checked in a headless browser with sample data.

### Needs you
- Run `backend/migrations/004_routes.sql` in Supabase, then re-index a repo (delete its `repos` row) to get routes.
- Router prefixes are applied when the router is created in the same file (`feat/route-prefixes`); prefixes added elsewhere (`app.include_router(r, prefix=...)`, `register_blueprint(bp, url_prefix=...)`) are not.

## Summary (2026-12-10): 5.2 → 5.4, plus a pixel 3D design exploration

Built while the user was away, as small conventional commits on three stacked branches plus one design branch. Nothing is pushed.

| Branch | Based on | What |
|---|---|---|
| `feat/blast-radius` | `main` | 5.2: `impact.py` (edges walked backwards, max 3 hops / 50 nodes), `GET /nodes/{id}/impact` (+ `?explain=true`, one LLM call, rate-limited like /ask), amber highlight on the graph, side-panel section with "Explain why" |
| `feat/guided-tour` | `feat/blast-radius` | 5.3: `tour.py` (entry points, then most-imported files, in import order; skips docs/setup), `GET /tour` (one LLM call for blurbs, cached in memory), tour card driving the graph like a thread |
| `feat/git-hotspots` | `feat/guided-tour` | 5.4: `github.recent_changes` (latest 30 commits, ~31 GitHub API calls, cached in memory), `GET /hotspots`, Hotspots toggle with a violet ramp and legend |
| `design/pixel-3d` | `main` | Design note + standalone three.js prototype + screenshots in `docs/design/` (not wired into the app) |

### Checks
- Backend: 103 tests pass, `ruff check` clean.
- Frontend: typecheck, oxlint and `vite build` pass.
- UI: the built app was driven in a headless browser against sample API data (itsdangerous-shaped): hotspots shading, blast radius + explanations, and the tour all render with no console errors.
- Live: blast radius on the real itsdangerous source (parsed offline) reaches 35 nodes from `want_bytes`; tour picks `__init__ → exc → encoding → serializer → signer → timed`; hotspots read real commits from GitHub. Supabase and Gemini were not reachable from the build machine, so nothing was checked end to end against your database.

### Known limits
- Tours and hotspots are cached in process memory (lost on restart), like the answer cache.
- Hotspots count the latest 30 commits, not a date window: quiet repos still show something, but "recent" may mean months.
- The blast radius root node can sit behind the side panel; the highlight is still there when you close the panel.
- Graph edges attach at the top/bottom of nodes even though the layout runs left to right (pre-existing).

## Summary (2026-12-07): tasks 2.3 → 4d

**Status:** every task in the run is built, its checks pass, and each one is in its own open PR: 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 4a (summaries), 4b (examples), 4c (rate limits + cache) and 4d (README). No test kept failing, and Gemini sent no 429s or 503s during live checks. **Nothing is merged.** Two features need a migration before they work fully, and none of the UI has been looked at in a browser yet (see "What needs you").

Deploy and bring-your-own-key were skipped, as asked. CLAUDE.md "Current task" now points at them.

### What was built
- **2.3 Graph UI:** the file graph comes from `GET /graph`, is drawn with React Flow and laid out left to right by dagre, and sits beside the chat. `api()` moved to `frontend/src/api.ts`.
- **2.4 Side panel:** `GET /repos/{id}/nodes/{node_id}` returns the node's code plus `out` / `in` links, fetched in one PostgREST query that joins both ends of each edge. Clicking a graph node opens the panel, and clicking a link in the panel selects that node.
- **3.1 One hop:** after the top 8 similarity hits, retrieval adds up to 6 neighbours through edges of any kind, ranked by how many hits they touch. Neighbour code is cut to 1,500 chars.
- **3.2 The thread:** the LLM cites excerpts as `[n]` in the order the code runs. `/ask` renumbers the citations in first-cited order and returns them as `node_ids`, with `sources` in the same order. On the graph, the thread nodes get numbered badges in the single accent color (`--color-thread`), the edges between steps are drawn in it, and everything else is dimmed. The `[n]` markers in the answer use the same badges, and each answer has a Show/Hide thread toggle.
- **3.3 Call graph:** the parser records each function's calls, and `build_edges` resolves them to `calls` edges: same-file functions, `self.`/`cls.` methods, and functions from imported files. `GET /graph?level=function` serves them, and the graph has a Files / Functions toggle. This needs **migration 002**. Without it, indexing still ends `ready` but skips the call edges.
- **3.4 SSE progress:** the indexer keeps a live stage per repo in memory. `GET /repos/{id}/events` streams it and falls back to the DB status when the stage isn't in memory. The UI follows it with `EventSource` and shows Fetching → Parsing → Embedding (n/total) → Ready.
- **4a Summaries:** `GET /nodes/{id}/summary` asks the LLM the first time a node is opened and caches the result in `nodes.summary`, which needs **migration 003**. Without that column it still summarizes but caches nothing. Nothing is summarized at index time.
- **4b Landing:** a pitch line plus "Try:" buttons for `pallets/itsdangerous`, `pallets/markupsafe` and `pallets-eco/blinker` (each under 100 nodes) that fill in the URL box.
- **4c Limits and cache:** per-IP sliding windows allow 5 *new* indexes per hour and 6 questions per minute, then return 429 with `Retry-After`. Identical questions (same repo, same text ignoring case and spacing) are answered from an in-memory cache, which skips both the LLM and the rate limit.
- **4d README:** covers the pitch, the "AST, not LLM" rule and why, an architecture sketch with a module map, how to run it locally, and the limits.

### Live checks (backend on :8000, real Supabase and Gemini, itsdangerous already indexed)
| Task | Result |
|---|---|
| 2.3 | **Passed (API).** `/graph` returned 9 file nodes and 21 import edges. Not looked at in a browser. |
| 2.4 | **Passed (API).** `signer.py` imports `encoding.py` and `exc.py`, and is imported by `serializer.py`, `__init__.py` and `timed.py`. |
| 3.1 | **Passed.** "How does signing work?" retrieved 8 hits plus 6 neighbours (`encoding.py`, `exc.py`, `serializer.py` and others), and the answer cites the right `signer.py` lines. |
| 3.2 | **Passed.** "How does URLSafeTimedSerializer.loads verify a token?" gave a 5-step thread, `url_safe.py:79 → timed.py:170 → timed.py:185 → timed.py:1 → url_safe.py:1`, with the answer's markers renumbered to match. |
| 3.3 | **Partly done.** Offline on the real source, 61 functions produced 50 `calls` edges (e.g. `Signer.sign → get_signature → derive_key`). Live, the DB **rejected** call edges with check violation 23514 because migration 002 isn't applied. Indexing still finished `ready`, as designed. |
| 3.4 | **Passed.** Indexing `pallets/markupsafe` streamed `fetching` → `embedding 0/69` → `ready`. Parsing finished between two 0.5 s polls, so no event was sent for it. |
| 4a | **Partly done.** The `signer.py` summary came back in 2 s and was accurate. A second request regenerated it instead of reading the cache, because migration 003 isn't applied. |
| 4b | **Passed (data).** All three example repos fetch from GitHub. Blinker has moved to `pallets-eco`, and `pallets/click` was dropped because it has 743 nodes. |
| 4c | **Passed.** A question took 3.17 s; the same question with different case and spacing took 0.10 s. I didn't trigger a 429 live, to save quota; the tests cover it. |

### Open PRs: merge in this order
Each one is stacked on the one before it, so merge from the top down. After each merge, the next PR's diff shrinks to its own task.
1. #13 `feat/graph-ui`: 2.3
2. #14 `feat/side-panel`: 2.4, plus a fix commit for mangled UTF-8 in `App.tsx`
3. #15 `feat/retrieval-hop`: 3.1. It contains a merge of #14's fix, because force-pushing a rebase was blocked.
4. #16 `feat/thread`: 3.2
5. #17 `feat/call-graph`: 3.3, with `migrations/002_call_edges.sql`
6. #18 `feat/sse-progress`: 3.4
7. #19 `feat/node-summaries`: 4a, with `migrations/003_node_summaries.sql`
8. #20 `feat/landing-examples`: 4b
9. #21 `feat/rate-limit-cache`: 4c
10. #22 `docs/readme`: 4d, plus this summary and the CLAUDE.md update

### What needs you
1. **Run the two migrations** in Supabase → SQL Editor: `backend/migrations/002_call_edges.sql`, then `003_node_summaries.sql`.
2. **Re-index itsdangerous and markupsafe to get call edges.** The API won't re-index a repo that is already `ready`, so delete their `repos` rows in Supabase (nodes and edges are deleted with them) and index them again.
3. **Look at the UI in a browser.** I checked every API path live, but I haven't seen the graph, the side panel, the thread highlight, the toggle or the stepper rendered. The unchecked boxes in each PR's test plan list what to click.
4. Review and merge the PRs in the order above.
5. Before deploying: rate limits key on `request.client.host`, which is the proxy's IP behind Render or Railway, so `X-Forwarded-For` needs handling. Also, `/summary` has no rate limit; it costs one LLM call per node until migration 003 is applied, and nothing after that.

### Try each feature locally
```powershell
cd backend; uv run fastapi dev app/main.py     # API on http://127.0.0.1:8000
cd frontend; npm run dev                       # UI on http://localhost:5173
```
- **Landing (4b) and progress (3.4):** click `pallets-eco/blinker`, then **Index**, and watch Fetching → Parsing → Embedding (n/36) → Ready.
- **Graph (2.3):** once it's ready, the file graph appears on the left, laid out left to right. You can pan, zoom and fit it.
- **Side panel (2.4) and summary (4a):** click a node to see its path, lines, summary, code and imports / imported by. Click an import to jump to that node.
- **Call graph (3.3):** switch the toggle to **Functions**. This needs migration 002 and a re-index; until then a hint says "No call edges stored".
- **Thread (3.1 and 3.2):** on itsdangerous, ask "How does URLSafeTimedSerializer.loads verify a token?" The numbered steps light up in the accent color and the rest dims. Use Hide/Show thread on each answer, and click a source to open it in the panel.
- **Cache and limits (4c):** ask the same question again and it returns at once. A seventh new question within a minute gets "Too many requests; try again in Ns."

### Known limits (all marked `shortcut:` in code)
- Live progress, the rate limits and the answer cache are kept in process memory, so they assume one backend worker and reset on restart.
- Call resolution does no type inference, so inherited methods and `obj.method()` calls are missed.
- A citation like `[3, 99]`, which mixes a real excerpt number with one that doesn't exist, is left as written rather than renumbered.

### Run log
- `uv` is now on PATH; all checks ran with `uv run`.
- **2.4:** rewriting `App.tsx` with PowerShell `Get-Content`/`Set-Content` corrupted the `…` characters into `â€¦` and added a BOM. I fixed it in a follow-up commit on #14. Force-pushing the rebased #15 was blocked, so I merged #14 into #15 and #16 instead. Since then, files are only edited with the editor tools.
- **3.3:** while indexing `pallets/markupsafe`, the server log didn't show the "Skipped call edges" warning (app-level log lines don't appear in the dev server output). A direct probe confirmed that the DB rejects `calls` (`400 23514`). That probe was refused, so nothing was written.
- The live checks left `pallets/markupsafe` indexed in Supabase (status `ready`, no call edges).

## fix/rate-limit-retrieval (2026-12-06)

Replaces the hand-edited `BATCH_SIZE = 20` and `time.sleep(15)` (never committed) with settings, and stops test files from crowding retrieval.

- **Rate limits:** `EMBEDDING_BATCH_SIZE` (default 100, max 100), `EMBEDDING_BATCH_DELAY` (min seconds between embedding requests, default 0) and `EMBEDDING_MAX_RETRIES` (default 5). On a 429, `embed()` waits for the `Retry-After` header, else Gemini's `retryDelay` from the error body, else 1, 2, 4… s (capped at 60), then retries. Other errors fail at once. Empty values in `.env` now fall back to defaults (`env_ignore_empty`). To get the old behaviour, set `EMBEDDING_BATCH_SIZE=20` and `EMBEDDING_BATCH_DELAY=15` in `.env`.
- **Test files skipped:** `tests/` directories and `test_*.py` files are no longer indexed. itsdangerous goes from 15 files to 9 (`src/itsdangerous/*` plus `docs/conf.py`).

### Left over
- **Not live-checked:** I did not re-index itsdangerous or re-ask about `Signer.sign`. The copy already in Supabase still holds the test nodes, and the API can't re-index a `ready` repo, so delete its `repos` row in Supabase (nodes and edges cascade) and `POST /repos` again.
- `ask_llm` has no 429 retry yet; a rate-limited answer still fails with an error.
- A `Retry-After` given as an HTTP date, rather than seconds, falls back to backoff. The server's wait is not capped, so a long `retryDelay` stalls indexing for that long.
- Still indexed: `test/` (singular) directories, `*_test.py` and `conftest.py`.

## Summary (2026-12-06): tasks 1.5 → 2.2

**Status:** 1.5, 1.6, 1.7, 2.1 and 2.2 are built, tested (50 backend tests pass, `ruff check` clean, frontend lint and build pass) and each is in an open PR. 2.3 and 2.4 (graph UI) are left for you, as asked. **One blocker:** the Supabase project in `.env` has no tables, so every live check that writes to or reads from the DB was skipped (details below).

### What was built
- **1.5 Indexing** (`app/indexer.py`, `app/main.py`): `index_repo` fetches, parses, then embeds and inserts nodes in batches of 100; repo status `indexing → ready | failed` (error text saved). `POST /repos {url}` (202, background task; one row per canonical URL; a `failed` repo is deleted and re-indexed) and `GET /repos/{id}`. `insert_nodes` already made uuid4 ids in Python, so no change was needed there.
- **1.6 Ask** (`app/retrieval.py`): `POST /repos/{id}/ask {question}` → embed → top 8 by `match_nodes` → prompt with numbered `path:start-end` excerpts → `ask_llm`. Returns `{answer, sources: [{node_id, file_path, start_line}]}`; 409 until the repo is ready.
- **1.7 Minimal UI** (`frontend/src/App.tsx`): URL input, status polled every 2 s, chat box once ready, sources as `file:line` links to GitHub. Vite dev proxy `/api` → `127.0.0.1:8000`. No design work.
- **2.1 Edges** (`indexer.build_edges`): `contains` (file → top-level defs, class → methods) and `imports` (file → repo file; relative and absolute imports, `src/` layouts). Stored at index time.
- **2.2 Graph API**: `GET /repos/{id}/graph?level=file` → `{nodes, edges}` with file nodes (no code or embedding) and `imports` edges.

### Live checks
| Task | Result |
|---|---|
| 1.5 index itsdangerous into Supabase | **Failed**: `404 PGRST205 Could not find the table 'public.repos'`. Without the DB: fetch → 15 files, parse → 155 nodes, Gemini embed → 768-dim vectors. |
| 1.6 "How does signing work?" | **Skipped** (nothing indexed). `ask_llm` checked live instead: Gemini `gemini-3.8-flash` answered. No answer or sources to record yet. |
| 1.7 lint, build, real endpoints | **Passed**. Through the Vite proxy: `/api/health` 200, bad URL 400, empty question 422. |
| 2.1 edge counts | **DB skipped**. Same code on the real itsdangerous source: **140 `contains`, 36 `imports`**. |
| 2.2 graph counts | **Skipped**. Expected from the 2.1 run: 15 file nodes, 36 import edges. |

### Open PRs: merge in this order
Each is stacked on the one before, so merge top to bottom (a merge commit, as with #5). After each merge, the next PR's diff shrinks to its own task.
1. #6 `feat/indexer`: 1.5
2. #7 `feat/ask`: 1.6
3. #8 `feat/ui`: 1.7
4. #9 `feat/edges`: 2.1
5. #10 `feat/graph-api`: 2.2, plus this summary and CLAUDE.md "Current task" → 2.3

`feat/database` (1.4) was already merged as #5 on 2026-12-05, so step 3 of the run had nothing to merge.

### What needs you
1. **Run the migration.** In the Supabase project your `.env` points at, open SQL Editor and run `backend/migrations/001_init.sql`. If you ran it on a different project for 1.4, point `SUPABASE_URL` and `SUPABASE_KEY` at that one instead.
2. **Then run the skipped live checks** (from `backend/`, server running):
   ```powershell
   $r = Invoke-RestMethod -Method Post http://127.0.0.1:8000/repos -ContentType 'application/json' -Body '{"url":"https://github.com/pallets/itsdangerous"}'
   Invoke-RestMethod "http://127.0.0.1:8000/repos/$($r.id)"           # repeat until status is ready
   Invoke-RestMethod -Method Post "http://127.0.0.1:8000/repos/$($r.id)/ask" -ContentType 'application/json' -Body '{"question":"How does signing work?"}'
   (Invoke-RestMethod "http://127.0.0.1:8000/repos/$($r.id)/graph").nodes.Count   # expect 15
   ```
   Or ask me to run them and record the results here.
3. Review and merge the PRs in the order above.
4. `uv` isn't on PATH in the shell I ran in; I used `backend\.venv\Scripts\python.exe -m pytest` instead. CI uses `uv` and is unaffected.

### Try 1.7 locally
```powershell
cd backend; uv run fastapi dev app/main.py     # API on http://127.0.0.1:8000
cd frontend; npm run dev                       # UI on http://localhost:5173 (proxies /api to the backend)
```
Paste `https://github.com/pallets/itsdangerous`, wait for `ready`, then ask a question. Needs the migration first.

### Known limits (all marked `shortcut:` in code)
- Embedding text is cut at 8,000 characters; each excerpt in the ask prompt at 4,000.
- `from . import x` gives an edge to the package, not to module `x`; a repo file named like a stdlib module can catch that import.
- Graph queries are one request each, so Supabase's 1,000-row default cap applies.
- The Vite proxy is dev-only; deploying needs a rewrite or an API URL.
- Re-indexing a `ready` repo isn't possible from the API; delete the row in Supabase to redo it.

### Run log
- **1.5 live check FAILED (blocker):** the Supabase project in `.env` has no tables. Every REST call returns `404 PGRST205 "Could not find the table 'public.repos' in the schema cache"`. `backend/migrations/001_init.sql` has not been run on this project. All later live checks that need the DB (1.5, 1.6, 2.1, 2.2) are skipped; code, tests and PRs do not depend on it and went ahead.
  - What did work live, without the DB: `fetch_repo('https://github.com/pallets/itsdangerous')` → branch `main`, 15 files, 155 nodes after parsing; `embed()` on 5 of them → 5 vectors of dim 768 (Gemini).
- **1.6 live check SKIPPED** (depends on 1.5's DB): could not ask "How does signing work?" because nothing is indexed. Checked live instead: `ask_llm` with `LLM_PROVIDER=gemini`, `gemini-3.8-flash` → answered `pong`.
- **1.7 check PASSED:** `npm run lint` (0 issues) and `npm run build` pass. With the backend on :8000 and Vite on its dev server, calls through the Vite `/api` proxy hit the real backend: `GET /api/health` → `{"status":"ok"}`, `POST /api/repos` with a GitLab URL → 400 from FastAPI, `POST /api/repos/<id>/ask` with an empty question → 422. A full index-then-ask run in the browser needs the DB.
- **2.1 live check SKIPPED** (depends on 1.5's DB): could not re-index into Supabase. Ran the same edge builder on the real itsdangerous source without the DB instead: 155 nodes (15 file, 26 class, 114 function) → **140 `contains`** (one per class/function) and **36 `imports`** edges, e.g. `signer.py → encoding.py, exc.py`; `url_safe.py → _json.py, encoding.py, exc.py, serializer.py, timed.py`.
- **2.2 live check SKIPPED** (depends on 1.5's DB).

---

## Earlier: tasks 1.1–1.3 (`feat/phase1-core`, merged as #4)

Branch `feat/phase1-core` (not pushed). Tasks 1.1–1.3 done. All 32 tests pass (`cd backend; uv run pytest`). Nothing was blocked.

### What was built

#### 1.1 AI abstractions: `app/llm.py`, `app/embeddings.py`
- `ask_llm(prompt, system="")` supports `LLM_PROVIDER` = gemini | groq | ollama over plain httpx (no SDKs). If the chosen provider's API key is missing, it raises a clear error.
- `embed(texts)` sends batches of 100 (Gemini's maximum). It checks that it got one vector per text, each of the expected size, and fails loudly if not.
- **Embedding dimension is locked at 768.** Gemini `gemini-embedding-001` is asked for 768 dims, and Ollama `nomic-embed-text` produces 768 by default. 768 also stays under pgvector's 2000-dim index limit. Task 1.4 should use `vector(768)`.
- New settings (in `.env.example`):
  - `EMBEDDING_PROVIDER` (gemini | ollama, default gemini). Groq has no embeddings API, so embeddings need their own provider.
  - `EMBEDDING_MODEL` (default `gemini-embedding-001`)
  - `OLLAMA_URL` (default `http://localhost:11434`)

#### 1.2 GitHub fetcher: `app/github.py`
- `parse_repo_url` handles `.git`, trailing `/`, `/tree/...`, `www.` and URLs with no scheme.
- `get_default_branch`, then `list_python_files` (one recursive tree call), then `download_file` (raw.githubusercontent.com). `fetch_repo(url)` runs all of these and returns `(branch, {path: source})`.
- Skips `venv`, `.venv`, `node_modules`, `__pycache__` and `migrations` when they appear as a directory anywhere in the path, plus files over 200 KB. Keeps at most 300 files, sorted by path.
- Sends `GITHUB_TOKEN` if it is set. A 404 becomes a clear "missing or private" error.

#### 1.3 Parser: `app/parser.py`
- `parse_file(path, source)` returns a list of `Node(kind, name, path, start_line, end_line, code, imports)`: the file node first, then classes and functions in source order.
- Names are qualified (`Greeter.Inner.deep`). Line numbers start at 1, and decorators count toward a definition's range.
- Imports are recorded on the file node as written (`os.path`, `.`, `..core.models`), including imports inside functions. `__future__` is left out. Turning these into file edges is task 2.1.

### Known limits (marked `shortcut:` in code)
- The parser skips definitions nested inside functions, `if` or `try` blocks.
- Files are downloaded one at a time (up to 300). Make this concurrent if indexing feels slow.
- If GitHub truncates the file tree for a very large repo, the fetcher uses whatever came back.

### Untested live (all tests mock HTTP)
- No real request went to Gemini, Groq, Ollama or GitHub. The request and response formats come from each provider's documented REST API and haven't been checked against the live services.
- The `gemini-embedding-001` default and the `outputDimensionality: 768` field are the parts most worth checking.

### What needed you then (1.1 and 1.2 checks have since passed live; see the summary above)
1. **1.1 "Done when":** put real keys in the root `.env`, then run from `backend/`:
   ```powershell
   uv run python -c "from app.llm import ask_llm; from app.embeddings import embed; print(ask_llm('Say hi')); print(len(embed(['hello'])[0]))"
   ```
   It should print an answer and `768`. You still need `SUPABASE_URL` and `SUPABASE_KEY` set to something, even dummy values, because config requires them.
2. **1.2 "Done when":** list the files of a real small repo:
   ```powershell
   uv run python -c "from app.github import *; o,r=parse_repo_url('https://github.com/pallets/itsdangerous'); print(list_python_files(o,r,get_default_branch(o,r)))"
   ```
3. Decide whether to push `feat/phase1-core` and open a PR.
4. Next is 1.4: create the Supabase project and run the migration (`vector(768)`).

