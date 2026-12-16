Get Ariadne ready to deploy, following docs/ship.md. Read it first.

Work on a new branch `feat/ship` from main. The new files (docs/ship.md, docs/ship-prompt.md,
docs/design/brand/logo.svg) are uncommitted in the working tree: commit them first as "docs: shipping plan". Then do
these in order, one commit per item, running the backend tests and ruff and the frontend lint, build and tests before
each commit:

1. Logo: use docs/design/brand/logo.svg as the favicon (replace frontend/public/favicon.svg), add a 180 px PNG
   apple-touch icon, put the mark next to the ARIADNE wordmark in the top bar and on the Start screen, and set the page
   title and a short meta description.
2. Config for production: every setting from environment variables, CORS locked to FRONTEND_ORIGIN, the frontend
   calling VITE_API_URL in production (keep the Vite proxy for dev), a `render.yaml` blueprint for the backend on the
   free plan (uv, uvicorn on $PORT, health check /health), and docs/deploy.md listing every environment variable with
   what it's for. Keep `.env` out of the repo and don't read or print it.
3. Indexing that survives restarts: one job at a time through a queue, progress saved in the database, and on startup
   any repo left "indexing" by a dead process is marked failed with a friendly retry. Keep memory low.
4. Waking up: if /health doesn't answer quickly, the Start screen shows "Waking up the server, about a minute" with
   the indexing-style stepper look, and retries by itself.
5. Bring your own key, as docs/ship.md says: the dialog, localStorage only, the X-Gemini-Key header, used per request
   and never stored, logged or echoed, a one-time check of a new key, and friendly messages when a key or cap runs out.
   Add tests that the key never appears in logs or responses.
6. Limits: per-visitor ask limit, 5 free questions a day on the examples without a key, site-wide daily caps on the
   owner's key, an answer cache for repeated questions, request size and question length limits.
7. Example repos: a script that indexes the three Start screen examples once and marks them as examples; they load
   instantly and are never cleaned up. A cleanup that deletes other repos not opened in 30 days. Add a migration if the
   schema needs it, and say so in the PR.
8. Friendly error page and 404, and a final pass on any message a stranger could see.

Rules: the graph comes from tree-sitter, never the LLM. Don't read or print .env. Don't add paid services.

When all items are done and the checks pass, don't push. Write the pull request description to `.pr-body.md` at the
repo root and don't commit it: each item with what changed, every new environment variable, any migration to run, and
anything you skipped and why.
