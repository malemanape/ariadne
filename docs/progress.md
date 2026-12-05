# Progress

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

