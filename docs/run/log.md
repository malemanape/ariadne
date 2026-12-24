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

## 9.3 Hybrid search (24 Dec 2026)

**What changed**
- `retrieval.search()`: when a question names code, a keyword search (`db.nodes_with_words()`, one PostgREST filter) runs next to the similarity search and the two lists are merged by rank. What is called that comes first, then the smallest piece of code that uses it.
- Kept, because it gained on the same 51 questions: recall@8 0.789 → 0.922, MRR 0.642 → 0.749, in the prompt 0.845 → 0.938. All of the recall gain is in "where is X used" (0.481 → 1.000). No question scored lower. Cited 0.850 → 0.900 over the same 10 answers, which is one question better.

**Decisions to check**
- Only words that look like code start a keyword search: an underscore, a dot or a capital inside, brackets after it, or backticks. Plain words (`Signer`, `authenticate`) are left to the similarity search, because matching every plain word would bring in noise. Those questions search exactly as before.
- `FUSED` (24 hits from each list) and `RRF_K` (60, the usual value) were set once, not tuned on the questions.
- A file that uses a name both inside a function and at the top level shows up only through the function.

**Needs you**
- Answers cached before this change stay as they were until their repo is indexed again.

**For 9.4**
- What is still missed is all in "how does X work" (recall 0.818, in the prompt 0.856); the other two kinds are at 1.000.

**Migrations to run:** none.

**Not tested**
- The docs repo's questions: still skipped, it needs the re-index from 9.2.
- Speed on a big repo. A question that names code makes one or two more database requests; the scored repos are small.
- `npx vitest run --maxWorkers=3` hung once with no test file finished, while the lint, build and backend tests ran beside it. I stopped it and ran the same suite as three shards (`--shard=1/3` and so on, one worker each): all 43 files, 177 tests passed. The cause of the hang is unknown; this step changes nothing in the frontend.

## 9.4 Smarter graph retrieval (24 Dec 2026)

**What changed**
- `retrieval.neighbors()`: the six neighbours are ranked by how they are linked to the hits, not only by how many links they have. A called function counts most, then callers, the class around a method, its methods and base classes, then imports and files (`LINK_WORTH`). Ties go to the better hit's neighbour.
- A route and its handler are the same lines, so only one of them is taken, and neither if the other is a hit.
- Kept, because it gained on the same 51 questions: in the prompt 0.938 → 0.961. That is two questions better ("How is an object loaded back from a signed string?", "How do users change their own password?") and none lower, so a small gain. Recall@8 and MRR don't move, as the hits are the same. Cited stayed 0.900 over the same 10 answers.
- The evaluation's saved runs now list the neighbours too.

**Decisions to check**
- "Keeps what fits the question" was tried and left out. Counting a neighbour double when it was also among the 24 nodes most similar to the question scored 0.954, below edge types alone (0.961). That is a difference of one question, but it also needed more code and a bigger search. So neighbours are picked by their links only.
- The weights were set once, not tuned. Three versions were scored: with the doubling, the same plus the same-lines rule (both 0.954), and without the doubling (0.961). The last one was picked on the same questions it is scored on.

**What is still missed** (three "how" questions)
- `TimestampSigner.unsign` for "How does a signature expire?" and `_make_keys_list` for "How does key rotation work?": both are one hop away (a method of a hit, a function in a hit file), but six others were worth more, small helpers like `want_bytes` among them, as several hits call them.
- `Item` for what happens to a deleted user's items: the graph has no edge from a function to a class it uses. Such an edge would also link `unsign` to `SignatureExpired`, the first hit of its question. It would be parser work and a re-index.

**Needs you**
- Answers cached before this change stay as they were until their repo is indexed again.

**Migrations to run:** none.

**Not tested**
- The docs repo's questions: still skipped, it needs the re-index from 9.2. So the worth of links between Markdown sections (2, like imports) is not measured.
- Speed on a big repo: up to 12 neighbours are fetched with their code instead of 6, to have spare ones.
- `npx vitest run --maxWorkers=3` as one command: run as three shards with one worker each instead, because of the hang in 9.3. All 43 files, 177 tests passed.
- Some shell commands were refused (inline Python, an in-place `sed`, `cd` followed by git). The same edits and commits were made with the edit tool and plain git; no check was left out.

## 9.5 Ask about what you're looking at (24 Dec 2026)

**What changed**
- `POST /repos/{id}/ask` takes an optional `node_id`. That node is always the first hit, its neighbours take the six neighbour places before anyone else's, and its kind and name are added to what is searched for, as "what does this do?" alone finds nothing useful. The prompt says that "this" is excerpt [1].
- The answer cache key includes the node. A question without one keeps its old key, so cached answers still work. A node from another city gives a 404, before any quota is used.
- The Ask box now also shows under open code. The chip above it names the open code, or else the step the thread or tour is at. Its ✕ is a normal button (Tab, Enter) and moves the focus to the question.
- Measured on five new "this" questions about itsdangerous, before → after: recall@8 0.267 → 0.800, MRR 0.090 → 0.667, in the prompt 0.267 → 1.000. "What does this do?" with `Signer` open went from 4th to 1st. The other 51 questions didn't move (0.922, 0.749, 0.961).

**Decisions to check**
- The spec doesn't show this chip. It is a slate box with a stone border, like the repo chip in the top bar. Please add it to the canvas, or say what it should look like.
- Asking from open code closes the code, so you can see the answer being written, and switches to Thread mode if you were in Hotspots or Blast radius.
- A removed chip comes back when you look at something else, the next thread step included. With "all steps" showing there is no chip.
- The chip appears once the code has loaded. A question sent before that goes without it.
- On the folded rail, "Ask" no longer closes the open code, so that you can ask about it.
- The five questions make 56 in the evaluation, so its "all" line can't be compared with older runs; `--compare` only uses the shared ones. In two of the five the open code is itself an expected node, so part of the gain is by design.

**For later**
- For an open class the six neighbours are mostly its own methods, whose code is partly in the class already. It gives the thread smaller steps to light up, but can leave out its base class and its file.

**Migrations to run:** none.

**Not tested**
- How it looks in a real browser, phones included: only component tests. On a phone the chip makes the pinned Ask box taller; the space kept free under the page (160 px) is an estimate, and a very long name could need more.
- Whether answers got better. One run with `--answers 10` gave cited 0.900, but on another set of 10 questions than in 9.4, only one of them a "this" question (0.5).
- `npx vitest run --maxWorkers=3` as one command: run as three shards with one worker each, because of the hang in 9.3. All 43 files, 179 tests passed.
- Some shell commands were refused (an in-place `sed`, `wait`, some with two git commands). The edit tool and separate commands did the same; no check was left out.

## 9.6 Cost and speed panel (24 Dec 2026)

**What changed**
- Every finished answer writes one line to the server log, like `Answer: {"embedding_ms": 212, "search_ms": 90, "first_words_ms": 1140, "input_tokens": 4812, "output_tokens": 312, "from_cache": false, "total_ms": 3260}` (made-up numbers). It holds only times, counts and whether the answer came from the cache. A test checks that no question or key gets into it.
- With `?dev=1` in the address, the question asks the backend for those numbers and a small panel shows them under the answer. Without it they are neither sent nor shown.
- `ask_llm()` and `stream_llm()` can fill in the tokens used, read from the Gemini, Groq or Ollama reply. A number the provider doesn't give is left out, not shown as 0.

**Decisions to check**
- The spec doesn't show this panel. It is a slate box with a stone border, like the 9.5 chip, at the end of each answer. Please add it to the canvas, or say what it should look like.
- "Wait for first words" is only the wait for the AI, after embedding and search. "Total" is the whole request on the server, saving the answer included, but not the network.
- "Tokens out" includes Gemini's thinking tokens, as they are billed as output. There is no price in the panel, only tokens.
- "Answer cache" is Ariadne's own. "Of those, cached by the AI" is the part of the prompt the provider had cached, and shows only when it says so.
- The numbers are not saved with a cached answer: a cache hit shows its own (short) total and no tokens, since it used none.
- The log line goes through Uvicorn's logger, the only one that prints INFO on Render. Turning INFO on for everything would also log the database URLs, which can hold words of a question.

**Needs you**
- An older gap, not changed here: when a database request fails, the existing error log includes its URL. After the keyword search of 9.3 that URL can hold the code names from a question (never the key, and not the whole question). Say if you want those URLs cut from the log.

**Migrations to run:** none.

**Not tested**
- A real answer: starting the backend writes to the live database, so there are no real timings or token counts yet. The token field names are tested on made-up replies only. Open the app with `?dev=1`, ask something new, and check that the token rows are there.
- How the panel looks in a real browser, phones included.
- Tokens of the question's embedding are not counted, nor those of failed or broken-off answers, summaries, the tour or the blast radius reasons.
- `npx vitest run --maxWorkers=3` ran as one command this time: all 43 files, 180 tests passed, so the hang from 9.3 didn't come back.
- Some shell commands were refused (`cd` followed by git, `npm --prefix`). Separate commands did the same; no check was left out.

## 10.2 Re-index only what changed (24 Dec 2026)

**What changed**
- "Refresh from GitHub" in the Menu (`POST /repos/{id}/refresh`). It reads GitHub's latest commit; if that is the one the city was built from, it stops there. Otherwise it compares git's hash of each file, downloads and embeds only new and changed files, and rebuilds every edge.
- The old city stays open and `ready` all along. New nodes are collected under a hidden `repos` row (its URL is `refresh:<repo id>`), and one database function swaps everything in at once. If anything fails, or the server restarts, the old city is as it was.
- Unchanged files keep their nodes, with their ids and summaries.
- Tests on a made-up repo of ten files: changing one embeds its three nodes and nothing else; deleted files go; a refreshed city has the same nodes and edges as one built new; a failed fetch, embedding or swap changes nothing.
- Indexing now reads files at one commit instead of from the branch, and saves that commit.

**Migrations to run**
- `backend/migrations/012_refresh.sql`: a `repos.commit_sha` column and the function `finish_refresh`. Until then everything else works and the Menu doesn't offer Refresh.

**Needs you**
- After the migration, Refresh can bring the old copies from 9.2 up to date (`jlevy/the-art-of-command-line`, `pallets/itsdangerous`, `fastapi/full-stack-fastapi-template`), with no need to delete their rows. They have no saved commit, so every file is compared: the Markdown sections and missing files get added. Take a new evaluation baseline afterwards.

**Decisions to check**
- The spec doesn't show this. Progress and result are a navy strip under the top bar, made from the app's own parts. Please add it to the canvas, or say what it should look like.
- The new city doesn't open by itself: the strip says how many files changed and has "Open the new city", because opening it clears the answers on screen.
- Any visitor with a Gemini key can refresh any city, the examples too, as they can build any. It counts in the same 5 an hour as building. If files changed, the city's saved answers and tour are deleted; for an example, making them again uses your key, within the daily caps.
- A refresh with the same commit does nothing, even if Ariadne's parser has improved since. To apply a better parser (11.1, for example), empty the repo's `commit_sha` first, or delete its row and build it again.

**Known limits**
- An answer that is being written at the moment of the swap can be saved with steps that point at old code. Opening such a step says it isn't in the city any more.
- Notebooks, and files that aren't UTF-8, are downloaded each time, but embedded again only if their code changed.

**Not tested**
- The migration itself: I can't run SQL here, so `finish_refresh` has never run. The tests use a stand-in that does the same in Python. Try it on a small repo first.
- A real refresh against GitHub, Gemini and Supabase, and how long the swap takes on a big city.
- How the strip looks in a real browser, phones included: only component tests.
- Two commands were refused (hashing a sample file with git, and a separate type check). The hash is tested against a known example from the Pro Git book, and `npm run build` does the type check.

## 10.3 Export a thread (24 Dec 2026)

**What changed**
- A finished answer with a thread has two new buttons under it: "Save as picture" and "Save as clip" (`frontend/src/exportThread.ts`). Both files are made in the browser, with no new dependency; nothing is sent anywhere.
- The picture is a PNG, 1200 px wide and as tall as it needs: Ariadne, the repo, the question, then the numbered steps with their files.
- The clip is a WebM of the 3D view playing the thread from step 1, with a caption bar (step, function, file, repo, question). It takes as long as Play does: 2.6 seconds a step, 5 for a step in another folder, and a bit more on the last one.
- "Save as clip" is hidden where the browser can't record a canvas as WebM, older Safari for example.

**Decisions to check**
- The spec shows none of this. The buttons, the recording strip and the picture use the app's own colours, fonts and parts. Please add them to the canvas, or say what they should look like.
- The clip records the view you are looking at, so it switches to 3D and you watch it being made. Going elsewhere (2D, another mode, a step, open code) or "Cancel the clip" stops it, and nothing is saved. A hidden tab pauses it.
- File names on buildings and the numbered knots are HTML over the 3D canvas, so they are not in the clip. The caption names the step instead.
- With reduced motion the button stays, but the clip cuts from step to step, as the 3D view does: Ariadne doesn't walk in it.
- An answer that cites nothing has no thread, so it gets neither button.

**Migrations to run:** none.

**Not tested**
- Anything in a real browser: looking for an installed one was refused. The tests use a stand-in canvas and recorder. Please save one picture and one clip in Chrome and in Firefox, and check how the picture looks, that the clip plays smoothly and that Ariadne is in it.
- File size and speed. The recorder is asked for up to 6 Mbit/s, so 20 seconds could be about 15 MB; a slow device may drop frames.
- Chrome's recorder is known to leave the length out of a WebM, so some players may not let you skip through it.
- Clips on phones, and of a repo big enough for regions: a thread that crosses regions holds still in the clip while the next one is built.

## 10.4 Shareable links (24 Dec 2026)

**What changed**
- Opening a city puts `/r/<owner>/<repo>` in the address bar, and that address opens the city again. A folder built on its own keeps GitHub's form: `/r/<owner>/<repo>/tree/HEAD/<path>`. Back and Forward move between cities and the start screen.
- `?ask=…` puts the question in the Ask box. If its answer is saved, the answer and its thread show at once (`POST /repos/{id}/saved-answer`, which only reads the cache). If not, the question waits for the Ask button.
- "Copy link to this city" sits next to "Take the tour", and "Copy link" under each answer adds its question. Where the browser refuses to copy, the link shows in a field to copy by hand.
- Vercel serves the app for `/r/<owner>/<repo>` and anything under it (`frontend/vercel.json`). Other unknown addresses still get the 404 page.
- The crash screen has "Back to the start" next to "Reload", as a reload now opens the same city again.

**Decisions to check**
- A link never builds a city either, as that would spend the visitor's own Gemini key. If the city isn't there, or its last build failed, the problem screen says so and offers "Build the city". The question is kept.
- An answer to a question about open code (the 9.5 chip) has no "Copy link": the link can't say what "this" was. Adding the node to the link is possible, but its id changes when its file does.
- Asking a question doesn't change the address, so Back never steps through questions, and a reload brings back only the city, or the question the link came with.
- Going back to the start screen now empties the Ask box, so a question doesn't follow you to another city.
- The spec shows none of this. The buttons and the field are the app's own parts. Please add them to the canvas, or say what they should look like.

**Needs you**
- Deploy the backend before the frontend, or together. An older backend doesn't know "don't build", so until it is updated a link to a missing city, opened by someone with a saved key, would start building it.

**Migrations to run:** none.

**Not tested**
- A real browser or Vercel. After deploying, open `https://ariadne-dun.vercel.app/r/pallets/itsdangerous?ask=How%20does%20signing%20work%3F` in a private window: the city should open with the question in the box, or with its answer. Then try Back and Forward, and one Copy link.
- Whether the dev server serves these paths: starting it was refused. The tests cover the app with a mocked backend, and only the text of the Vercel rule.
- A link opened while the free server sleeps: the start screen shows its waking steps meanwhile. If the request gives up first, "Try again" keeps the question.
- Repo names in the address are case-sensitive, as saved. Copied links are always right; one typed by hand in another case says the city isn't built.
- Some commands were refused (inline Python, `cd` followed by git or grep). The edit tool and separate commands did the same; no check was left out.

## 11.1 Language gaps (24 Dec 2026)

**What changed**
- **TypeScript / JavaScript:** `paths` and `baseUrl` from any `tsconfig*.json` or `jsconfig*.json` in the folders above a file, the nearest first. Comments and trailing commas in them are fine; a broken one gives no aliases and doesn't stop the build.
- **Go:** `go.mod` is now fetched and shown (a workshop, like other config files). An import of the module's own name links to its root package, also when the module sits in a folder of the repo.
- **Java / Kotlin:** a type used without an import links to the file of that name in the same package: next to it, or under another source root (`src/test` to `src/main`). Names in comments and strings don't count.
- Also fixed: importing an index file by its name (`./ui/index.js`) gave no link.
- `go.mod` and tsconfig files at the top of the repo now come right after Python under the 300-file cap. Before, a big app's `tsconfig.json` came after `src/` and was cut.

**Needs you**
- Cities built before this keep their old links. Refresh skips a repo whose commit hasn't changed, so to apply this at once empty the repo's `commit_sha` and refresh, or delete its row and build it again.

**Decisions to check**
- A same-package use is saved as an `imports` link, though the code has no import line. That needs no migration, and the map, tour and blast radius use it as they are. Java cities will show more roads.
- Java names are found with regular expressions, as the imports of these languages already were, not with tree-sitter. They go by the usual spelling and by file name: a second class inside another class's file is missed.
- An import that starts with the module's name in `go.mod` now links to exactly that folder or to nothing. Before, it could land on another folder with the same ending. Other Go imports resolve as before.

**Known limits**
- `extends` in a tsconfig isn't followed. A base config in a folder above is found anyway; one in a package or a sibling folder isn't. Aliases set only in Vite or webpack aren't read.
- A city of one folder (`/tree/HEAD/<path>`) doesn't see a `go.mod` or `tsconfig.json` above that folder.
- A link to a Go package goes to one of its files, as before.

**Migrations to run:** none.

**Not tested**
- A real repo: only small samples, since indexing writes to the live database. Good ones to try are `go-chi/chi` (its `middleware` folder should link to the root), `square/javapoet`, and any Next.js app that uses `@/`.
- Retrieval scores: not measured. The change adds links only when a repo is indexed again.

## 11.2 More framework routes (24 Dec 2026)

**What changed**
- **Express** (JavaScript and TypeScript): `app.get("/x", show)`, `router.route("/x").get(…).post(…)` and `app.use("/x", router)`. **Django:** `path`, `re_path`, `url` and `include` in URL lists. **Spring** (Java): `@GetMapping` and the like, under their class's `@RequestMapping`.
- Paths are joined across files: a route in `routes/users.js` mounted at `/api/users` shows as `GET /api/users/:id`. The link goes to the handler in its own file. A gate now stands by its handler, not by the file that lists the route.
- Functions written as `exports.show = …`, in `module.exports = { … }`, or in a wrapper (`const show = asyncHandler(async (req, res) => …)`) now get their own node. The parser missed them, and most Express controllers look like that. So Node cities get more rooms.
- A Django route can lead to a class view. The 2D function view shows that class, and the list and the gate's hover text name it.
- Two Java methods with the same name are told apart by their line, so a route leads to the right one.

**Needs you**
- Delete `backend/probe_scratch.py`. It is a scratch file of mine with one comment in it; deleting it was refused. It isn't committed.
- Cities built before this have none of the new gates. Refresh skips a repo whose commit hasn't changed, so empty its `commit_sha` and refresh, or delete its row and build it again.

**Decisions to check**
- Django, `app.all` and a `@RequestMapping` without a method show as `ANY /x`, since the code names no method there. Such a gate is plum, the colour other methods already had. The spec only sets blue for GET and green for POST.
- An Express handler written on the spot (`app.get("/", (req, res) => …)`) has no link: the route's own code is the handler. Its gate stands by the file it is in.
- Only something made with `express()` or `Router()` counts as an app or router, or a name `app` or `router` that comes from the repo itself. That keeps out `axios.get("/x")`, but also routers made by other packages.
- A router mounted in more than 5 places shows under the first 5.
- CI now downloads the JavaScript, TypeScript and Java grammars before the tests. A machine without them skips those tests.

**Known limits**
- Paths that aren't plain text (a constant, a regular expression, a template with a value in it) give no gate. A mount written that way is ignored, so its routes show without that part of the path.
- Not read: Django REST framework's `router.register`, URL lists built inside a function, Spring in Kotlin, Spring mappings on an interface, and handlers reached through an `index.js` that only passes them on.
- FastAPI's `include_router(prefix=…)` and Flask's `register_blueprint(url_prefix=…)` in another file are still not joined, as before.

**Migrations to run:** none. Routes need `004_routes.sql`, as before.

**Not tested**
- A real repo: only small samples, since indexing writes to the live database. Good ones to try are `spring-projects/spring-petclinic`, a Django app with several `urls.py` files, and an Express app with a `routes/` folder.
- On screen: how a city with many gates looks, and the plum `ANY` gates.
- The new CI step: it hasn't run yet.
- Retrieval scores: not measured. The change only matters for repos that are indexed again.
- Running a small script to look at the syntax trees, and listing the grammar cache, were refused; the tests did that job instead.

## 11.3 MCP server (24 Dec 2026)

**What changed**
- `backend/app/mcp_server.py`, started with `uv run python -m app.mcp_server` (stdio): five tools for a coding agent, `list_repos`, `search`, `read_node`, `callers_and_callees` and `blast_radius`. They use the app's own search, links and blast radius.
- It only reads the database and never calls the LLM. The tests fail if a tool sends the database anything that could write, or asks the LLM.
- The README shows how to add it to Claude Code.

**Needs you**
- Add it once with the command in the README, check that `/mcp` shows `ariadne` as connected, and try the example question there.

**Decisions to check**
- `mcp` (2.4.1) is in the `dev` dependency group, not the main list. The server runs on your computer only, and Render installs with `--no-dev`, so the public backend doesn't get the package and the 12 others that come with it.
- `search` embeds its query, one small request to your Gemini key per search. That is not an LLM call, and it is the same search the Ask box uses.
- `search` gives places without code, to keep results short; `read_node` gives the code, cut at 30,000 characters.
- Repos and nodes go by id, as a repo and a folder of it can both be cities. A node's id can change on a refresh or rebuild; an old one gets a message that says to search again.
- The tools show every indexed repo, those visitors built on the public site too if your `.env` points at that database. Their code is other people's text, so an agent should treat it as data, not as instructions.

**Migrations to run:** none.

**Not tested**
- Claude Code itself, and the real database: this run may only use `scripts.eval` on it. The tests call every tool through the MCP client in memory with a stand-in database, and start the server over stdio once to list its tools.
- The `claude mcp add` command. The quotes around `--` are there because PowerShell can drop a bare one.
- `uv add mcp` was refused, so the line was added to `pyproject.toml` by hand and installed with `uv sync`.

## 11.4 Explain this PR (24 Dec 2026)

**What changed**
- "Explain a pull request" sits next to "Take the tour". Paste the link: every function, class, section or file it changes lights up, with their blast radius, and a thread runs through the change. A pull request link on the start screen opens its repo's city with the link filled in; nothing is asked until you press Explain.
- `POST /repos/{id}/pr` (`backend/app/pr.py`) reads the pull request from GitHub, matches its changes to the parsed nodes, walks the links back from all of them together, and makes one LLM call. The result is saved per commit of the pull request, so showing it again is free until someone pushes to it.
- A deleted file lights up, and so does what used the code in it. A renamed file lights up under the name the city knows. A new file isn't in the city yet, so it is only listed, as "not in this city".
- Also fixed: in List view, a file with several affected places showed the distance of the farthest one. It now shows the nearest, in Blast radius too.

**Decisions to check**
- Changes are found by the text of the diff, not by its line numbers, as the city is often built from another commit. It works before and after the merge. If the text isn't there any more, only the file lights up.
- It shows in Thread mode, in the daylight mood: rings and badges for the blast radius, the knots for the thread. In the Blast radius tab you still pick one place at a time.
- It counts as one of a visitor's free questions, as the prompt is about as long. At most 20 an hour per visitor, because each takes one or two GitHub requests from the limit everyone shares.
- If the AI cites no place, the thread runs through the changed places in file order.
- No "Copy link" under it: a shared link can only hold a question so far.
- The spec doesn't show any of this. The form, the file list and the labels are the app's own parts, and as it adds no screen there is no mockup. Please add it to the canvas, or say what it should look like.

**Known limits**
- The first 100 files of a pull request are read; the panel says so when there are more. The AI sees at most 3,000 characters of a file's diff, 24,000 in all, and can cite 20 places. All changed places light up.
- A new function isn't in the city yet: the class or file it is added to lights up instead.
- The pull request must be from the repo as the city names it. A repo renamed on GitHub since is refused.
- In a repo big enough for regions, the region map marks the thread only; the rings show inside a region.

**Migrations to run:** none.

**Not tested**
- A real pull request, a real answer, and how it looks in a browser, 3D and phones included: only tests with a mocked GitHub, database and LLM. A good first try is a small open pull request of one of the example repos.
- How good the explanations are: not measured.
- `npx vitest run --maxWorkers=3` ran as one command: 46 files, 205 tests passed. After the last small edit the same tests ran in two halves and passed.
- `backend/probe_scratch.py` from 11.2 is still there, uncommitted.

## 11.5 Compare two versions (24 Dec 2026)

**What changed**
- "Compare two versions" sits next to "Explain a pull request". Name an older and a newer version: the repo's branches and its latest 30 commits are suggested, and any other branch, tag or commit can be typed. The panel lists the files added, removed and changed; "Hide marks" clears them from the view.
- The words stand on the buildings too: on the cards in 2D, over the roofs in 3D ("added · signer.py", with a ring), and in the List. Lime is added, pale grey is removed, thread orange is changed.
- `GET /repos/{id}/compare?old=&new=` reads GitHub's file list at both commits and compares git's hashes (`github.compare()`). No file is downloaded, nothing is saved, and it uses neither the LLM nor embeddings. `GET /repos/{id}/versions` gives the suggestions.

**Decisions to check**
- **A building that isn't in the city is only listed, not drawn.** The city shows one version, so comparing it with an older one lists the removed files as "not in this city". Drawing them as ruins or outlines would show all three kinds on the map, but it needs a look from the canvas first.
- It works by file, as a file is a building. In the 2D Functions view, a function in a changed file says "file changed", since which functions changed isn't known.
- A moved file counts as removed and added; the panel says so.
- It lists the same kinds of files as a city (no tests, lock files or files over 200 KB), but without the 300-file cap, as a cut list would invent differences. A file that grows past 200 KB counts as removed.
- It needs no Gemini key and doesn't count as a question. At most 20 comparisons an hour per visitor, because each takes four or more GitHub requests from the limit everyone shares.
- The spec shows none of this. The form, lists and tags are the app's own parts, and as it adds no screen there is no mockup. Please add it to the canvas, or say what it should look like.

**Known limits**
- The panel shows the first 100 files of each list; the views mark all that are in the city.
- GitHub cuts a file list off past about 100,000 entries, so differences in a repo that big can be wrong.
- In 3D, names that would cover each other hide, tags included; pointing at a building always says its word. A walled block says how many of its files differ. In a repo big enough for regions, the region map shows no marks; they are inside a region.

**Migrations to run:** none.

**Not tested**
- Real GitHub: a request to its public API was refused in this run, so short commit hashes, tags and branch names with a slash are tested on a mocked GitHub only. A good first try is `pallets/itsdangerous`, `2.1.0` with `main`.
- How it looks in a browser, 3D and phones included.
- `npx vitest run --maxWorkers=3` passed as one command (46 files, 211 tests). After the last small edits the same tests ran as three shards and passed.

## 12.1 Faded past threads (24 Dec 2026)

**What changed**
- In 3D, while an answer's thread shows, the threads of your other questions stay on the ground as thin, dim lines from door to door, over the bridges and stepping stones between islands. On a folder's plate, a line to a file elsewhere runs to the gate or walled block it leaves by. The Legend says what the lines are.
- All of them are one mesh. In the test with 300 files, 40 lines add exactly one draw call.
- Nothing about them moves, so reduced motion needs no special case.
- `preview.html` takes `?past=a.py,b.py;b.py,c.py` for screenshots.

**Decisions to check**
- They are plain `plum` with no outline, 4 px wide against the thread's 11. The spec only says "thin and faded". `plum` because no district ground has that colour.
- At most the 5 latest, and a way that several threads took is drawn once. No numbers and no direction on them, and they don't react to a click: "Show thread" in the panel brings one back.
- They show in Thread mode only, and not while presenting, recording a clip or on a tour. "Hide thread" hides them too.
- 3D only: the 2D view and the List have no ground, so nothing changed there.

**Known limits**
- A thread that stays inside one file leaves no line.
- In a repo big enough for regions, the region map shows none; they are inside a region.
- A line runs straight across a plaza or plate, so a building in between hides part of it.

**Migrations to run:** none.

**Not tested**
- How it looks: starting a dev server was refused in this run. Please check that the lines are visible but quieter than the thread. The colour (`pastMat`) and height (`PAST_Y`) are next to each other in `scene.ts`; the Legend's swatch in `Graph3D.tsx` should match the colour.
- Frame rate on a real device; only the draw calls are counted.
- Running Python scripts inline was refused too, so all edits were made with the edit tool. `npx vitest run --maxWorkers=3` passed as one command (46 files, 215 tests); after the last small edits the same tests ran as three shards and passed.

## 12.2 Sky changes between modes (24 Dec 2026)

**What changed**
- In 3D, switching modes now takes the sky from one mood to the next in one second: Hotspots fades the sunset to night and the stars come out, Blast radius turns the sun red, and going back does the reverse. The clouds, the lights and the sky in a building's windows turn with it. The region map of a huge repo does the same.
- Switching again halfway carries on from the colours on screen, so nothing jumps.
- It adds nothing to draw. The colours are mixed only during that second; after it, no extra work is done.

**Decisions to check**
- With reduced motion the sky changes at once, as before.
- A view that opens in a mode (3D opened while on Hotspots, or a jump to another region) starts in that mood, without the fade.
- What marks the mode still changes at once: lit windows, rings, Ariadne's lantern, and birds or fireflies. Only the sky and the light take the second.
- Blast radius turns red when a file or function is picked, not when its tab is clicked: that is when the mood already changed.
- The length is `TURN_S` in `three/mood.ts`.

**Known limits**
- The pixel pass snaps every colour to the palette, so the fade shows as dithered steps rather than a smooth blend.

**Migrations to run:** none.

**Not tested**
- How it looks: not opened in a browser. Please watch the change from sunset to night halfway through, where the moon and sun share one disc.
- Frame rate on a real device.
- Git commands combined with a folder change were refused, so git ran on its own from inside the repo. All checks passed: 46 files and 221 frontend tests in one command, 415 backend tests, both linters and the build.

## 12.3 Ariadne reacts (24 Dec 2026)

**What changed**
- **She looks up.** In 3D, when a step lights a floor, she walks to that building, turns to it and tilts her head up for about a second and a half, then turns back. If the step is in another folder, she waits until its plate is up.
- **She steps back.** In Blast radius, once the Minotaur's axe is down, she takes a step away from him, leans back and stays there, facing him, until the blast goes.
- **She waves.** In the indexing scene, when the city stands and Daedalus flies off, she comes out of the middle keep and waves for two and a half seconds, again every five seconds until the city opens.
- With reduced motion she doesn't look up, step back or wave. She still faces the Minotaur, and stands in front of the keep at the end of indexing.
- The city view draws no more than before.

**Decisions to check**
- The wave starts at the "Link" step, the last one before "Ready". At "Ready" the scene closes at once and the city opens in 2D, where she isn't drawn. The alternative is to hold the scene for a second or two at the end, which makes everyone wait.
- She looks up at any building that lights up where she stands, so also by the busiest file in Hotspots. The same floors shown again don't count.
- If the step back would take her into the building behind her, she steps sideways instead.
- The spec doesn't describe these moves. The sizes and times are mine: `LOOK_S` and `STEP_BACK` in `scene.ts`, `greet()` in `stage.ts`.
- Also fixed: in Blast radius she turned towards the Minotaur from where she stood before, not from where she stands now.

**Known limits**
- If linking takes under a second or so, the wave is cut short or not seen.
- The step is 0.7 units at any zoom, so from far out, where she is drawn bigger, it is small on screen.
- "Refresh from GitHub" has no indexing scene, so no wave.

**Migrations to run:** none.

**Not tested**
- How it looks: starting a dev server was refused again. `preview.html?stage=indexing&built=1&reduced=0` shows the wave; for the other two, play a thread and pick a file in Blast radius. Please check that the head tilt can be seen from behind, as she turns her back to the camera to look at the building.
- How long linking takes on a real repo, and frame rate on a real device.
- All checks passed: 46 files and 226 frontend tests in one command, 415 backend tests, both linters and the build.

## 12.4 Drawbridge and portrait (24 Dec 2026)

**What changed**
- **Drawbridge.** In 3D, an entry file's building has a lowered drawbridge at its front: two posts, a plank deck and two chains. It shows on the islands and on a folder's plate. Ariadne stands at its foot, and roads and the thread start there.
- **Portrait.** The Ask panel now starts with a small pixel portrait of Ariadne and the title "Ask Ariadne". A line in the thread's colour runs from the yarn ball in her hand along the header. The header shows in Thread mode only, and not while code is open in the panel.
- Entry buildings that look the same share one batch. In the tests with 300 files, 12 drawbridges draw in as many calls as 6, and the limit of 700 calls still holds.

**Decisions to check**
- The drawbridge goes on the files that already get the gold spire: each folder's front-door file, and names like `main.py` and `app.py`. So a repo has several.
- Guild halls get one too. Most `__init__.py` and `index.js` files have no classes, so they are guild halls, not keeps. Other entry buildings, such as a README's library, keep only the spire.
- Square keeps (Java-style islands) get none: their corner faces the front.
- It is always down and never moves, so reduced motion needs no special case.
- The doorstep of an entry keep is 0.4 units further out than before, and of a small entry hall too. The layout didn't change.
- The spec describes neither the drawbridge nor the portrait. The shapes, the words "Ask Ariadne" and the portrait's `mid` background are mine. The pixels are the text grid in `Portrait.tsx`.
- The Legend doesn't mention the drawbridge, as it doesn't mention the spire.

**Migrations to run:** none.

**Not tested**
- How it looks: not opened in a browser, as earlier runs were refused a dev server. Please check the portrait's face, the header on a phone, and a guild hall's drawbridge, which stands in front of its market stalls.
- From reading the code, a square keep's door seems to be hidden inside its corner. That was so before this step, and I left it.
- Frame rate on a real device; only the draw calls are counted.
- All checks passed: 47 files and 230 frontend tests in one command, 415 backend tests, both linters and the build.
- `backend/probe_scratch.py` was already there, untracked, when this run started. I didn't open, change or commit it.

## Review in a real browser and database (24 Dec 2026)

Run against Postgres with all 12 migrations, PostgREST, the real backend, and GitHub's API played from clones of real
repos (itsdangerous, flask, spring-petclinic, the-art-of-command-line). Embeddings and the LLM were stand-ins.

**Works**
- `011` and `012` run, twice too. A refresh gives the same nodes and edges as a fresh build; one whose swap failed halfway left the old city as it was, and the retry worked.
- Routes of petclinic (17) and flask (18) all lead to their handlers. Pull request 442 of itsdangerous finds `Serializer.loads`.
- The clip records (17 s, 3.4 MB in Chromium), the picture saves, and shared links, the chip and `?dev=1` show as meant, on a phone's width too.

**Fixed**
- Ariadne's portrait had a black face in production builds only: Tailwind drops colours that no class name uses.
- A second question's answer was written below the edge of the panel. It now comes to the top; on a phone, the page does.
- In 3D, the islands a pull request or a comparison marks could be under clouds. They are clear while the marks show.
- The 3D words for "added", "removed" and "changed" have their colour. A long function name no longer runs out of its button.

**Not checked:** Gemini, GitHub's live API, Supabase itself, Firefox and Safari, frame rate on a real device.
