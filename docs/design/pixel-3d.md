# Pixel 3D: design direction

Status: exploration. A standalone prototype lives next to this note (`pixel-3d-prototype.html`); nothing here is wired into the app yet.

Open `pixel-3d-prototype.html` in a browser (it loads three.js from a CDN, so it needs internet). Drag to orbit, scroll to zoom, hover a building, press **Play thread**, or **click a building to step inside** (Esc or "Back to the map" to leave; "Blast radius of this file" from there). It uses sample data, not the API.

![Overview](pixel-3d-overview.png)

![Inside signer.py: one floor per class, one room per function](pixel-3d-inside.png)

![The thread passes through want_bytes(): visited floors light up white](pixel-3d-visited.png)

![Inside signer.py after the thread: the Signer.unsign room glows and Ariadne stands at its desk](pixel-3d-visited-room.png)

| Ariadne walking the thread (zoomed in) | Blast radius of `encoding.py` |
|---|---|
| ![Thread playing](pixel-3d-thread.png) | ![Blast radius](pixel-3d-blast-radius.png) |

## The idea

The codebase is the Labyrinth; Ariadne hands you the thread. A pixel-art 3D view makes that literal: folders are stone platforms, files are voxel towers, imports are paths on the floor, and an answer's thread is a glowing red yarn line you can watch travel from tower to tower.

It's an optional **3D view** next to the 2D graph, not a replacement. 2D stays the working view (readable labels, no occlusion); 3D is the "see the shape of the repo" view and the demo moment.

## Look

- **Pixel rendering, real 3D.** Render the WebGL scene at 1/2 to 1/6 of screen resolution and scale it up with `image-rendering: pixelated`. Geometry stays real 3D (orbit, zoom), but every frame comes out as chunky pixels. One "pixel size" setting controls it.
- **Isometric camera.** Orthographic camera at the classic isometric angle, so it reads like a pixel-art game map rather than a perspective render.
- **Toon shading in 3 bands.** `MeshToonMaterial` with a 3-step gradient (nearest filtering): flat faces, hard light steps, no smooth gradients. Plus 1px dark outlines on towers.
- **Limited palette.** The 16-color Sweetie 16 palette. Neutral slate and blue for structure; two accents keep their jobs from the 2D app:
  - **Thread:** `#ef7d57` (warm orange-red, the yarn)
  - **Blast radius:** `#ffcd75` (amber), dimmer with each hop
- **Pixel font.** Silkscreen (Google Fonts) for HUD and labels, used large: it's hard to read below 12px.
- **HUD as UI chrome.** Flat panels with a 2px light border and a hard 2px drop shadow, like a game menu. No rounded corners, no blur.

## Mapping code to the scene

| Code | Scene |
|---|---|
| Folder | Checkered stone platform with torches at the corners and a name plaque |
| File | Voxel keep with windows on every floor, a door, battlements and a banner |
| Class | A **floor** of its file's keep (the ground floor holds the file's top-level functions) |
| Function / method | A **room** on its class's floor: a desk with a lamp (blue: public, plum: `_private`, grey: `__dunder__`) |
| Entry point (`__init__.py`, `main.py`, …) | Keep with a spire instead of battlements: the repo's front door |
| Recent commits (hotspots) | Lit windows: the more often a file changed lately, the more windows glow cyan |
| Import | Floor path between towers, drawn as Manhattan (right-angle) steps, pixel-style |
| Stepping inside | Click a keep: the camera glides in, other keeps turn to ghosts, and the keep opens as a dollhouse cutaway: floors spread apart, a plaque per class, a room per function, and a side panel listing them |
| Ariadne visits a room | Each thread step names a function. On arrival the windows of its floor (its class, or the ground floor for a top-level function) turn white and a plaque above the keep names it. Step inside a visited keep and that room's desk glows thread-red with a small Ariadne beside it |
| Thread step | Keep turns the thread color; **Ariadne**, a small voxel figure with a ball of red thread, walks the floor path to the next one and the yarn appears behind her |
| Blast radius | Root tower pulses; affected towers turn amber, fading with hops |

## Interactions

- Drag to orbit, scroll to zoom. A slow auto-rotate when idle.
- Hover a tower for a pixel tooltip: path and lines.
- Click a tower: same side panel as the 2D view (code, summary, blast radius).
- "Play thread" steps through an answer exactly like the 2D thread player.

## Accessibility

- `prefers-reduced-motion`: no auto-rotate, no traveling spark; the whole thread shows at once (same rule as the 2D player).
- Every action stays available in the 2D view, which is the accessible default. The 3D view is an enhancement.
- Pixel font only for short labels; long text (code, answers, summaries) stays in the normal UI font.

## Bringing it into the app (later)

- Add `three` (and possibly `@react-three/fiber`) to the frontend; run `npm install` on the dev machine.
- New `Graph3D.tsx` that takes the same `{nodes, edges}` JSON from `GET /repos/{id}/graph`, plus the same `thread`, `step` and `impact` props as `Graph.tsx`, so the thread player and blast radius work unchanged.
- A 2D / 3D toggle next to Files / Functions.
- Layout: group files by folder into platforms, grid inside each platform. No physics, so it stays stable between visits.

## Test: smooth shapes instead of cubes

`pixel-smooth-test.html` tries the look from pixel-art explainer videos: build objects from round shapes (cylinders, cones, spheres, lathe curves), light them properly, then turn the render into pixels. It shows `signer.py` and `encoding.py` with Ariadne and her thread at golden hour.

![Voxel prototype vs the smooth test, both at pixel size 2](voxel-vs-smooth.png)

How the pixel look is made, all in code:

1. **Light.** A warm, low sun from the front left, a cool rim light from behind, soft sky light, and hard-edged shadows.
2. **Draw small.** The scene renders into a target at 1/2 of the screen size (pixel size 2).
3. **Palette and dither.** A shader rounds every pixel to a 26-colour palette (Sweetie 16 plus warm ramps), nudged by a 4x4 Bayer pattern so gradients become dithered steps instead of flat bands.
4. **Outlines.** Pixels where the depth jumps (an object in front of something farther away) turn dark.
5. **Scale up crisp** with `image-rendering: pixelated`.

The richness comes from the shading, not from smaller pixels: a round wall gets 4 or 5 shades where a cube face gets one. If this wins, the same builders and pass can replace `frontend/src/three/voxels.ts` while the layout, picking, thread and interiors stay.

## Open questions

1. Isometric (orthographic) or a perspective camera with a low FOV?
2. Pixel size default: 3 looks crisp on laptops; 4 feels more retro.
3. Labels: always floating above towers, or only on hover? (Always-on gets noisy past ~30 files.)
4. Theme: dark dungeon (as prototyped) or a light "parchment map" variant?
