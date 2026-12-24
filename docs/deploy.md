# Deploying Ariadne

Frontend on Vercel, backend on Render's free plan (`render.yaml`), database on Supabase. No paid services.

## Steps

1. **Supabase:** run every file in `backend/migrations/` that you haven't run yet, in number order, in the SQL Editor.
2. **Render:** New → Blueprint → pick this repo. It reads `render.yaml` and asks for the secret values below.
   `FRONTEND_ORIGIN` isn't known yet: enter `http://localhost:5173` for now.
3. **Vercel:** import the repo with root directory `frontend`, and set `VITE_API_URL` to the Render URL
   (`https://ariadne-api….onrender.com`). Vite bakes it in at build time, so redeploy after changing it.
4. **Render:** set `FRONTEND_ORIGIN` to the Vercel URL, with no slash at the end.
5. Open `https://<render url>/health`: it should say `{"status": "ok"}`.
   Then check the visitor IP header once: `curl -sI https://<render url>/health | grep -i cf-ray`. If there is a
   `cf-ray` line, Cloudflare is in front and sets `CF-Connecting-IP` itself, so keep it. If not, set
   `CLIENT_IP_HEADER` to `X-Forwarded-For` in Render.
6. **Examples:** once, from your machine, with `.env` pointing at the production Supabase project:
   `cd backend; uv run python -m scripts.index_examples`. It indexes the three Start screen repos with your key, makes
   their tours and marks them as examples. Safe to run again.

## Good to know

- On the public site, repos nobody opened in 30 days are deleted at startup and after each new repo. Examples never
  are. With `PUBLIC_SITE` off, nothing is deleted.
- A backend that starts marks every unfinished repo as failed, with a retry, and stops any refresh (its city stays as
  it was). So don't start a local backend against the production database while someone is building or refreshing a
  city, and keep one worker.
- Supabase pauses a free project after 7 days of low activity, with an email first. Resume it from the dashboard.

## Backend variables (Render, or `.env` at the repo root for local runs)

Never commit `.env`. An empty value means "use the default".

| Variable | Needed | What it's for |
|---|---|---|
| `LLM_PROVIDER` | yes | `gemini`, `groq` or `ollama`. Production uses `gemini`. |
| `LLM_MODEL` | yes | Chat model for answers, summaries and tours. Must be one your Gemini key can use. |
| `SUPABASE_URL` | yes, secret | Supabase project URL. |
| `SUPABASE_KEY` | yes, secret | Supabase secret / service_role key. Full database access: backend only. |
| `GEMINI_API_KEY` | yes, secret | The owner's Gemini key. |
| `GITHUB_TOKEN` | recommended, secret | Raises GitHub's limit from 60 to 5,000 requests an hour. A token with no scopes is enough. Without it Hotspots soon stop working: each new repo's hotspots cost ~31 requests, and the 60 are per IP, which Render's free plan shares with other services. |
| `FRONTEND_ORIGIN` | in production | The one browser origin allowed to call the API, e.g. `https://ariadne.vercel.app`. Exact: no wildcard, path or trailing slash. |
| `PUBLIC_SITE` | in production | `true` turns on the rules for strangers: building a city, and asking about one that isn't an example, needs the visitor's own Gemini key. Off locally, where your key pays for everything. Needs `LLM_PROVIDER` and `EMBEDDING_PROVIDER` to be `gemini`, since visitors bring a Gemini key. |
| `FREE_QUESTIONS_PER_DAY` | no (5) | Questions a visitor without a key may ask about the examples each day. Days are UTC. |
| `DAILY_QUESTION_CAP` | no (100) | Questions your key answers each day for all visitors together. Keep it under your Gemini plan's daily limit. |
| `DAILY_EXTRAS_CAP` | no (200) | The same for summaries, tours and blast radius reasons on the examples. Summaries and tours are saved, so this is mostly a first-week cost. |
| `CLIENT_IP_HEADER` | behind a proxy | Header holding the visitor's IP, for limits per visitor. `CF-Connecting-IP` on Render: check it after the first deploy (below). For a list like `X-Forwarded-For`, the last entry is used. Leave empty locally. |
| `MALLOC_ARENA_MAX` | no | Read by Linux, not Ariadne: `2` keeps memory low with threads. |
| `LLM_MAX_RETRIES` | no (3) | Retries when the LLM is busy. |
| `LLM_FALLBACK_MODEL` | no | A second model from the same provider, e.g. `gemini-2.5-flash-lite`, tried when `LLM_MODEL` is still overloaded (503) after its retries, or silent for half of `LLM_TIMEOUT`. Must be one your Gemini key can use. |
| `LLM_TIMEOUT` | no (90) | Seconds one LLM call may take, retries included; for a streamed answer, until its first words. |
| `LLM_THINKING_LEVEL` | no | `minimal`, `low`, `medium` or `high`: how long a Gemini 3 or later model thinks before it answers. Unset uses the model's default. Try `low` if first words are slow, and ask a question after changing it: a model that doesn't know the setting refuses every call. |
| `EMBEDDING_PROVIDER` | no (`gemini`) | `gemini` or `ollama`. |
| `EMBEDDING_MODEL` | no (`gemini-embedding-001`) | Must give 768 dimensions. |
| `EMBEDDING_BATCH_SIZE` | no (100) | Texts per embedding request. |
| `EMBEDDING_BATCH_CHARS` | no (60000) | Characters per embedding request. |
| `EMBEDDING_BATCH_DELAY` | no (0) | Seconds between embedding requests. Leave at 0 in production: it would hold up questions too. |
| `EMBEDDING_MAX_RETRIES` | no (5) | Retries when embeddings are rate-limited. |
| `GROQ_API_KEY`, `OLLAMA_URL` | no | Only for those providers. |

Render sets `PORT` itself.

## Frontend variables (Vercel)

| Variable | Needed | What it's for |
|---|---|---|
| `VITE_API_URL` | yes | The Render URL. Unset in dev, where Vite proxies `/api` to the local backend. Public: it ends up in the page. |
