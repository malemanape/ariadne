Build "Design pass 4" from docs/design/spec.md. Read that section first, then the mockups it names in
docs/design/mockups/ and the renders in docs/design/screens/ (including the three as-built-dec15 screenshots of what
is wrong now). Reuse the 3D code in docs/design/pixel-smooth-scenes.html: `skyMat`, `cloud`, the bounce light,
`islandRich` (undersides, falls), `tree` and `TREE_KINDS`, `workshop`, `house`, `crate`, the `plate` and `plate-big`
scenes, the `regions` scene, `butterfly`, `skyWhale`, `dragon`.

Work on a new branch `feat/design-pass-4` from main. The new design files (docs/design/spec.md, mockups/, screens/,
pixel-smooth-scenes.html and this prompt) are uncommitted in the working tree: commit them first as
"docs(design): design pass 4". Then do these in order, one commit per item, running the frontend build and tests (and
backend tests if you touch the backend) before each commit:

1. Fixes from the app as built: islands hug their buildings, districts on the ground, small folders as a corner or
   dock on the parent island, bigger flat stepping stones, the start island clear of mist, puffy mist.
2. Controls: pan on drag, zoom to pointer, limited tilt, no auto-rotate, turn buttons and Q / E, the on-screen dock
   with Home, the "How to move" card, the keyboard map, Tab focus through islands and buildings with announcements.
3. Presenter mode (P and a button) and the Less scenery toggle.
4. The sky that follows the horizon, the cloud sea, detailed clouds, the bounce light, long waterfalls; golden, night
   and dusk versions.
5. Island undersides (four styles by folder hash) and the six tree kinds.
6. Detailed workshop, house and crate.
7. Opening a folder: fly in, fade the island, raise the city plate (lots, streets, lamps, park behind the entry,
   Ariadne at the entry, names on top), Esc back out, gates with signposts to neighbouring folders.
8. Big folders on the plate: districts for 26–120 files, walled blocks over 120 that open as their own plate.
9. Threads across folders: pull back, arc island to island, fly into the next plate.
10. Scaling: regions over ~1,500 files, simple far islands, instanced buildings, the label budget, the slow-device
    order, the "which part to build first" prompt over ~20,000 files.
11. Critters: butterflies, birds, fireflies at night, the sky whale and the dragon, never over labels or the thread,
    off with reduced motion, presenter mode and on slow devices.

Rules: the graph comes from tree-sitter, never the LLM. Text is always HTML, never pixelated. Keyboard reachable with
visible focus. Respect prefers-reduced-motion. Same seed, same world: a repo always looks the same. Don't read or print
.env.

When all items are done and the build and tests pass, don't push (the push and the pull request run after you).
Write the pull request description to `.pr-body.md` at the repo root and don't commit it: list each item with what
changed, and anything you skipped or couldn't finish and why.
