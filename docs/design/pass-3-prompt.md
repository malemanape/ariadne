Build "Design pass 3" from docs/design/spec.md. Read that section first, then the mockups it names in
docs/design/mockups/ and the renders in docs/design/screens/. Reuse the 3D builders in
docs/design/pixel-smooth-scenes.html (`pennant`, `guildhall`, `blueprintOffice`, `vault`, `windmill`, `theatre`,
`dyeworks`, `trainingYard`; the stepping stones under `paths`; the mist clearing under `fogt`; districts under
`scene === 'districts'`).

Work on a new branch `feat/design-pass-3` from main. The new design files (docs/design/spec.md, mockups/, screens/,
pixel-smooth-scenes.html and this prompt) are uncommitted in the working tree: commit them first as
"docs(design): design pass 3". Then do these in order, one commit per item, running the frontend build and tests (and
backend tests if you touch the backend) before each commit:

1. Building categories: decide each file's category from the parsed nodes and the file name, as the spec's table and
   order say. Put it on the /map file entry (backend) with tests, so 2D, 3D and the list agree.
2. The new buildings and language pennants in 3D, the Key and hover card updated. In 2D, show the category as the
   card's small icon.
3. Always connected: stepping stones to the parent island, bridges and stones curving around islands, Ariadne walking
   the stones on a thread.
4. Districts for big islands in layout.ts (tested), with ground patches, curbs, name plates and streets.
5. Clouds clearing on open, then the details coming in; reduced motion respected.

Rules: the graph and categories come from tree-sitter and file names, never the LLM. Text is always HTML, never
pixelated. Keyboard reachable with visible focus. Don't read or print .env.

When all items are done and the build and tests pass, don't push (the push and the pull request run after you).
Write the pull request description to `.pr-body.md` at the repo root and don't commit it: list each item with what
changed, and anything you skipped or couldn't finish and why.
