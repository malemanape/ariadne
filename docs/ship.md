# Shipping Ariadne (Dec 16)

Decisions:
- Frontend on Vercel. Backend (FastAPI) on Render's free plan. Database stays on Supabase.
- Gemini: the example repos are pre-built and free to explore. Indexing a new repo, or asking beyond a small daily
  allowance, uses the visitor's own free Gemini key ("bring your own key").
- The indexing cap stays at 300 files. Bigger repos get the "pick a folder to build" prompt.
- Logo: "The thread A" (`docs/design/brand/logo.svg`).

## What Render's free plan means for us

- The service sleeps after 15 minutes with no requests and takes about a minute to wake. The Start screen must say so
  in plain words ("Waking up the server, about a minute") instead of looking broken.
- It can restart at any time, and its disk is wiped on restart: nothing may live only in memory or on local disk. An
  indexing job that was running when the process died must not stay "indexing" forever.
- One small instance: index one repo at a time (a queue), and keep memory low.

## Bring your own key

- A "Gemini key" dialog (from the top bar and from any "needs a key" message). The key is kept only in this browser
  (localStorage), sent with each request in an `X-Gemini-Key` header over HTTPS, used for that request only, and never
  stored, logged or echoed by the backend. Plain copy: "Your key stays in your browser. Get a free one at Google AI
  Studio." with a link. A "Remove key" button.
- The backend checks a new key once with a cheap call and says clearly if it doesn't work.
- Without a key: explore the example repos, take the tour, and ask up to 5 questions a day on the examples (per
  visitor), under a site-wide daily cap on the owner's key. Same questions are answered from a cache.
- Indexing a new repo needs a key. Answers about a repo indexed with a visitor's key also use that visitor's key.
- When the owner's daily cap or a visitor's key runs out: a friendly message with what to do, never a raw error.

## Ready for strangers

- Settings from environment variables only: `FRONTEND_ORIGIN` (CORS, exact origin, no wildcard), Supabase, GitHub
  token, Gemini key, daily caps. The frontend reads `VITE_API_URL`.
- Rate limits per visitor on indexing and asking (the existing ones plus the new ask limit), and site-wide daily caps.
- Request size limits; questions capped at a sensible length.
- The three example repos are indexed once by a script and marked as examples, so they're never cleaned up and load
  instantly. Other repos not opened in 30 days are deleted to stay inside Supabase's free storage. (Supabase may also
  pause a free project after a stretch with no activity: check the project's settings.)
- `/health` stays cheap. Friendly error page and 404.

## How to deploy (for the owner, after the run)

1. Supabase: run any new migrations in order.
2. Render: New → Blueprint → pick the repo (it reads `render.yaml`). Add the secret environment variables listed in
   `docs/deploy.md`.
3. Vercel: import the repo, root `frontend`, set `VITE_API_URL` to the Render URL.
4. Put the Vercel URL into Render's `FRONTEND_ORIGIN`.
5. Run the examples script once against production.

## Not in this run

- Visual fixes from the browser check of design pass 4 (a separate, small run).
- JS/TS calls between functions, and the asset remodel: after launch.
