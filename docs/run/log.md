# Run log

What each unattended step left for the owner, newest last.

## 9.2 Evaluation harness (24 Dec 2026)

**What changed**
- `backend/scripts/eval.py`: scores retrieval on `backend/evals/questions.json` (76 questions on three repos), in about 15 seconds. `--answers N` adds citations, `--compare OLD NEW` compares two saved runs, `--nodes OWNER/REPO` lists what is indexed (for writing questions).
- `retrieval.prepare()` takes an optional ready-made embedding, so the script scores the same code `/ask` runs.
- Baseline, 51 questions: recall@8 0.789, MRR 0.642, in the prompt 0.845. Over 10 answers from `gemini-3.5-flash-lite`: cited 0.850. A second retrieval run gave the same scores.

**Needs you**
- **Index `jlevy/the-art-of-command-line` again.** Its copy in the database has whole files only, no Markdown sections, so its 25 questions are skipped. Its answers suffer too: the prompt takes the first 4,000 characters of a file, so most of that README never reaches the LLM. After the re-index, run the script and add its scores to the README.
- `pallets/itsdangerous` and `fastapi/full-stack-fastapi-template` are old copies too: Python only, no docs or frontend. Indexing them again adds nodes that compete for the top 8, so the scores will move: take a new baseline then, and don't compare across it.

**Decisions to check**
- The docs questions are skipped, not scored on whole files. I tried that first: recall was 1.000, only because `README.md` is always among the 8 hits when there are 21 files.
- Matching is strict: a class or file that contains the expected function doesn't count. A route counts as its handler (same lines), and a name shared with `@overload` stubs means the real function.
- One metric more than the plan asks: "in the prompt" also counts the graph neighbours. 9.4 changes only those, so recall@8 couldn't show its effect.
- Saved runs are gitignored; the baseline is committed with `git add -f`.

**For 9.3 and 9.4**
- "Where is X used" is the weak spot (recall 0.481, MRR 0.211); questions by name already have recall 1.000, so 9.3 can only improve their rank.
- A route and its handler carry the same code and often take two of the 8 places.

**Migrations to run:** none.

**Not tested**
- The docs questions against real sections. Their names come from running the parser on the README stored in the database.
- Citations rest on 10 answers from one run, so small changes in that number mean little.
- Cloning the three repos to read them was refused, so the questions were checked against the source stored in the database, not today's GitHub version.
