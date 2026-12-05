# Progress

Branch `feat/phase1-core` (not pushed). Tasks 1.1–1.3 done. All 32 tests pass (`cd backend; uv run pytest`). Nothing was blocked.

## What was built

### 1.1 AI abstractions: `app/llm.py`, `app/embeddings.py`
- `ask_llm(prompt, system="")` supports `LLM_PROVIDER` = gemini | groq | ollama over plain httpx (no SDKs). If the chosen provider's API key is missing, it raises a clear error.
- `embed(texts)` sends batches of 100 (Gemini's maximum). It checks that it got one vector per text, each of the expected size, and fails loudly if not.
- **Embedding dimension is locked at 768.** Gemini `gemini-embedding-001` is asked for 768 dims, and Ollama `nomic-embed-text` produces 768 by default. 768 also stays under pgvector's 2000-dim index limit. Task 1.4 should use `vector(768)`.
- New settings (in `.env.example`):
  - `EMBEDDING_PROVIDER` (gemini | ollama, default gemini). Groq has no embeddings API, so embeddings need their own provider.
  - `EMBEDDING_MODEL` (default `gemini-embedding-001`)
  - `OLLAMA_URL` (default `http://localhost:11434`)

### 1.2 GitHub fetcher: `app/github.py`
- `parse_repo_url` handles `.git`, trailing `/`, `/tree/...`, `www.` and URLs with no scheme.
- `get_default_branch`, then `list_python_files` (one recursive tree call), then `download_file` (raw.githubusercontent.com). `fetch_repo(url)` runs all of these and returns `(branch, {path: source})`.
- Skips `venv`, `.venv`, `node_modules`, `__pycache__` and `migrations` when they appear as a directory anywhere in the path, plus files over 200 KB. Keeps at most 300 files, sorted by path.
- Sends `GITHUB_TOKEN` if it is set. A 404 becomes a clear "missing or private" error.

### 1.3 Parser: `app/parser.py`
- `parse_file(path, source)` returns a list of `Node(kind, name, path, start_line, end_line, code, imports)`: the file node first, then classes and functions in source order.
- Names are qualified (`Greeter.Inner.deep`). Line numbers start at 1, and decorators count toward a definition's range.
- Imports are recorded on the file node as written (`os.path`, `.`, `..core.models`), including imports inside functions. `__future__` is left out. Turning these into file edges is task 2.1.

## Known limits (marked `shortcut:` in code)
- The parser skips definitions nested inside functions, `if` or `try` blocks.
- Files are downloaded one at a time (up to 300). Make this concurrent if indexing feels slow.
- If GitHub truncates the file tree for a very large repo, the fetcher uses whatever came back.

## Untested live (all tests mock HTTP)
- No real request went to Gemini, Groq, Ollama or GitHub. The request and response formats come from each provider's documented REST API and haven't been checked against the live services.
- The `gemini-embedding-001` default and the `outputDimensionality: 768` field are the parts most worth checking.

## What needs you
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

---

# Run log, 2026-12-06 (tasks 1.5 → 2.2)

- **1.5 live check FAILED (blocker):** the Supabase project in `.env` has no tables. Every REST call returns `404 PGRST205 "Could not find the table 'public.repos' in the schema cache"`. `backend/migrations/001_init.sql` has not been run on this project. All later live checks that need the DB (1.5, 1.6, 2.1, 2.2) are skipped; code, tests and PRs do not depend on it and went ahead.
  - What did work live, without the DB: `fetch_repo('https://github.com/pallets/itsdangerous')` → branch `main`, 15 files, 155 nodes after parsing; `embed()` on 5 of them → 5 vectors of dim 768 (Gemini).
- **1.6 live check SKIPPED** (depends on 1.5's DB): could not ask "How does signing work?" because nothing is indexed. Checked live instead: `ask_llm` with `LLM_PROVIDER=gemini`, `gemini-3.8-flash` → answered `pong`.
- **1.7 check PASSED:** `npm run lint` (0 issues) and `npm run build` pass. With the backend on :8000 and Vite on its dev server, calls through the Vite `/api` proxy hit the real backend: `GET /api/health` → `{"status":"ok"}`, `POST /api/repos` with a GitLab URL → 400 from FastAPI, `POST /api/repos/<id>/ask` with an empty question → 422. A full index-then-ask run in the browser needs the DB.
- **2.1 live check SKIPPED** (depends on 1.5's DB): could not re-index into Supabase. Ran the same edge builder on the real itsdangerous source without the DB instead: 155 nodes (15 file, 26 class, 114 function) → **140 `contains`** (one per class/function) and **36 `imports`** edges, e.g. `signer.py → encoding.py, exc.py`; `url_safe.py → _json.py, encoding.py, exc.py, serializer.py, timed.py`.
