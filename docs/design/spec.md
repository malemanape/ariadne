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
| Labels (12 px, uppercase, 1.2 px tracking), headings, plaques, chips | Space Grotesk 600–700 |
| Questions, answers, explanations | Inter 400 / 600 |
| The "Ariadne" wordmark only | Silkscreen |
| Code | JetBrains Mono |

## The pixel look

1. Render the scene at 1/pixel of the canvas size (pixel size 2 by default; a 1–4 control in the top bar). Multiply by
   `devicePixelRatio` so size 2 looks the same on every screen.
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

Keep: gold stairs = inheritance (parent floor up to each child floor); white strings = calls (sagging between desks,
across floors too); curtains = private functions (`_name`); a banner and rug in each class's colour; windows show the
mood's sky; the visited desk glows `thread` with Ariadne beside it.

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

Flow beads along the thread from caller to callee; a keep pulses when Ariadne arrives; blast rings spread hop by hop;
hot keeps breathe at night; waterfalls flow, vines sway, islands drift slightly, clouds pass. Rope bridges sway.

## Screens and flow

Start, Indexing, Archipelago, One folder, Inside a building, The code, The answer. Every screen has a way forward and
a way back; Problem covers repos that can't be read.

| Screen | Render | UI on top |
| --- | --- | --- |
| Start | `screens/start.png` | Card: "Understand any codebase", repo link field, "Build the city", example repo chips |
| Indexing | `screens/indexing.png` | Steps fetch, parse, embed, link (done / now / waiting), a file count bar, "Explore the city so far" |
| Problem | `screens/problem.png` | One sentence why, other common reasons, "Try another link", "Open an example" |
| Archipelago | `screens/archipelago.png` | Island labels; key for bridges and building types; "Fly to an island" |
| One folder | `screens/island-close-up.png` | Folder name, "Back", bridge signposts ("→ docs") |
| Inside a keep / library | `screens/inside-keep.png`, `screens/inside-library.png` | Floor labels, the key, "Open code" |
| The answer | `screens/thread-golden-hour.png` | Ask panel with the thread steps; plaque on the reached floor; yarn ribbon with knots and play controls |
| Hotspots, Blast radius | `screens/hotspots-night.png`, `screens/blast-radius-dusk.png` | Commit bars per file; first-hop list with reasons |
| Routes | `screens/routes-as-gates.png` | Gate labels coloured by method; a short key |

### Shared parts

- Top bar: wordmark, repo chip, mode tabs (Thread, Hotspots, Blast radius, each with its mood colour), 2D / 3D toggle,
  pixel-size control.
- Plaque: `ink` card, `bg` text, offset shadow in the mode colour; small label line above the name.
- Yarn ribbon: one stat ("Step 4 of 5 · Signer.unsign() in signer.py"), knots for progress, previous / pause / next.
- Hover card: name, one-line summary (the cached summary), counts or line count, "Open code".
- Code panel: file and name, the code with cited lines highlighted (`plum` background, `thread` left bar),
  "Play the thread", "Back".

### The 2D view

Same palette and fonts. File cards in `navy`; the thread in 4 px `thread` with numbered step badges; other imports
2 px `stone`. Hover or focus a file: its edges light up and pulse with flowing dashes from importer to imported
(thread edges `thread`, others `blue`), the file gets a soft pulse, others fade to 0.3, and the hover card follows it.
Switching 2D / 3D keeps the same step selected.

Sample data on all screens comes from pallets/itsdangerous and the FastAPI full-stack template.
