# Ariadne design spec

The look and behaviour Phase 7 and the UI work in Stage B build toward. The source is the Claude Design canvas
"Ariadne smooth pixel 3D" (https://claude.ai/artifact/YY9Bn5CnT1GDNHACMWXQCh, owner access only). This file,
`screens/` and `pixel-smooth-scenes.html` carry everything it decides, so the canvas is never needed to build.

- `screens/*.png`: real renders of every designed scene (no UI on top; the UI is described below).
- `pixel-smooth-scenes.html`: the working prototype that made them. Open it in a browser; its header comment lists the
  URL parameters. Reuse its builders and the pixel pass; it is design code, so restructure freely.

## Principles

1. Structure comes from parsing, never the LLM. Every visual detail that looks like data is data.
2. Meaning before decoration. Decoration (shelves, critters, clouds) never carries meaning and is labelled as such.
3. The thread is always the brightest, fastest thing on screen. Nothing decorative moves faster or glows brighter.
4. Calm where people read: the 2D graph, panels and answers stay quiet; the 3D scene carries the personality.
5. Every view has a key: a short "this means that" list, plus small labels pointing at one example of each.
6. Reduced motion: nothing moves; pulses become steady highlights.
7. Touch targets at least 44 px; text contrast at least 4.5:1; every hover state is also reachable by keyboard focus.

## Palette

Sweetie 16 plus warm ramps (26 colours). The pixel pass snaps every rendered pixel to these.

| Name | Hex | Name | Hex | Name | Hex |
| --- | --- | --- | --- | --- | --- |
| bg | #1a1c2c | plum | #5d275d | wine | #b13e53 |
| thread | #ef7d57 | impact | #ffcd75 | lime | #a7f070 |
| green | #38b764 | teal | #257179 | navy | #29366f |
| blue | #3b5dc9 | sky | #41a6f6 | glow | #73eff7 |
| ink | #f4f4f4 | light | #94b0c2 | stone | #566c86 |
| slate | #333c57 | skin | #e8b796 | cream | #fff1c1 |
| sand | #d9a066 | terra | #a8604a | brown | #7a3f3a |
| dusk | #8a4f6b | sunset | #f2a65a | mid | #7590ab |
| deep | #3e2b3f | | | | |

UI roles: page `bg`, panels `navy` with a 2 px `ink` border and a 4 px `bg` offset shadow; primary buttons `thread` with
`bg` text; secondary text `light` (#94b0c2) or #c9d6e0 on navy; the thread and the current step are always `thread`.

## Type

| Use | Font |
| --- | --- |
| Labels (13 px, uppercase, 1.2 px tracking), headings, plaques, chips, names in the 3D view | Space Grotesk 600–700 |
| Questions, answers, explanations | Inter 400 / 600 |
| The "Ariadne" wordmark only | Silkscreen |
| Code | JetBrains Mono |

Sizes: labels at least 13 px, body text at least 14 px. No pixel or monospace font anywhere else (code and the
wordmark only).

Text is always HTML at full resolution: every label, plaque, key and panel sits on top of the canvas and follows its
point in the scene. Nothing with words in it is rendered into the 3D scene, where the pixel pass would blur it.
Where two names in the 3D view would cover each other, the less important one hides until you zoom in.

## The pixel look

1. Render the scene at a fixed pixel size: one rendered pixel is 1.5 CSS pixels (so 1.5 × `devicePixelRatio` device
   pixels), the same on every screen. There is no control for it.
2. Shapes are smooth (cylinders, cones, spheres, lathe curves), not cubes. Lambert materials; hard (basic) shadows.
3. Light: hemisphere sky light, a warm low sun from the front left, a cool rim light from behind.
4. Pass: convert to sRGB, add a 4x4 Bayer offset (spread 0.07), snap to the nearest palette colour (weights 2, 4, 3),
   then dark outlines where depth jumps by more than 0.004. Scale up with `image-rendering: pixelated`.

## Moods (one per mode)

| Mode | Sky | Light | What glows |
| --- | --- | --- | --- |
| Map, tour, thread | navy, plum, wine, thread, impact, cream (golden hour) | warm low sun | the floor the thread reached |
| Hotspots | bg, navy, blue, teal (night, stars, moon) | cool and dim, plus Ariadne's lantern | windows by commit count, fireflies |
| Blast radius | deep, plum, wine, terra, thread (dusk) | red low sun | rings: origin (thread) and may be affected (impact) |

## The world

### Folders are islands

- Each island: the tiled plaza on top (checkered stone/mid), a grassy rim, an uneven rock underneath.
- Each island gets its own mix of vines, waterfalls, bushes, trees, boulders and flowers from a fixed seed, so a repo
  always looks the same.
- Top folders are islands; subfolders are islands up to 2 levels deep; deeper ones are walled districts on the parent.
- Single-child folder chains collapse into one island (`src/main/java/com/acme`).
- The front-door file (`__init__.py`, `index.js`, `README.md`) stands at the island's centre with a spire.
- Monorepo packages get a cluster each. Submodules are a far island with a ferry dock, not fetched.
- Zoomed out, islands become labelled shapes (level of detail).

### Bridges and roads

- Imports within a folder are roads on the plaza.
- Imports across folders are bridges: rope (1), wood (2 to 9), stone (10 or more).
- Routes are gates on the island rim, banner blue for GET, green for POST, with a sand road to the handler's keep.

### Buildings

| File | Building | Floors and rooms |
| --- | --- | --- |
| Code | Keep (round tower; square for Java-style islands) | floors = classes, desks = functions |
| Docs (`.md`) | Library (gabled hall, columns, round window) | floors = top headings, tables = sections |
| Skill (`SKILL.md`) | Library with a banner; its island is a walled compound | as docs |
| Config (`.yaml`, `.json`, `.toml`) | Workshop with a chimney | top-level keys |
| Other text | Plain house | none |
| Binary | Sealed crate | none |

### Interiors (cutaways)

Keep: gold stairs = inheritance (parent floor up to each child floor); thin white strings = calls (sagging between
desks, across floors too; only the hovered or open desk's by default, all with "Show all calls"; one small bead runs
from caller to callee); curtains = private functions (`_name`); a banner and rug in each class's colour; windows show the
mood's sky; the visited desk glows `thread` with Ariadne beside it.

A crowded floor gets a second ring of desks, then the whole keep grows wider (up to twice), inside and out. Click a
floor (or its name) to look at it: the other floors fade and the camera moves there. Every desk shows a highlight
and its name on hover, and opens its code on click. When floors would hide one another, the building opens on one
floor at a time.

Library: tables = sections; locked chests = code blocks; framed paintings = embedded images; arched doorways = links;
the cited section's table holds an open book and Ariadne; shelves are decoration only.

## Characters

| Character | Job | Appears |
| --- | --- | --- |
| Ariadne | The guide; holds the thread | Walks the thread step by step; leads the tour; stands at visited desks; holds a lantern by the hottest keep at night; her yarn ball shrinks as the thread grows |
| The Minotaur | Marks where a change starts | Blast radius only: stands at the origin keep with a labrys (double axe); the rings roll out when he brings it down |
| Daedalus | The builder | Start screen (waits with a blueprint); indexing (keeps rise in scaffolding); flies off when done |
| Critters | Life only | Birds at golden hour, fireflies at night; none move with reduced motion |

## Motion

Flow beads along the thread from caller to callee; while a thread plays, the camera eases to each keep it reaches
(a drag takes over) and anything in front of that keep turns see-through, so Ariadne is never hidden; she never
shrinks below about 76 px on screen; a keep pulses when Ariadne arrives; blast rings spread hop by hop;
hot keeps breathe at night; waterfalls flow, vines sway, islands drift slightly, clouds pass. Rope bridges sway.

## Moving between levels

Archipelago, then one island (the camera glides to its plaza), then inside a building, with "Back" at every level
(Escape too) and the 2D graph one click away.

- Entering a building: the camera holds still while the front walls, the roof and anything standing in front of the
  building fade out (0.4 s). The floors, desks and back wall are already there, built to the building's own size and
  turned to face the camera, so you see the inside in place. Only then does the camera zoom in, at the same angle.
  Fade first, then move: never both at once.
- Leaving: the walls fade back in (0.4 s) while the camera holds still; then the camera moves out.
- Focusing a floor works the same way: the other floors fade, then the camera moves.
- Reduced motion: the walls switch at once and the view cuts straight to the zoomed-in shot.

## Screens and flow

Start, Indexing, Archipelago, One folder, Inside a building, The code, The answer. Every screen has a way forward and
a way back; Problem covers repos that can't be read.

| Screen | Render | UI on top |
| --- | --- | --- |
| Start | `screens/start.png` | Card on the right (below the island on narrow screens), the island and Daedalus to its left: "Understand any codebase", repo link field, "Build the city", example repo chips |
| Indexing | `screens/indexing.png` | Steps fetch, parse, embed, link (done / now / waiting), a file count bar, "Explore the city so far" |
| Problem | `screens/problem.png` | One sentence why, other common reasons, "Try another link", "Open an example" |
| Archipelago | `screens/archipelago.png` | Island labels; key for bridges and building types; "Fly to an island" |
| One folder | `screens/island-close-up.png` | Folder name, "Back", bridge signposts ("→ docs") |
| Inside a keep / library | `screens/inside-keep.png`, `screens/inside-library.png` | Floor labels, the key, "Open code" |
| The answer | `screens/thread-golden-hour.png` | Ask panel with the thread steps (number, function, file; the current one highlighted; click to go there) above the answer (markdown, collapsible; citation badges jump to their step); plaque on the reached keep naming the function; yarn ribbon under the view with knots and play controls |
| Hotspots, Blast radius | `screens/hotspots-night.png`, `screens/blast-radius-dusk.png` | Commit bars per file; first-hop list with reasons |
| Routes | `screens/routes-as-gates.png` | Gate labels coloured by method; a short key |

### Shared parts

- Layout: the top bar; under it the view (2D, 3D or list) fills the rest of the height, beside a fixed side column
  (about 360 px) that holds the ask panel, the mode's panel or the code. Panels never cover the scene; the interior
  key opens from a "Key" button.
- Top bar: wordmark, repo chip, mode tabs (Thread, Hotspots, Blast radius, each with its mood colour; one at a time,
  the same in 2D, 3D and list), 2D / 3D / List toggle.
- Plaque: `ink` card, `bg` text, offset shadow in the mode colour; small label line above the name.
- Yarn ribbon: one stat ("Step 4 of 5 · Signer.unsign() in signer.py"), knots for progress, previous / pause / next.
- Hover card: name, one-line summary (the cached summary), counts or line count, "Open code".
- Code panel: file and name, the code with cited lines highlighted (`plum` background, `thread` left bar),
  "Play the thread", "Back".

### The 2D view

Same palette and fonts. Files grouped by folder (functions by file), linked ones left to right; the view first fits
every node. Cards show the file name (the path is in the hover card). No name is ever drawn under 12 px: zoomed out,
only the folder labels, the entry file, the 10 most-connected files and whatever is on the thread, hovered or selected
keep a name; other cards show a dot in their language's colour. While a thread shows, other edges dim. File cards in `navy`; the thread in 4 px `thread` with numbered step badges; other imports
2 px `stone`. Hover or focus a file: its edges light up and pulse with flowing dashes from importer to imported
(thread edges `thread`, others `blue`), the file gets a soft pulse, others fade to 0.3, and the hover card follows it.
Switching 2D / 3D keeps the same step selected.

Sample data on all screens comes from pallets/itsdangerous and the FastAPI full-stack template.

## Design pass 2 (Dec 14)

Audience: people learning to code. Keep every screen simple: one click to do a thing, no hidden menus, nothing
behind a hover that you need. Use the real terms (file, folder, class, function, import, call) in plain, direct
words; don't talk down. The interactive mockups are in `mockups/*.dc.html` (HTML with a small `DCLogic` class at the
bottom; `{{name}}` values come from its `renderVals()`, `sc-for` / `sc-if` are loops and conditionals, `/_blob/...`
images are the renders in `screens/`). Read them for layout, copy, sizes and behaviour; build them in our React code.

### The thread stands out (`screens/thread-stands-out.png`, `mockups/ThreadFocus.dc.html`)

The current answer's thread must never blend into the floor.

- It runs between the buildings of its steps as raised arcs (not flat on the ground): from Ariadne's yarn ball to
  step 1's building, then step to step. Each stop sits on the side of the building that faces the camera, at the
  floor of the class that holds the function.
- Thick: about 11 px on screen at the default zoom, with a dark `bg` outline (back-face shell or screen-space
  outline) so it reads on any ground or wall.
- Walked part (steps up to the current one) in `thread`, with a short `impact` glow that flows toward the current
  step (CSS dash or a moving highlight in the shader). Not walked yet: thinner and in `wine`.
- Knots: one per step, numbered, drawn on top of walls (depthTest off). Current knot is bigger, in `impact`, with a
  ring that pulses. Done knots in `thread`, upcoming in `sand`/cream.
- Where a building hides the thread, a faint line (about 45% opacity, no depth test) still shows the way.
- Hover the thread: it thickens. Hover or focus a knot: a card with "Step N · file", the function in mono and its
  one-line summary. Click a knot (or its button in the step bar, or ← →): go to that step.
- **Focus** button and the F key: dim everything except the thread (about 60% `bg` over the scene).
- Older threads stay thin and faded. Reduced motion: no flow, no pulse.
- Knots and labels are HTML over the canvas (projected positions), so they stay crisp and clickable.

### Explore (`screens/archipelago-fog.png`, `mockups/Explore.dc.html`)

- Breadcrumb under the top bar: Archipelago › src/itsdangerous › signer.py › class Signer. Every part is a link;
  the last is plain text with `aria-current`.
- A visible **Search** button with a `Ctrl K` hint at the right of the breadcrumb (see Jump to).
- **Explored** counter at the top left of the view: "2 of 6 folders · 5 of 14 files" with a thin `lime` bar. A file
  counts once you open it or a thread passes through it; keep this per repo in localStorage.
- Fog: folders you haven't opened yet sit under soft cream mist (`?scene=archipelago&fog=1` in
  `pixel-smooth-scenes.html`) and their labels read "docs · not explored". Opening one clears its mist.
- Map in the bottom-right corner of the view (168×120): one circle per top-level folder, explored ones `green`, the
  rest dashed `stone`, a `impact` box for what the camera sees. Click to fly there.

### The answer (`mockups/Answer.dc.html`)

- Under the answer: "Based on N pieces of code in M files" (the chunks retrieved). Click it to highlight those files
  in the view.
- **Next**: three follow-up buttons made from the graph, not by the LLM: "What calls `<current function>`?",
  "What breaks if this changes?" (opens Blast radius on it), "Show me inside `<file>`".

### Jump to (`mockups/JumpTo.dc.html`)

- `Ctrl K` (`Cmd K` on Mac) or the Search button opens one search box over the dimmed view. Searches file, class and
  function names from `/map` (no network call). Results: kind (CLASS / FUNCTION / FILE), name with the match
  highlighted, path. ↑ ↓ to choose, Enter to go there (the camera flies, Ariadne walks), Esc to close.

### Loading tips (`mockups/Indexing.dc.html`)

- Under the indexing steps, a **Tip** line that changes every few seconds. Start with fixed tips about using the
  app; once summaries exist, mix in real facts about this repo (biggest file, most imported file).

### First visit (`mockups/Intro.dc.html`)

- Three short speech bubbles from Ariadne on the first visit only: the city (islands are folders, buildings are
  files, floors are classes), Ask, the thread. Next and Skip are always visible; dots show progress. Remember in
  localStorage; a `?` in the top bar opens it again.

### Empty states (`mockups/BlastEmpty.dc.html`)

- Blast radius with nothing picked: "Pick a file or function to see what may break if it changes. These are the
  most imported, a good place to start:" and the 3 most-imported files as buttons ("Imported by 5 files"). Hotspots
  with nothing picked: same layout, the 3 files changed most often.

### The calm 2D view (`mockups/Graph2DCalm.dc.html`)

GitDiagram's calm order in our style. Top-down flow; folders as labelled sections; pixel-notched cards with a small
pixel icon by building type, a plain name from the summary, and the file name under it; right-angle links with an
arrowhead and a short verb label ("calls", "imports"); a dotted map background. Hover a card: it lifts, its links
flow, others fade to 0.4, and the info box shows in a fixed corner (it never covers cards). Legend in an empty
corner.

### Collapsible side panel (`mockups/ThreadCollapsed.dc.html`)

- A button collapses the side column to a 48 px rail: open, Ask, Steps (with a "4/5" badge), Code. The view slides
  over and uses the space; during playback the plaque and yarn ribbon still show the step.
- It opens by itself when there is something new (an answer, a click on a card or desk, opening code), never closes
  by itself, remembers your choice, and `]` toggles it. 200 ms slide, instant with reduced motion.

### Indexing as a vertical stepper (`mockups/Indexing.dc.html`, `screens/indexing-daedalus.png`)

- No card: phases Fetch / Parse / Embed / Link / Ready down the left over a dark gradient, each a dot on a line that
  fills `thread` as it completes; the current one has a pulsing ring; recent file names tick by under Parse. Plain
  words only ("9 files parsed", "Imports and calls connected"), never made-up numbers.

### Daedalus (`screens/character-daedalus-*.png`, `screens/start-daedalus.png`)

- Wings on his back: a curved spar with a gold tip, 12 ink/cream primary feathers and sand coverts, angled back and
  slightly out; chest straps and a hammer at his belt. Builder in `daedalus()` in `pixel-smooth-scenes.html`.

## Design pass 3 (Dec 14): buildings by job, always connected, districts, clouds clearing

Mockups in `mockups/` (Buildings, CloudsClear, Districts, Walkways); renders in `screens/`; 3D code in
`pixel-smooth-scenes.html` (`?scene=stack`, `?scene=districts`, `?scene=archipelago&fog=1&paths=1&fogt=0..1`).

### Buildings by job (`screens/buildings-by-job.png`, `mockups/Buildings.dc.html`)

The building shows what a file does; a pennant on the roof in the language's colour shows the language. The
category comes from the parser and the file name, never the LLM, so a file always gets the same building.

| Category | Files | Building (builder in the prototype) | Inside |
| --- | --- | --- | --- |
| Classes | any code file with at least one class | Keep (`keep`); the keep's own flag takes the language colour | floors = classes, desks = functions |
| Functions only | code files with functions and no classes (Go, C, Bash helpers, utility modules) | Guild hall (`guildhall`): long, low, a stall per function | one stall per function |
| Types | `.d.ts`, `.h`/`.hpp`, files with only interfaces, types, enums or protocols | Drawing office (`blueprintOffice`) | one plan per declaration |
| Data | `.sql`, files under `migrations/` | Vault (`vault`), half sunk, round iron door | shelves = tables, ledgers = queries (sections for now) |
| Scripts | `.sh`, `.bash`, `Makefile`, `Dockerfile` | Windmill (`windmill`); sails turn slowly | steps in order |
| Pages | `.html`, `.vue`, `.svelte` | Theatre (`theatre`) | scenes = sections |
| Styles | `.css`, `.scss` | Dye works (`dyeworks`) | one vat per section |
| Tests | `test_*.py`, `*_test.py`, `*.test.ts(x)`, `*.spec.ts(x)`, `*_test.go`, `*Test.java`, `*Tests.cs`, `*_spec.rb`, files under `tests/` or `__tests__/` | Training yard (`trainingYard`) | one dummy per test function |
| Config | YAML, JSON, TOML, INI, XML | Workshop | as now |
| Docs, skills | Markdown, notebooks | Library | as now |
| Binary / other | | Crate / house | as now |

Order of checks: test → types → data → scripts → pages → styles → config → docs → classes → functions only. Pennant
colours (Sweetie 16): Python `blue`, Java `sunset`, Kotlin `dusk`, TypeScript `sky`, JavaScript `impact`, Go `glow`,
Rust `terra`, C `stone`, C++ `navy`, C# `plum`, Swift `thread`, Ruby `wine`, PHP `mid`, Bash `lime`, SQL `teal`,
HTML `thread`, CSS `sky`. Pennants use an unlit material so the colour reads exactly. The 3D Key lists the buildings;
the hover card says "Guild hall · functions only · Go".

### Always connected (`screens/walkways.png`, `mockups/Walkways.dc.html`)

- Every island gets **stepping stones** (small floating stone slabs, slight arc) to its parent folder's island,
  whether or not anything imports across. Nothing floats alone.
- Import bridges stay on top: rope (1 import), wood (2–9), stone (10+). Where an import bridge already joins an
  island to its parent, skip the stones.
- Bridges and stones **curve around** islands in the way instead of passing over them.
- Ariadne walks the stones when a thread moves between folders with no import between them.

### Big folders: districts (`screens/districts.png`, `mockups/Districts.dc.html`)

- Over about 15 files, an island splits into districts: one per subfolder, or by building category when the folder is
  flat. Each district: a round patch of its own ground colour, a curb, a name plate ("api/ · 12 files").
- Streets (sand) run from the entry file in the middle to each district. Buildings inside a district pack as now.
- Zoomed out, district names show and small buildings may drop detail; zoomed in, the buildings.
- Keep `layout.ts` deterministic and tested: the same repo always gets the same districts.

### Clouds clearing (`screens/clouds-clearing-0..3.png`, `mockups/CloudsClear.dc.html`)

- Opening an unexplored folder (click, Jump to, or a thread reaching it) clears its mist in about 900 ms: the mist
  puffs push outwards and grow (ease out), lift and fade; a ring of small `impact` sparks rides the edge of the push.
- Then details come in: banners rise on its buildings, a few birds lift off, labels fade in.
- Reduced motion: the mist just fades in 200 ms.

## Design pass 4 (Dec 15): the city plate, a living sky, simple controls, scaling

The five checks every screen must pass: 1. pretty, 2. accessible and simple, 3. no learning curve for the controls,
4. breathtaking, 5. a healthy place to learn (gentle progress, plain encouraging words, Back always works, no scores
or streaks). Mockups in `mockups/` (OpenFolder, Controls, Review, ScaleLadder, ScaleBigPlate, ScaleRegions, LivingSky,
Undersides, CharDragon, BuiltIssues, SkyHorizon); renders in `screens/`; 3D code in `pixel-smooth-scenes.html`
(see its header for `?scene=plate`, `plate-big`, `regions`, `undersides`, `asset&a=...`, `&sky=dome`, `&clouds=1`,
`&critters=1`). Screenshots of the problems: `screens/as-built-dec15-*.png`.

### Fixes from the app as built (`mockups/BuiltIssues.dc.html`)

- An island's radius hugs its buildings plus a small rim, never a big empty field. Districts sit on the ground (the
  "classes" district was drawn below the plaza and read as a pit).
- Small folders that hold only config or a handful of files (`.vscode`, `.github/workflows`, icon folders, under ~4
  files and nothing imports them) become a corner or a dock on their parent island, not their own island.
- Stepping stones: bigger (about 0.8 across), closer together, flat, at plaza height, like a real footpath.
- The island you start on (the repo root, or the biggest island) starts clear of mist; mist is soft three-tone puffs,
  never flat see-through discs.

### Sky, clouds, horizon (`screens/horizon-*.png`, `mockups/SkyHorizon.dc.html`)

- The sky is drawn by the camera, not a flat picture: one smooth gradient whose horizon line moves with the camera's
  tilt (navy → plum → wine → thread → a warm glow at the horizon, then down into the cloud sea). See `skyMat` in the
  prototype.
- A sea of clouds far below the islands (`cloud(..., far = true)`), and a few detailed clouds between islands: flat
  bottoms, three tones (lit top, warm middle, cool shadow).
- Warm light bounces up from the cloud sea (a second, low directional light) so island undersides read.
- Night (Hotspots) and dusk (Blast radius) use the same sky and sea with their own ramps: night navy → blue → teal
  with stars and a moonlit sea; dusk deep → plum → wine → terra with a red sun.
- Waterfalls fall all the way down and disappear into the cloud sea.

### Islands: undersides and trees (`screens/undersides.png`, `screens/asset-trees.png`)

- No cone under an island: a stack of rock lumps that shrink and wander as they go down (`islandRich` in the
  prototype). Deep islands stay chunky.
- Each island gets one underside style from a hash of its folder path, so it never changes: crystals (glowing
  blue-cyan), ore (gold and copper glints), roots (thick hanging roots with leaves), moss (moss curtains and glowing
  mushrooms).
- Trees: six kinds (oak, pine, birch, autumn, willow, fruit), picked and varied (size, lean, blobs) by a seed from the
  island, so the same repo always grows the same trees.

### Assets with detail (`screens/asset-*.png`, `mockups/` asset sheet on the canvas)

- Workshop: stone footing, plank walls, a lean-to bench with an anvil, a smoking chimney, a barrel, a gear sign.
- House: timber-frame cottage, shuttered lit window, flower box, chimney; roof colour from the seed.
- Crate: a roped stack of three crates with braces, a barrel and a sack.
- Use the prototype's builders (`workshop`, `house`, `crate`, `tree`, `TREE_KINDS`). The other buildings keep their
  current models for now; a remodel pass comes later.

### Opening a folder: the city plate (`screens/city-plate.png`, `mockups/OpenFolder.dc.html`)

- Click an island (or open a folder from Jump to, the breadcrumb or a thread): the camera flies in (600 ms), the
  island fades while its city plate rises into place (400 ms). Esc or Back reverses it.
- The plate is the first design's look: a square board of checker tiles with a thick edge, floating over the cloud
  sea. Every file is a building with its name on top, always readable. The entry file stands in the middle; the other
  files sit on lots along two streets each way, with lamps where streets cross, trees of mixed kinds and flower beds.
- Lot order: tall buildings on the side corners, low ones front and back; the lot straight behind the entry is always
  a park with a fountain, so nothing is ever hidden. Ariadne waits by the entry.
- Leaving a plate: each edge facing a neighbouring folder has a gate with a signpost ("→ src-tauri"). Click it to fly
  across to that folder's plate without going back out.
- Up to 25 files: one plain plate. 26–120: the plate grows and each subfolder (or each building type, if the folder is
  flat) gets a district with its own ground colour, a curb and a sign (`screens/city-plate-big.png`). Over 120: a
  subfolder shows as one walled block with its name and file count that opens as its own plate. Buildings never
  shrink below a readable size; the camera fits the plate.

### Threads across folders

- On a plate, the thread walks building to building as now (thick, outlined, knots on top).
- When the next step is in another folder, the camera pulls back to the islands for a moment, the thread draws as an
  arc from island to island, then it flies into the next folder's plate. One arc per jump; the step list never changes.
- At the region level a thread that spans regions shows as one arc per jump between regions with a step count.

### Scaling (`mockups/ScaleLadder.dc.html`, `screens/regions.png`)

- Four levels, one at a time: regions → islands → a folder's city plate → inside a building. Small repos skip levels
  they don't need (a 20-file repo starts at islands).
- Over about 1,500 files, top folders become regions: a cluster of simple islands on its own cloud bank, one label
  with a file count. Far islands draw as a few plain roofs, no props.
- Performance: same-type buildings drawn as one instanced batch; at most ~40 labels on screen, picked by hovered, on
  the thread, landmarks, then biggest. On a slow device, drop in this order: critters, cloud sea density, underside
  detail, far islands. Repos over ~20,000 files: Ariadne asks which part to build first.
- Ctrl K and the breadcrumb work at every level.

### A living sky (`screens/living-sky.png`, `screens/dragon-*.png`, `mockups/CharDragon.dc.html`)

- Butterflies near trees, a small flock of birds, fireflies at night.
- A sky whale swimming slowly far behind the islands, now and then (`skyWhale`).
- A dragon gliding over now and then (`dragon`): a serpent with wings: S-curved body tapering to a spade tail, spine
  plates, a gold scaled belly, a horned head with a jaw and frills, bat wings on four finger bones, small clawed
  forelegs. Wings beat slowly, the body ripples.
- Critters never pass in front of labels or the thread, never take clicks, and are off with reduced motion, in
  presenter mode and on slow devices.

### Controls and accessibility (`mockups/Controls.dc.html`, `mockups/Review.dc.html`)

- Five controls, shown in a small "How to move" card the first time and behind a `?` after: drag to move (pan, like a
  map), scroll or pinch to zoom toward the pointer, click to open, Esc or Back to go up, turn buttons.
- The view starts still: no auto-rotate. Tilt limited to about 25°–60° so the camera never flips under the islands.
  Rotation only from the turn buttons or Q / E (45° steps), or right-drag.
- On-screen dock, bottom right: zoom in, zoom out, turn left, turn right, Home (show everything). 44 px targets.
- Keyboard: arrows or WASD pan, + / − zoom, Q / E turn, Home or 0 show everything, Tab moves between islands and
  buildings with a visible focus ring and its label, Enter opens, Esc goes back. Thread steps move to , and . and
  Page Up / Page Down (clickers send those); ← → keep working when the camera keys aren't in use.
- Presenter mode (P, and a button): no auto-rotate, no drag, labels 1.25×, panels hidden except the plaque and yarn
  ribbon, critters off, the camera frames each step smoothly, the cursor hides after 2 s idle.
- Less scenery toggle (for experts): hides critters, clouds between islands and props.
- Accessibility: text at least 14 px with 4.5:1 contrast, focus rings everywhere, colour never alone (icons, shapes,
  letters too), aria-live announces what opened ("Opened src: 17 files"), reduced motion turns flights into fades,
  and everything stays reachable in the List view.
