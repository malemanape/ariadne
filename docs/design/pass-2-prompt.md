Build "Design pass 2 (Dec 14)" from docs/design/spec.md. Read that section first, then each mockup it names in
docs/design/mockups/ and the renders in docs/design/screens/. For the 3D parts, reuse the code in
docs/design/pixel-smooth-scenes.html (`?scene=leaf&hl=1` for the thread, `?scene=archipelago&fog=1` for the mist,
`daedalus()` for the new wings).

Work on a new branch `feat/design-pass-2` from main. The new design files (docs/design/spec.md, mockups/, screens/,
pixel-smooth-scenes.html and this prompt) are uncommitted in the working tree: commit them first as
"docs(design): design pass 2". Then do it in this order, one commit per item, running the
frontend build and tests (and backend tests if you touch the backend) before each commit:

1. The thread stands out (3D first, then the same rules in 2D: thick, outlined, knots on top, current knot pulses,
   hover and click, Focus with F, ← → keys).
2. Collapsible side panel (48 px rail).
3. Explore: breadcrumb, Search button, Explored counter, fog over unexplored folders, corner map.
4. Jump to (Ctrl K / Cmd K), using the /map data already in the client.
5. The answer: "Based on N pieces of code in M files" (click to highlight) and the three graph-made follow-ups.
   If the API doesn't return the retrieved chunks' files yet, add that to the answer response.
6. Indexing as the vertical stepper, with the Tip line.
7. First-visit intro (3 bubbles, Next and Skip, once, reopen from ?).
8. Empty states for Blast radius and Hotspots.
9. The calm 2D view.
10. Daedalus's new wings.

Rules: the graph comes from tree-sitter, never the LLM; the follow-ups and tips come from the graph and summaries.
Simple UI, one click, no hidden menus, real terms in plain words. Text is always HTML, never pixelated. Respect
prefers-reduced-motion. Keyboard reachable with visible focus. Don't read or print .env.

When all items are done and the build and tests pass, push the branch and open a pull request against main with
`gh pr create`, titled "Design pass 2: the thread stands out, explore, jump to, intro". In the body, list each item
with what changed and anything you skipped or couldn't finish and why. Don't merge it.
