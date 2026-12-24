Do step {{STEP}} of docs/plan.md, and only that step. You run unattended: nobody can answer a question or approve a
permission. This run's owner already approved the step, so where CLAUDE.md says to wait for an OK, decide, write the
decision down and carry on.

Read first: CLAUDE.md, the step and its "Done when" in docs/plan.md, docs/run/log.md if it exists (what earlier steps
left for you), and the code the step touches. For anything on screen, also docs/design/spec.md.

How to work:
- You are on branch {{BRANCH}}. Stay on it. Never push, merge, rebase, reset or open a pull request.
- Earlier work on this step may already be there, committed or not, from a run that was cut off. Look at `git status`
  and `git log` first and continue from it.
- Make small conventional commits, one idea each. Before each commit run what it touches, and all of these before the last:
  `cd backend && uv run pytest -q`, `cd backend && uv run ruff check`, `cd frontend && npm run lint`,
  `cd frontend && npx vitest run --maxWorkers=3`, `cd frontend && npm run build`.
- Add only the files you changed, by name. Never commit AGENTS.md, .agents/, ship.json or docs/cleanup-prompt.md.
- Never weaken, skip or delete a test to make it pass.

Hard limits:
- Never read or print .env or a key, in any way.
- The graph comes from tree-sitter, never the LLM. LLM calls only through llm.py, embeddings only through embeddings.py.
- The database in .env is the live one. The only thing you may run against it is `uv run python -m scripts.eval`, and
  that script only reads. No indexing, no writes, no deletes.
- Gemini is on the free tier. Cache embeddings, use at most `--answers 10` for a run, and at most 3 such runs in a step.
  On a daily limit, stop calling it and say so in the log; don't loop.
- Need a new column, table or function? Add the next numbered file in backend/migrations/, safe to run twice, and make
  the app keep working without it. You can't run it: list it in the log.
- No new dependencies, except `mcp` in step 11.3: add it to backend/pyproject.toml and run `uv sync`.
- Not decided in the spec? Use the components, colours and words the app already has, and list the choice in the log.
- If a command is refused, don't look for a way around it. Do without it, and say so in the log.

Honest numbers: report only what you measured. If 9.3 or 9.4 shows no gain, take the code out again and write the
numbers in the plan. If you couldn't measure, say "not measured"; don't guess a score.

To finish: re-read your whole diff as a strict reviewer and fix what you find. Then mark the step in docs/plan.md
(a tick like the others, or "Dropped" with the reason), and add a short entry to docs/run/log.md: what changed,
decisions the owner should check, migrations to run, what you could not test. Commit both. Leave no changed tracked file.
If the step can't be done, commit what is sound, leave it unticked and explain why in the log.
