// The repo as a pixel-art archipelago: folders are islands, files are keeps, imports are roads and bridges.
// Smooth shapes under the mode's mood (mood.ts), then the pixel pass (pixel.ts) turns the render into palette pixels.
import * as THREE from 'three'
import type { Move } from '../moves'
import { around, FRONT, box, bridge as buildBridge, stones as buildStones, gate as buildGate, own, library as buildLibrary, workshop as buildWorkshop, house as buildHouse, crate as buildCrate, dock as buildDock, spire as buildSpire, keep as buildKeep, KEEP_R, mat, mesh, rng, walls, type Keep, type Section,
  blueprintOffice, district as buildDistrict, DISTRICT_GROUNDS, DISTRICT_H, mist as buildMist, dyeworks, guildhall, hallWidth, pennant, street, theatre, trainingYard, vault, windmill } from './builders'
import { createEye } from './camera'
import { ariadne as buildAriadne, bird, firefly, minotaur } from './characters'
import { clearing, fade, MIST, type Fade } from './fade'
import { keepInterior, keepRadius, libraryInterior, type Interior } from './interiors'
import { island as buildIsland } from './island'
import { createLabels, type Label } from './labels'
import { buildingFor, buildingOf, canEnter, connections, filesOn, buildingLabel, GATE, gateAngles, isDocs, layout, pennantOf, route, seedOf, squareKeeps, walkways, wayBetween, type Building, type Category, type Spot } from './layout'
import type { Stop } from './marks'
import { GLOW, LIGHTS, PANE, type Mood } from './mood'
import { C, methodColor } from './palette'
import { createPixelRenderer } from './pixel'
import { MAX_FLOORS, roomOf } from './room'
import { createSky, seaDepth } from './sky'
import { createTargets } from './targets'

// category: what the file does, decided by the backend from the parser and the file name (repo_map.category).
export type MapFile = { id: string; path: string; lines: number; category?: Category; sections: Section[] }
type Edge = { source_id: string; target_id: string }
// Ids: doc sections that hold a `code` block; functions and classes that are `documented` (a docstring), `decorated`, or typing `overloads`.
export type Route = { id: string; name: string; path: string; handler: string | null }  // name: "GET /items/{id}"
export type RepoMap = { files: MapFile[]; routes: Route[]; code: string[]; documented: string[]; decorated: string[]; overloads: string[]; imports: Edge[]; calls: Edge[]; inherits: Edge[]; links: Edge[]; embeds: Edge[] }
type Placed = { file: MapFile; keep: Keep; kind: Building; x: number; z: number; island: string; reach: number }  // reach: from its middle to its doorstep

const LOD_SEEN = 130  // world units top to bottom beyond which islands drop their buildings
const GUIDE_PX = 76, GUIDE_H = 2.3  // Ariadne is at least this tall on screen, whatever the zoom; her height in units
const FADE_S = 0.4  // walls, then the camera: never both at once
const DIM = { above: 0.06, below: 0.12 }  // the other floors, while one is in focus
const ENTRY_NAMES = new Set(['__main__.py', 'main.py', 'app.py', 'cli.py', 'manage.py', 'server.py', 'wsgi.py', 'asgi.py'])

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1)

function entryIds(files: MapFile[]) {
  const named = files.filter((f) => ENTRY_NAMES.has(basename(f.path)))
  const inits = files.filter((f) => basename(f.path) === '__init__.py').sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  return new Set((named.length ? named : inits.slice(0, 1)).map((f) => f.id))
}

// Where you are: the whole archipelago (all null), over one island, inside one of its buildings, or at one floor of it.
export type Place = { island: string | null; file: string | null; floor: number | null }
// The step the thread is at, for the plaque on its keep.
export type Step = { file: string; node: string; small: string; name: string }

export type CityOptions = {
  reduced: boolean
  onPick: (id: string) => void  // a keep (file id) or, inside a file, a desk (function id)
  onHover: (label: string | null, x: number, y: number) => void
  onPlace?: (place: Place) => void  // moved to another level
}

export function createCity(container: HTMLElement, map: RepoMap, opts: CityOptions) {
  const px = createPixelRenderer(container)
  const el = px.renderer.domElement
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', '3D view of the repo: each file is a building, each folder an island')
  const labels = createLabels(container)

  const scene = new THREE.Scene()
  // Light: soft sky fill, a low sun from the front left, a cool rim from behind; colours from the mood.
  const fill = new THREE.HemisphereLight(C.cream, C.slate, 1.0)
  scene.add(fill)
  const sun = new THREE.DirectionalLight(C.impact, 2.8)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  scene.add(sun, sun.target)
  const rim = new THREE.DirectionalLight(C.glow, 1.1)
  rim.position.set(14, 6, -16)
  scene.add(rim)

  const camera = new THREE.OrthographicCamera()
  const eye = createEye(camera, el, opts.reduced), { controls, aim, angle } = eye
  controls.addEventListener('end', () => drawThread())  // its knots face the camera, which may have turned

  // ---- Layout: folders are islands (layout.ts), files are keeps on them ------------------------------
  const world = new THREE.Group()
  scene.add(world)
  const landscape = new THREE.Group()  // signposts: one group, so stepping inside hides them all
  world.add(landscape)
  const placed = new Map<string, Placed>()
  const entries = entryIds(map.files)
  const fileById = new Map(map.files.map((f) => [f.id, f]))
  const kinds = new Map(map.files.map((f) => [f.id, buildingFor(f)]))
  const functionsIn = (f: MapFile) => f.sections.reduce((n, s) => n + s.functions.length, 0)
  const widthOf = (f: MapFile) => ({ keep: () => keepRadius(f.sections), hall: () => hallWidth(functionsIn(f)) / 2 + 0.25 } as Partial<Record<Building, () => number>>)[kinds.get(f.id)!]?.() ?? KEEP_R
  const widths = new Map(map.files.map((f) => [f.id, widthOf(f)]))
  const islands = layout(map.files.map((f) => ({ id: f.id, path: f.path, category: f.category, r: widths.get(f.id)! + 0.7 })), map.imports)
  // The archipelago's middle sits at the origin; `span` is how wide it spreads.
  const edge = (axis: 'x' | 'z', side: 1 | -1) => side * Math.max(...islands.map((i) => side * i[axis] + i.r))
  const [minX, maxX, minZ, maxZ] = islands.length ? [edge('x', -1), edge('x', 1), edge('z', -1), edge('z', 1)] : [-5, 5, -5, 5]
  const span = Math.max(maxX - minX, maxZ - minZ)
  world.position.set(-(minX + maxX) / 2, 0, -(minZ + maxZ) / 2)
  const sky = createSky(scene, islands.map((i) => ({ x: i.x + world.position.x, z: i.z + world.position.z, r: i.r })), span)
  const lod: THREE.Object3D[] = []
  const islandAt = new Map(islands.map((i) => [i.path, i]))
  const lands = new Map<string, ReturnType<typeof buildIsland>>()
  const islandLabels = new Map<string, Label>()
  const banners = new Map<string, THREE.Object3D[]>()  // per island: flags and pennants, which rise once its mist clears
  const names = new Map<string, Label[]>()  // per island: its own and its districts' names, which fade in then
  for (const isl of islands) {
    const land = buildIsland(isl.r, seedOf(isl.path), seaDepth(span))
    land.group.userData.island = isl.path
    land.group.position.set(isl.x, 0, isl.z)
    world.add(land.group)
    lands.set(isl.path, land)
    let top = 0
    const flags: THREE.Object3D[] = [], texts: Label[] = []
    banners.set(isl.path, flags)
    names.set(isl.path, texts)
    const square = squareKeeps([...isl.files, ...isl.districts.flatMap((d) => d.files)].map((f) => f.path))
    const put = (spot: Spot, x: number, z: number, y = 0) => {
      const file = fileById.get(spot.id)!
      const kind = kinds.get(file.id)!
      const floors = Math.min(MAX_FLOORS, Math.max(1, file.sections.length))
      const entry = spot.id === isl.frontDoor || entries.has(file.id)
      const keep = kind === 'keep' ? buildKeep({ floors, entry, square, r: widths.get(file.id) })
        : kind === 'library' || kind === 'skill' ? buildLibrary({ floors, banner: kind === 'skill' ? C.lime : null })
        : kind === 'hall' ? guildhall(functionsIn(file)) : kind === 'yard' ? trainingYard(functionsIn(file))
        : { office: blueprintOffice, vault, windmill, theatre, dyeworks, workshop: buildWorkshop, house: buildHouse, crate: buildCrate, dock: buildDock }[kind](seedOf(file.path))
      if (entry && kind !== 'keep') buildSpire(keep.group, keep.height)
      // The language: a keep's own flag takes its colour; any other building flies a pennant on its roof.
      const lang = pennantOf(file.path)
      if (lang && kind === 'keep' && keep.flag) keep.flag.material = new THREE.MeshBasicMaterial({ color: lang.color, side: THREE.DoubleSide })
      else if (lang && !isDocs(kind)) {
        const p = pennant(lang.color)
        p.group.position.set(entry ? -0.6 : 0, keep.height - 0.15, 0)
        keep.group.add(p.group)
        flags.push(p.group)
      }
      if (keep.flag) flags.push(keep.flag)
      keep.group.userData.kind = kind
      keep.group.position.set(x, y, z)
      keep.group.userData.fileId = file.id
      land.decor.add(keep.group)
      placed.set(file.id, { file, keep, kind, x: isl.x + x, z: isl.z + z, island: isl.path, reach: widths.get(file.id)! + 0.65 })
      top = Math.max(top, keep.height)
    }
    for (const s of isl.files) put(s, s.x, s.z)
    // A skill's island is a walled compound.
    if (isl.files.some((f) => buildingOf(f.path) === 'skill')) land.decor.add(walls(isl.r - 0.8))
    // Districts: a patch of ground with a curb and a name plate each, and a sand street to it from the middle. The
    // ground and names stay when zoomed far out (the buildings go): they stand in for what's there.
    isl.districts.forEach((d, i) => {
      const patch = buildDistrict(d.r, d.corner ? C.sand : DISTRICT_GROUNDS[i % DISTRICT_GROUNDS.length])  // a small folder's corner: a sand yard
      patch.group.position.set(d.x, 0, d.z)
      const reach = Math.hypot(d.x, d.z)
      if (reach > d.r) land.group.add(street(0, 0, d.x * (1 - d.r / reach), d.z * (1 - d.r / reach)))
      land.group.add(patch.group)
      for (const s of d.files) put(s, d.x + s.x, d.z + s.z, DISTRICT_H)
      const name = `${d.name}${d.folder ? '/' : ''} · ${d.files.length} ${d.files.length === 1 ? 'file' : 'files'}`
      texts.push(labels.add('district', name, { at: patch.plate.clone().add(patch.group.position), parent: land.group, show: () => !inside && (far || here.island === isl.path) }))
    })
    islandLabels.set(isl.path, labels.add('island', isl.name, { at: new THREE.Vector3(0, top + 1.2, 0), parent: land.group, show: () => !inside }))
    texts.push(islandLabels.get(isl.path)!)
    lod.push(land.decor)
  }

  sky.catchFalls(islands.flatMap((i) => lands.get(i.path)!.fallsAt.map(([x, z]): [number, number] => [i.x + x + world.position.x, i.z + z + world.position.z])))

  // ---- Imports: roads on the plaza within an island, one bridge per pair of islands ------------------
  const door = (p: Placed, y = 0.03) => {
    const [x, z] = around(p.reach, FRONT)
    return new THREE.Vector3(p.x + x, y, p.z + z)
  }
  const { roads: roadEdges, bridges: bridgeEdges } = connections(islands, map.imports)
  const roads = new Map<string, { a: string; b: string; mat: THREE.MeshLambertMaterial }>()
  for (const e of roadEdges) {
    const key = [e.source_id, e.target_id].sort().join('\n')
    if (roads.has(key)) continue
    const pa = placed.get(e.source_id)!, pb = placed.get(e.target_id)!, isl = islandAt.get(pa.island)!
    const from = door(pa), to = door(pb), len = from.distanceTo(to)
    if (len < 0.01) continue
    const roadMat = own(C.light)  // pale stone: sand would read as thread orange at golden hour
    const strip = box(0.4, 0.12, len, roadMat, (from.x + to.x) / 2 - isl.x, 0.06, (from.z + to.z) / 2 - isl.z)  // clears a district's terrace
    strip.rotation.y = Math.atan2(to.x - from.x, to.z - from.z)
    lands.get(pa.island)!.decor.add(strip)
    roads.set(key, { a: e.source_id, b: e.target_id, mat: roadMat })
  }
  // Bridges and stepping stones curve around any island in their way (layout.wayBetween).
  const bridges = bridgeEdges.map((e) => {
    const pts = wayBetween(islandAt.get(e.a)!, islandAt.get(e.b)!, islands)
    const ends: [[number, number], [number, number]] = [pts[0], pts[pts.length - 1]]
    const built = buildBridge(pts, e.kind)
    world.add(built.group)
    return { ...e, ends, group: built.group, deck: built.deck, path: built.path, plain: built.deck.color.clone() }
  })
  // Always connected: stepping stones to the parent folder's island wherever no import bridge joins them.
  const walks = walkways(islands, bridgeEdges).map((w) => {
    const built = buildStones(wayBetween(islandAt.get(w.a)!, islandAt.get(w.b)!, islands))
    world.add(built.group)
    return { ...w, ...built }
  })
  const ways: { a: string; b: string; path: THREE.Vector3[] }[] = [...bridges, ...walks]
  // Signposts at an island's bridges, naming where each leads; they stand only while you're over that island.
  const signs = new Map(islands.map((i) => [i.path, new THREE.Group()]))
  for (const br of bridges) for (const [from, to, end] of [[br.a, br.b, br.ends[0]], [br.b, br.a, br.ends[1]]] as const) {
    labels.add('sign', `→ ${islandAt.get(to)!.name}`, { at: new THREE.Vector3(end[0], 1.2, end[1]), parent: landscape, show: () => !inside && here.island === from })
    signs.get(from)!.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), mat(C.brown), end[0], 0.6, end[1]))
  }
  // ---- Routes: gates on the rim, each with a sand road to its handler's keep; requests come in from outside ----
  const fileAt = new Map(map.files.map((f) => [f.path, f.id]))
  const requests: { m: THREE.Mesh; from: THREE.Vector3; gate: THREE.Vector3; to: THREE.Vector3; phase: number }[] = []
  const byIsland = new Map<string, { route: Route; p: Placed }[]>()
  for (const r of map.routes) {
    const p = placed.get(fileAt.get(r.path) ?? '')
    if (p) byIsland.set(p.island, [...(byIsland.get(p.island) ?? []), { route: r, p }])
  }
  for (const [path, list] of byIsland) {
    const isl = islandAt.get(path)!, decor = lands.get(path)!.decor, rim = isl.r - 0.9
    const angles = gateAngles(list.map(({ p }) => (p.x === isl.x && p.z === isl.z ? FRONT : Math.atan2(p.x - isl.x, p.z - isl.z))), rim)
    const size = Math.min(1, (Math.PI * 2 * rim) / (list.length * GATE))  // a full rim gets smaller gates
    list.forEach(({ route: r, p }, i) => {
      const [x, z] = around(rim, angles[i]), g = buildGate(methodColor(r.name))
      g.position.set(x, 0, z)
      g.rotation.y = angles[i]
      g.scale.setScalar(size)
      g.userData.route = r
      const to = door(p).sub(new THREE.Vector3(isl.x, 0, isl.z)), len = Math.hypot(to.x - x, to.z - z)
      const road = box(0.45, 0.12, len, mat(C.sand), (x + to.x) / 2, 0.065, (z + to.z) / 2)
      road.rotation.y = Math.atan2(to.x - x, to.z - z)
      const [ox, oz] = around(rim + 5, angles[i])
      const m = mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(C.cream, C.impact))
      m.visible = false
      requests.push({ m, from: new THREE.Vector3(ox, 2.5, oz), gate: new THREE.Vector3(x, 0.6, z), to: to.setY(0.3), phase: i * 1.7 })
      decor.add(g, road, m)
      labels.add('gate', r.name, { at: new THREE.Vector3(isl.x + x, 2.9 * size, isl.z + z), parent: landscape, color: methodColor(r.name), show: () => !inside && here.island === path })
    })
  }
  // A light flies in from outside the city, through the gate and up the road to the handler.
  const moveRequests = (t: number) => {
    for (const r of requests) {
      const u = ((t + r.phase) % 6) / 3
      r.m.visible = u < 1
      if (u < 0.5) r.m.position.lerpVectors(r.from, r.gate, u * 2)
      else if (u < 1) r.m.position.lerpVectors(r.gate, r.to, u * 2 - 1)
    }
  }
  for (const s of signs.values()) {
    s.visible = false
    landscape.add(s)
  }
  type Built = (typeof bridges)[number]
  // The way from one keep's door to another's: straight across a plaza, or over the bridges and stepping stones
  // between their islands (through the air only where nothing joins them).
  const floorPath = (a: Placed, b: Placed, y: number) => {
    const from = door(a, y), to = door(b, y)
    const legs = route(a.island, b.island, ways)
    if (!legs.length) return [from, from.clone().lerp(to, 0.5), to]
    const deck = legs.flatMap(({ bridge: w, from: start }) => (w.a === start ? w.path : [...w.path].reverse()).map((p) => p.clone().setY(p.y + y)))
    return [from, ...deck, to]
  }

  const onBridge = (br: Built, p: THREE.Vector3) => br.path.some((q, i) => i > 0 && i < br.path.length - 1 && Math.hypot(q.x - p.x, q.z - p.z) < 0.4)

  const guide = buildAriadne({ ballR: 0.13 })
  guide.group.scale.setScalar(0.7)
  world.add(guide.group)
  const start = placed.get(islands[0]?.frontDoor ?? '') ?? placed.values().next().value  // by the first island's front door
  if (start) guide.group.position.copy(door(start, 0))

  // The Minotaur waits out of sight until there is a blast; he stands left of the origin's door, Ariadne keeps away.
  const bull = minotaur()
  bull.group.scale.setScalar(0.8)
  bull.group.visible = false

  const home = new THREE.Vector3(0, 1.8, 0)
  const MAP_VIEW = new THREE.Vector3(48, 38.7, 48).multiplyScalar(Math.max(1, span / 40))  // camera offset from its target: outside even a big archipelago and its cloud sea
  controls.target.copy(home)
  camera.position.copy(home).add(MAP_VIEW)
  // Critters: birds circling at golden hour, fireflies over the plazas at night. Decoration only.
  const R = rng(islands.length)
  const birds = Array.from({ length: 5 }, (_, i) => {
    const b = bird(0.9 + R() * 0.5)
    return { ...b, r: span * (0.2 + R() * 0.25), y: 8 + R() * 4, phase: i * 1.3, speed: 0.1 + R() * 0.08 }
  })
  const flies = islands.slice(0, 20).flatMap((isl) => Array.from({ length: 5 }, () => {
    const a = R() * Math.PI * 2, d = isl.r * Math.sqrt(R()), y = 1 + R() * 2.5
    return { dot: firefly(isl.x + Math.sin(a) * d, y, isl.z + Math.cos(a) * d), y, phase: R() * 6 }
  }))
  const flock = new THREE.Group(), swarm = new THREE.Group(), cast = new THREE.Group()
  flock.add(...birds.map((b) => b.group))
  swarm.add(...flies.map((f) => f.dot))
  cast.add(bull.group, flock, swarm)  // one group, so stepping inside hides them without losing who was out
  world.add(cast)
  function moveCritters(t: number) {
    if (flock.visible) for (const b of birds) {
      const a = b.phase + t * b.speed
      b.group.position.set(Math.sin(a) * b.r - world.position.x, b.y, Math.cos(a) * b.r - world.position.z)
      b.group.rotation.y = a + Math.PI / 2
      b.flap(t + b.phase)
    }
    if (swarm.visible) for (const f of flies) {
      f.dot.position.y = f.y + Math.sin(t * 0.8 + f.phase) * 0.4
      f.dot.visible = Math.sin(t * 1.7 + f.phase * 3) > -0.6  // they blink
    }
  }
  moveCritters(0)

  // The sun stays low at the front left, far enough out to light (and shadow) the whole city.
  const aimSun = (at: THREE.Vector3, reach: number) => {
    sun.target.position.copy(at)
    sun.position.set(-8, 14, 22).multiplyScalar(reach / 14).add(at)
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: reach * 0.05, far: reach * 5 })
    sun.shadow.camera.updateProjectionMatrix()
  }
  const wholeSun = () => aimSun(new THREE.Vector3(), Math.max(14, span * 0.75))
  wholeSun()

  // ---- Size: draw small, scale up crisp -----------------------------------------------------------
  const tallView = Math.max(8, span * 0.45)  // half the view's height, at zoom 1
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    px.resize(w, h)
    const aspect = w / h
    controls.maxZoom = tallView / 0.4  // close enough to fill the view with one desk, however big the repo
    Object.assign(camera, { left: -tallView * aspect, right: tallView * aspect, top: tallView, bottom: -tallView, near: 0.1, far: Math.max(400, span * 8) })
    camera.updateProjectionMatrix()
  }
  eye.setReach(span * 0.6)
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // ---- Picking ------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  const landGroups = [...lands.values()].map((l) => l.group)
  function hits(e: PointerEvent, targets: THREE.Object3D[]) {
    const r = el.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray.intersectObjects(targets, true)
  }
  const fnNames = new Map(map.files.flatMap((f) => f.sections.flatMap((s) => s.functions.map((fn) => [fn.id, fn.name]))))
  const handlerOf = (r: Route) => `${r.handler && fnNames.has(r.handler) ? `${fnNames.get(r.handler)}() in ` : ''}${basename(r.path)}`
  // The building or gate under the pointer, or else its island. Zoomed far out the buildings are hidden: islands only.
  function pickAt(e: PointerEvent): { keep?: Placed; gate?: Route; island?: string } {
    let o: THREE.Object3D | null = inside ? null : hits(e, landGroups)[0]?.object ?? null
    for (; o; o = o.parent) {
      if (!far && o.userData.fileId) return { keep: placed.get(o.userData.fileId as string) }
      if (!far && o.userData.route) return { gate: o.userData.route as Route }
      if (o.userData.island !== undefined) return { island: o.userData.island as string }
    }
    return {}
  }
  // Inside: the desk under the pointer (its lamp and chair may stand just in front of it), or else the floor. With a
  // floor in focus only that one answers: the faded ones are in front of it but not in the way.
  function roomAt(e: PointerEvent): { desk?: THREE.Object3D; floor?: number } {
    if (!inside || inside.leaving) return {}
    const { floor } = inside
    const desk = hits(e, inside.desks.filter((d) => floor === null || d.userData.floor === floor))[0]
    const first = hits(e, floor === null ? inside.floors.map((f) => f.group) : [inside.floors[floor].group])[0]
    if (desk && (floor !== null || desk.distance - first.distance < 1.2 * inside.scale)) return { desk: desk.object }
    let o: THREE.Object3D | null = first?.object ?? null
    for (; o; o = o.parent) if (o.userData.floor !== undefined) return { floor: o.userData.floor as number }
    return {}
  }
  let hovered: string | null = null
  function hoverDesk(id: string | null) {
    if (id === hovered) return
    hovered = id
    markDesks()
  }
  const onMove = (e: PointerEvent) => {
    const { desk, floor } = roomAt(e)
    hoverDesk((desk?.userData.id as string) ?? null)
    el.style.cursor = desk || floor !== undefined ? 'pointer' : ''
    if (desk) return opts.onHover(desk.userData.label as string, e.clientX, e.clientY)
    if (inside) return opts.onHover(floor !== undefined && inside.floor === null && inside.floors.length > 1 ? `Look at ${inside.floors[floor].name}` : null, e.clientX, e.clientY)
    const onYarn = yarn.children.length > 0 && hits(e, yarn.children).length > 0
    if (onYarn !== thick) {  // hover the thread: it thickens
      thick = onYarn
      drawThread()
    }
    const { keep: p, gate, island } = pickAt(e)
    el.style.cursor = p || gate ? 'pointer' : ''
    if (gate) return opts.onHover(`${gate.name} · goes to ${handlerOf(gate)}`, e.clientX, e.clientY)
    const land = island !== undefined && island !== here.island ? `Fly to ${islandAt.get(island)!.name}` : null
    opts.onHover(p ? `${p.file.path} · ${buildingLabel(p.file)}` : land, e.clientX, e.clientY)
  }
  let down: [number, number] | null = null
  const onDown = (e: PointerEvent) => { down = e.button === 0 ? [e.clientX, e.clientY] : null }
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return  // a drag, not a click
    const { desk, floor } = roomAt(e)
    if (desk) return opts.onPick(desk.userData.id as string)
    if (floor !== undefined && inside!.floor === null) return focus(floor)
    if (inside) return
    const { keep: p, gate, island } = pickAt(e)
    if (gate) opts.onPick(gate.id)
    else if (p) opts.onPick(p.file.id)
    else if (island !== undefined && island !== here.island) flyTo(island)
  }
  const onLeave = () => { hoverDesk(null); opts.onHover(null, 0, 0) }
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  // ---- Levels: the archipelago, one island, inside one building ------------------------------------
  let here: Place = { island: null, file: null, floor: null }
  function move(place: Place) {
    const from = here
    here = place
    setTargets(from)
    for (const [path, s] of signs) s.visible = path === place.island
    opts.onPlace?.(place)
  }
  type Inside = Interior & {
    id: string
    floor: number | null  // the one in focus
    shell: Fade  // the building's own walls and roof, and what stands in front of it
    dims: Map<number, Fade>  // floors faded behind the one in focus
    signs: Label[]; names: Label[]  // the floors' names, and the desks' on the floor in focus
    leaving: boolean
  }
  let inside: Inside | null = null
  let visited: string | null = null  // the function or section the thread is at
  let selected: string | null = null  // the desk whose code is open
  let allCalls = false

  // ---- Keyboard: Tab goes through the islands, or the buildings of the one you're over ---------------
  const targets = createTargets(container, world, (t) => {
    if (!targets.inView(t, camera)) aim(world.localToWorld(t.at.clone()), camera.zoom, angle())
  })
  const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`
  function setTargets(from: Place) {
    if (here.file) return targets.set('Building', [])  // inside, the floors and desks are buttons already
    if (here.island === null) {
      return targets.set('Islands', islands.map((i) => ({ id: i.path, name: i.name, label: `Fly to ${i.name}: ${count(filesOn(i).length)}`, at: new THREE.Vector3(i.x, 1, i.z), go: () => flyTo(i.path) })), from.island)
    }
    const isl = islandAt.get(here.island)!
    targets.set(`Buildings in ${isl.name}`, filesOn(isl).map((f) => placed.get(f.id)!).map((p) => ({
      id: p.file.id, name: basename(p.file.path), label: `Open ${p.file.path}, ${buildingLabel(p.file)}`, at: new THREE.Vector3(p.x, p.keep.height / 2, p.z), go: () => opts.onPick(p.file.id),
    })), from.file)
  }
  setTargets(here)

  // The dock's buttons and the camera keys.
  function steer(m: Move) {
    if (m === 'home') flyTo(null)
    else if (m === 'back') back()
    else if (!fading) eye.nudge(m, m.startsWith('turn') ? drawThread : undefined)
  }

  // A fade, and what comes after it. The camera holds still until it's done.
  let fading: { items: { f: Fade; from: number; to: number }[]; start: number; then: () => void } | null = null
  function fadeThen(items: [Fade, number][], then: () => void) {
    controls.enableDamping = false
    eye.stop()
    fading = { items: items.map(([f, to]) => ({ f, from: f.opacity, to })), start: clock.getElapsedTime(), then }
    if (opts.reduced || !items.length) settle()
  }
  function moveFade(u: number) {
    if (!fading) return
    for (const i of fading.items) i.f.set(u >= 1 ? i.to : i.from + (i.to - i.from) * u)
    if (u < 1) return
    const { then } = fading
    fading = null
    controls.enableDamping = !opts.reduced
    then()
  }
  const settle = () => moveFade(1)

  // What stands between the camera and a building (and its doorstep): anything nearer that overlaps it on screen.
  function inFront(p: Placed) {
    const shape = (o: THREE.Object3D) => {
      const b = new THREE.Box3().setFromObject(o), v = new THREE.Vector3(), flat = new THREE.Box2()
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera)
        flat.expandByPoint(new THREE.Vector2(v.x, v.y))
      }
      return { flat, depth: b.getCenter(v).project(camera).z, top: b.max.y }
    }
    const own = shape(p.keep.group), step = door(p, 0).add(world.position)
    for (const y of [0, 2]) for (const side of [-0.8, 0.8]) {
      const v = new THREE.Vector3(side, 0, 0).applyQuaternion(camera.quaternion).add(step).setY(y).project(camera)
      own.flat.expandByPoint(new THREE.Vector2(v.x, v.y))
    }
    const around = [
      ...lands.get(p.island)!.decor.children.filter((o) => o !== p.keep.group && o !== lands.get(p.island)!.props),
      ...lands.get(p.island)!.props.children,
      ...[...lands].filter(([path]) => path !== p.island).map(([, l]) => l.group),
      ...bridges.map((b) => b.group),
    ]
    return around.filter((o) => {
      const it = shape(o)
      return it.top > 0.5 && it.depth < own.depth && it.flat.intersectsBox(own.flat)
    })
  }

  // What's in front of the keep the thread reached turns see-through, so Ariadne is never hidden.
  let ghosts: Fade | null = null
  function solid() {
    ghosts?.set(1)
    ghosts = null
  }

  const floorOf = (id: string | null) => inside?.desks.find((d) => d.userData.id === id)?.userData.floor as number | undefined
  function markDesks() {
    if (!inside) return
    const { floor } = inside, active = hovered ?? selected
    inside.mark(hovered, selected)
    inside.strings((a, b) => a === active || b === active || (allCalls && (floor === null || floorOf(a) === floor || floorOf(b) === floor)))
  }
  // Frame the whole building, or the floor in focus, from the angle you're at.
  function aimRoom() {
    if (!inside) return
    const p = placed.get(inside.id)!, { floor, radius, floorH, height, base } = inside
    const aspect = (container.clientWidth || 1) / (container.clientHeight || 1)
    const y = base + (floor === null ? height / 2 : (floor + 0.4) * floorH), tall = floor === null ? height : floorH
    const half = Math.max(radius * 0.5 + tall * 0.45 + 0.15, (radius * 1.3) / aspect)
    aim(new THREE.Vector3(p.x, y, p.z).add(world.position), tallView / half, angle())
  }
  // How see-through each floor should be, as fades still to run.
  function dimFor(room: Inside): [Fade, number][] {
    const groups = [...room.floors.map((f) => f.group), room.between]
    return groups.flatMap((g, i): [Fade, number][] => {
      const stairs = i === room.floors.length
      const to = room.floor === null || i === room.floor ? 1 : stairs ? 0 : i > room.floor ? DIM.above : DIM.below
      let f = room.dims.get(i)
      if (!f && to === 1) return []
      if (!f) room.dims.set(i, f = fade([g]))
      if (to === 1) room.dims.delete(i)
      return [[f, to]]
    })
  }
  function nameDesks(room: Inside) {
    labels.remove(room.names)
    room.names = room.desks.filter((d) => d.userData.floor === room.floor).map((d) => labels.add('desk', d.userData.name as string, {
      at: new THREE.Vector3(0, 0.75, 0), parent: d, onClick: () => opts.onPick(d.userData.id as string),
      show: () => inside === room && !room.leaving && !fading,
    }))
    room.signs.forEach((l, i) => l.el.setAttribute('aria-pressed', String(i === room.floor)))
  }
  // Look at one floor (the others fade, then the camera moves there), or at all of them (null).
  function focus(floor: number | null) {
    settle()
    if (!inside || inside.floor === floor) return
    inside.floor = floor
    hoverDesk(null)
    nameDesks(inside)
    markDesks()
    fadeThen(dimFor(inside), aimRoom)
    move({ ...here, floor })
  }

  // The walls come back, then the room goes and `then` runs (the camera moves off).
  function leaveRoom(then: () => void) {
    if (!inside) return then()
    const room = inside
    if (!room.leaving) {
      settle()
      room.leaving = true
      hoverDesk(null)
    }
    fadeThen([[room.shell, 1]], () => {
      for (const f of room.dims.values()) f.set(1)
      labels.remove([...room.signs, ...room.names])
      world.remove(room.group)
      room.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
      inside = null
      px.setEdge(1)
      wholeSun()
      then()
    })
  }
  // Glide to an island's plaza, or (null) out to the whole archipelago.
  function flyTo(path: string | null) {
    const isl = path === null ? null : islandAt.get(path)
    leaveRoom(() => {
      solid()
      if (isl) aim(new THREE.Vector3(isl.x, 1.5, isl.z).add(world.position), tallView / Math.max(5.5, isl.r * 1.15), MAP_VIEW)
      else aim(home, 1, MAP_VIEW)
    })
    move({ island: isl ? path : null, file: null, floor: null })
  }
  // One level up: from a floor to the building, from the building to its island, from the island to all of them.
  function back() {
    if (inside && !inside.leaving && inside.floor !== null && !inside.crowded && inside.floors.length > 1) focus(null)
    else flyTo(here.file ? here.island : null)
  }
  // Step inside: the camera holds still while the walls fade, then moves in at the same angle.
  function enter(id: string) {
    const p = placed.get(id)
    if (!p || !canEnter(p.kind)) return  // workshops, houses, crates and docks stay shut
    settle()
    if (inside?.id === id) return
    if (inside) { leaveRoom(() => {}); settle() }
    solid()
    const docs = isDocs(p.kind)
    const room = (docs ? libraryInterior : keepInterior)(p.file.sections, roomOf(p.file, map, docs))
    // Open towards the camera, wherever it is: a round keep turns, a hall mirrors.
    const from = angle(), az = Math.atan2(from.x, from.z)
    if (docs) {
      const sx = Math.sign(from.x) || 1, sz = Math.sign(from.z) || 1
      room.group.scale.set(sx, 1, sz)
      if (sx * sz < 0) for (const f of room.floors) { f.sign.x *= -1; f.sign.z *= -1 }  // the other corner is on the left now
    } else room.group.rotation.y = az - FRONT
    room.group.position.set(p.x, 0, p.z)
    const shell = fade([p.keep.group, guide.group, cast, landscape, ...inFront(p)])
    world.add(room.group)
    room.visit(visited)
    paint(room)
    const now: Inside = { ...room, id, floor: null, shell, dims: new Map(), signs: [], names: [], leaving: false }
    inside = now
    now.floor = room.crowded || room.floors.length === 1 ? floorOf(visited) ?? 0 : null
    now.signs = room.floors.map((f, i) => labels.add('floor', f.name, {
      at: f.sign, parent: room.floors[0].group.parent!, side: 'left', onClick: () => focus(now.floor === i && room.floors.length > 1 ? null : i),
      show: () => inside === now && !now.leaving && !fading,
    }))
    nameDesks(now)
    markDesks()
    for (const [f, to] of dimFor(now)) f.set(to)
    fadeThen([[shell, 0]], () => {
      px.setEdge(room.scale)
      aimSun(new THREE.Vector3(p.x, room.height / 2, p.z).add(world.position), Math.max(3, room.radius + room.height))
      aimRoom()
    })
    move({ island: p.island, file: id, floor: now.floor })
  }

  // ---- Following the thread: the plaque on the keep it reached, and the camera easing there --------
  let plaque: Label | null = null
  let stepAt: Step | null = null
  function follow(step: Step | null, color: string, camera: boolean) {
    if (plaque) labels.remove([plaque])
    plaque = null
    stepAt = step
    const p = step && placed.get(step.file)
    if (!step || !p) return
    plaque = labels.add('plaque', step.name, { at: new THREE.Vector3(), parent: world, small: step.small, color, show: () => (!inside || inside.id === step.file) })
    if (!camera) return
    if (inside && !inside.leaving && inside.id === step.file) {
      const floor = floorOf(step.node)
      if (inside.floor !== null && floor !== undefined) focus(floor)
      return
    }
    settle()
    leaveRoom(() => {
      solid()
      ghosts = fade(inFront(p))
      fadeThen([[ghosts, 0.15]], () => aim(new THREE.Vector3(p.x, p.keep.height * 0.45, p.z).add(world.position), tallView / Math.max(5, p.keep.height * 0.95), angle()))
    })
    move({ island: p.island, file: null, floor: null })
  }
  // Over the keep's roof; inside, over the desk itself (or the room, for a step on the whole file).
  function placePlaque() {
    if (!plaque || !stepAt) return
    const p = placed.get(stepAt.file)!, desk = inside?.desks.find((d) => d.userData.id === stepAt!.node)
    plaque.parent = desk ?? world
    if (desk) plaque.at.set(0, 1.2, 0)
    else plaque.at.set(p.x, inside ? inside.base + inside.height : p.keep.height + 1.1, p.z)
  }

  // ---- The thread: raised arcs between its steps' buildings, outlined so it reads on any ground or wall --------
  // Knots are HTML pinned over the canvas (pinKnots), so they stay crisp, clickable and on top of the walls.
  const yarn = new THREE.Group()
  world.add(yarn)
  const basic = (color: string, more: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, ...more })  // transparent: drawn after the focus veil
  const inkMat = basic(C.bg, { side: THREE.BackSide }), walkMat = basic(C.thread), restMat = basic(C.wine)
  const ghostMat = basic(C.thread, { opacity: 0.45, depthTest: false, depthWrite: false })  // where a building hides it, the way still shows
  const beadMat = basic(C.impact), BEADS = 3
  let beads: { m: THREE.Mesh; curve: THREE.Curve<THREE.Vector3>; at: number; speed: number }[] = []
  const moveBeads = (t: number) => { for (const b of beads) b.m.position.copy(b.curve.getPointAt((((b.at + t * b.speed) % 1) + 1) % 1)) }
  let knots: { stops: Stop[]; current: number } = { stops: [], current: -1 }
  let knotAt: (THREE.Vector3 | null)[] = []
  let pins: (HTMLElement | null)[] = []
  let thick = false  // the pointer is on the thread
  // On the side of the building that faces the camera, at the floor of the class that holds the step.
  function knotSpot(s: NonNullable<Stop>, toward: THREE.Vector3) {
    const p = placed.get(s.file)!, floors = canEnter(p.kind) ? Math.min(MAX_FLOORS, Math.max(1, p.file.sections.length)) : 1
    const y = s.floor === null ? p.keep.height * 0.6 : (p.keep.height * 0.85 * (s.floor + 0.5)) / floors
    return new THREE.Vector3(p.x + toward.x * p.reach * 0.85, Math.max(0.5, y), p.z + toward.z * p.reach * 0.85)
  }
  function drawThread() {
    for (const o of yarn.children) (o as THREE.Mesh).geometry.dispose()
    yarn.clear()
    beads = []
    knotAt = knots.stops.map(() => null)
    const toward = angle().setY(0).normalize(), side = new THREE.Vector3(-toward.z, 0, toward.x)
    const pts: THREE.Vector3[] = [], at: number[] = []  // the arc's control points; the one each knot sits on
    knots.stops.forEach((s, i) => {
      if (!s || !placed.has(s.file)) return
      const p = knotSpot(s, toward)
      p.addScaledVector(side, knotAt.filter((k) => k && k.distanceTo(p) < 0.6).length * 0.8)  // steps on one floor sit side by side
      if (!pts.length) pts.push(door(placed.get(s.file)!, 0.05))  // it rises from step 1's doorstep
      const prev = pts[pts.length - 1], mid = prev.clone().lerp(p, 0.5)
      mid.y = Math.max(prev.y, p.y) + 1.2 + prev.distanceTo(p) * 0.12  // a raised arc, higher for a longer way
      pts.push(mid, p)
      knotAt[i] = p
      at[i] = pts.length - 1
    })
    if (pts.length < 3) return
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const reached = at.slice(0, knots.current + 1).filter((v) => v !== undefined)
    const n = Math.max(60, Math.round(curve.getLength() * 6)), all = curve.getPoints(n)
    const cut = Math.round(((reached[reached.length - 1] ?? 0) / (pts.length - 1)) * n)
    const unit = ((camera.top - camera.bottom) / (container.clientHeight || 1)) * (thick ? 1.4 : 1)  // world units per CSS pixel at zoom 1
    const tube = (points: THREE.Vector3[], r: number, m: THREE.Material, order: number) => {
      const c = new THREE.CatmullRomCurve3(points), t = new THREE.Mesh(new THREE.TubeGeometry(c, points.length * 2, r, 8), m)
      t.renderOrder = order
      yarn.add(t)
      return c
    }
    // Walked: about 11 px, in `thread`. Not walked yet: thinner, in `wine`. Both with a dark outline.
    if (cut < n) {
      tube(all.slice(cut), unit * 5.5, inkMat, 60)
      tube(all.slice(cut), unit * 3.5, restMat, 61)
    }
    if (cut > 0) {
      tube(all.slice(0, cut + 1), unit * 7.5, inkMat, 60)
      const walked = tube(all.slice(0, cut + 1), unit * 5.5, walkMat, 61)
      for (let k = 0; k < BEADS && !opts.reduced; k++) {  // an `impact` glow flowing toward the current step
        const m = new THREE.Mesh(new THREE.SphereGeometry(unit * 6, 8, 6), beadMat)
        m.renderOrder = 62
        yarn.add(m)
        beads.push({ m, curve: walked, at: k / BEADS, speed: 2.2 / walked.getLength() })
      }
    }
    tube(all, unit * 2, ghostMat, 63)
    moveBeads(clock.getElapsedTime())
  }
  // One knot per step (null: not in the city) and the current one, 0-based; then the HTML knots to pin over them.
  function setKnots(stops: Stop[], current: number) {
    knots = { stops, current }
    drawThread()
  }
  function placeKnots() {
    const w = container.clientWidth, h = container.clientHeight, v = new THREE.Vector3()
    pins.forEach((pin, i) => {
      const at = knotAt[i]
      if (!pin) return
      if (at) world.localToWorld(v.copy(at)).project(camera)
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h
      const on = !!at && !inside && x > 0 && x < w && y > 0 && y < h
      pin.style.visibility = on ? 'visible' : 'hidden'
      if (on) Object.assign(pin.style, { left: `${x}px`, top: `${y}px` })
    })
  }
  // Focus: about 60% `bg` over the scene, the thread drawn above it.
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2e4, 2e4), basic(C.bg, { opacity: 0.6, depthTest: false, depthWrite: false }))
  veil.renderOrder = 50
  veil.position.z = -1
  veil.visible = false
  camera.add(veil)
  scene.add(camera)

  // ---- Ariadne walking to the newest step --------------------------------------------------------
  let shown: string[] = []
  let arrived = -9
  let host: THREE.Group | null = null  // the keep she's walking to; it pulses when she gets there
  let walk: { pts: THREE.Vector3[]; start: number; time: number } | null = null
  const lengthsOf = (pts: THREE.Vector3[]) => pts.slice(1).map((p, i) => pts[i].distanceTo(p))
  function alongPath(pts: THREE.Vector3[], u: number) {
    const lengths = lengthsOf(pts)
    let d = u * lengths.reduce((a, b) => a + b, 0)
    for (let i = 0; i < lengths.length; i++) {
      if (d <= lengths[i] || i === lengths.length - 1) return pts[i].clone().lerp(pts[i + 1], lengths[i] ? Math.min(1, d / lengths[i]) : 1)
      d -= lengths[i]
    }
    return pts[0].clone()
  }
  // Show the thread so far (file ids, in order). One step more than before: Ariadne walks it.
  function setThread(ids: string[]) {
    const steps = ids.filter((id) => placed.has(id))
    const grew = steps.length === shown.length + 1 && shown.every((id, i) => steps[i] === id)
    for (const br of bridges) br.deck.emissive.set('#000000')  // a walk cut short may have left one glowing
    const last = placed.get(steps[steps.length - 1] ?? '')
    if (grew && shown.length && !opts.reduced) {
      host = last!.keep.group
      const pts = floorPath(placed.get(shown[shown.length - 1])!, last!, 0)
      const far = lengthsOf(pts).reduce((a, b) => a + b, 0)
      walk = { pts, start: clock.getElapsedTime(), time: Math.min(4, Math.max(1.1, far / 12)) }  // a long way takes longer, up to a point
    } else if (last) {
      walk = null
      host?.scale.set(1, 1, 1)
      host = null
      guide.group.position.copy(door(last, 0))
    }
    shown = steps
  }

  let mood: Mood = 'golden'
  // What's there only for looks. "Less scenery" drops all of it, presenter mode just the critters.
  let scenery = true, presenting = false
  function dress() {
    const critters = scenery && !presenting
    flock.visible = critters && mood === 'golden'
    swarm.visible = critters && mood === 'night'
    for (const land of lands.values()) land.props.visible = scenery
    sky.near.visible = scenery
  }
  const paint = (room: Interior) => {
    const [glass, glow] = PANE[mood]
    room.glass.color.set(glass)
    room.glass.emissive.set(glow)
  }
  function setMood(m: Mood) {
    mood = m
    const l = LIGHTS[m]
    sky.setMood(m)
    fill.color.set(l.sky)
    fill.intensity = l.fill
    sun.color.set(l.sun)
    sun.intensity = l.sunPower
    rim.intensity = l.rim
    dress()
    guide.lantern(m === 'night')
    if (inside) paint(inside)
  }
  setMood('golden')

  // What glows in this mode: lit floors (file id -> floor indexes) in the mood's window colour, rings around keeps
  // (file id -> colour), and the roads between two `linked` files (bridges between their islands) in `pathColor`.
  const ringGroup = new THREE.Group()
  world.add(ringGroup)
  // The blast: the Minotaur brings his axe down, waves roll out, and each ring arrives `hops` beats after it.
  const HOP_S = 0.7, BLOW_S = 5
  const waves = [C.thread, C.wine, C.plum].map((color) => {
    const m = mesh(new THREE.TorusGeometry(1, 0.05, 6, 48), mat(color, color))
    m.rotation.x = Math.PI / 2
    m.visible = false
    cast.add(m)
    return m
  })
  let blast: { start: number; rings: { m: THREE.Mesh; hop: number }[]; reach: { hop: number; light: () => void }[] } | null = null
  function moveBlast(t: number) {
    if (!blast) return
    const since = t - blast.start, beat = since % BLOW_S
    // Raise for the last second of each beat, then strike at its start.
    bull.axe.rotation.x = beat < 0.25 ? -0.9 + (beat / 0.25) * 1.9 : beat < 1 ? 1.0 - (beat - 0.25) * 1.33 : beat > BLOW_S - 1 ? (BLOW_S - 1 - beat) * 0.9 : 0
    waves.forEach((w, i) => {
      const r = (beat - 0.25 - i * 0.3) * 3
      w.visible = r > 1.7 && r < 7
      w.scale.set(r, r, 1)
    })
    blast.reach = blast.reach.filter((r) => {  // bridges, then the islands behind them, light up as the blast gets there
      if (since < 0.25 + r.hop * HOP_S) return true
      r.light()
      return false
    })
    for (const r of blast.rings) {
      const u = Math.min(1, Math.max(0, (since - 0.25 - r.hop * HOP_S) / 0.4))
      r.m.visible = u > 0
      r.m.scale.setScalar(0.5 + u * 0.5)
    }
  }
  let hot: THREE.MeshLambertMaterial[] = []  // lit windows that breathe at night
  function show({ floors = new Map(), rings = new Map(), linked = new Set(), pathColor = C.sky, visited: at = null, yarn: left = 1, pulse: origin = null, hops = new Map(), walk: ids = [], warmth = new Map() }: {
    floors?: Map<string, number[]>; rings?: Map<string, string>; linked?: Set<string>; pathColor?: string; visited?: string | null; yarn?: number; pulse?: string | null; hops?: Map<string, number>; walk?: string[]; warmth?: Map<string, number>
  }) {
    guide.ball.scale.setScalar(left)
    const o = placed.get(origin ?? '')
    bull.group.visible = !!o
    if (o) {
      bull.group.position.set(o.x + Math.sin(FRONT - 0.9) * (o.reach + 0.4), 0, o.z + Math.cos(FRONT - 0.9) * (o.reach + 0.4))
      bull.group.rotation.y = FRONT
      guide.group.rotation.y = Math.atan2(bull.group.position.x - guide.group.position.x, bull.group.position.z - guide.group.position.z)  // she turns to look
    }
    visited = at
    inside?.visit(at)
    const [glass, glow] = GLOW[mood]
    hot = []
    for (const [id, p] of placed) {
      const lit = new Set(floors.get(id) ?? [])
      p.keep.windows.forEach((w, i) => {
        const on = p.keep.windows.length === 1 ? lit.size > 0 : lit.has(i)  // one window: lit if any floor is
        w.color.set(on ? glass : C.bg)
        w.emissive.set(on ? glow : '#000000')
        w.emissiveIntensity = 1
        if (on && mood === 'night') hot.push(w)
      })
    }
    for (const o of ringGroup.children) (o as THREE.Mesh).geometry.dispose()
    ringGroup.clear()
    blast = o && !opts.reduced ? { start: clock.getElapsedTime(), rings: [], reach: [] } : null
    for (const w of waves) w.visible = false
    bull.axe.rotation.x = 0
    for (const [id, color] of rings) {
      const p = placed.get(id)
      if (!p) continue
      const ring = mesh(new THREE.TorusGeometry(p.reach + 0.1, 0.1, 6, 40), mat(color, color), p.x, 0.1, p.z)
      ring.rotation.x = Math.PI / 2
      ringGroup.add(ring)
      blast?.rings.push({ m: ring, hop: hops.get(id) ?? 1 })
    }
    for (const r of roads.values()) r.mat.color.set(linked.has(r.a) && linked.has(r.b) ? pathColor : C.light)
    // Across islands: the thread lights the bridges it crosses, a blast the ones it spreads over (and the islands
    // behind them, hop by hop), hotspots whole islands by their busiest file.
    for (const br of bridges) br.deck.color.copy(br.plain)
    const shine = (path: string, color: string | null, glow = 1) => {
      const { grass } = lands.get(path)!
      grass.color.set(color ?? C.green)
      grass.emissive.set(color ?? '#000000')
      grass.emissiveIntensity = glow
    }
    for (const path of lands.keys()) shine(path, null)
    const cross = (from: string, to: string) => route(from, to, bridges).forEach(({ bridge }) => bridge.deck.color.set(pathColor))
    const stops = ids.flatMap((id) => placed.get(id)?.island ?? [])
    stops.slice(1).forEach((to, i) => cross(stops[i], to))
    if (o) {
      const nearest = new Map<string, number>()
      for (const [id, hop] of hops) {
        const path = placed.get(id)?.island
        if (path !== undefined) nearest.set(path, Math.min(hop, nearest.get(path) ?? hop))
      }
      for (const [path, hop] of nearest) {
        const light = () => { cross(o.island, path); shine(path, path === o.island ? C.thread : C.impact, 0.6) }
        if (blast) blast.reach.push({ hop, light })
        else light()
      }
    }
    const heatOf = new Map<string, number>()
    for (const [id, share] of warmth) {
      const path = placed.get(id)?.island
      if (path !== undefined) heatOf.set(path, Math.max(share, heatOf.get(path) ?? 0))
    }
    for (const [path, share] of heatOf) shine(path, share > 0.66 ? C.glow : share > 0.33 ? C.sky : C.blue, 0.4 + share * 0.6)
  }

  // ---- Fog: folders you haven't opened yet sit under soft cream mist, their names say so ------------
  // Opening one clears it (fade.clearing): the puffs push out, grow, lift and fade while a ring of sparks rides the
  // edge; then the details come in: its banners rise, a few birds lift off, its names fade in.
  const mists = new Map<string, ReturnType<typeof buildMist>>()
  const puff = ({ group, mats }: ReturnType<typeof buildMist>, e: number, opacity: number) => {
    for (const m of group.children) {
      const { a, d, y } = m.userData as { a: number; d: number; y: number }, out = d * (1 + 1.5 * e) + 1.5 * e
      m.position.set(Math.sin(a) * out, y + 1.4 * e, Math.cos(a) * out)
      m.scale.set(1 + 0.5 * e, (1 - 0.35 * e) * (1 + 0.5 * e), 1 + 0.5 * e)
    }
    for (const m of mats) m.opacity = opacity
  }
  const SPARKS = 14
  const clearings = new Map<string, { start: number; sparks: THREE.Group }>()
  const risings: { start: number; banners: THREE.Object3D[]; names: Label[] }[] = []
  const lifting: { start: number; b: ReturnType<typeof bird>; x: number; z: number; a: number }[] = []
  function setFog(unexplored: Set<string>) {
    for (const isl of islands) {
      const on = unexplored.has(isl.path)
      let mist = mists.get(isl.path)
      if (on && !mist) {
        mists.set(isl.path, mist = buildMist(isl.r, seedOf(isl.path)))
        lands.get(isl.path)!.group.add(mist.group)
      }
      if (mist && on) {  // (again): whole, and its banners down
        clearings.delete(isl.path)
        puff(mist, 0, MIST)
        mist.group.visible = true
      } else if (mist?.group.visible && !clearings.has(isl.path)) {
        const sparks = new THREE.Group()
        for (let k = 0; k < SPARKS && !opts.reduced; k++) sparks.add(mesh(new THREE.SphereGeometry(0.12, 6, 4), mat(C.impact, C.impact)))
        lands.get(isl.path)!.group.add(sparks)
        clearings.set(isl.path, { start: clock.getElapsedTime(), sparks })
        if (!opts.reduced) for (const l of names.get(isl.path) ?? []) l.el.style.opacity = '0'
      }
      for (const b of banners.get(isl.path) ?? []) b.visible = !on && !clearings.has(isl.path)
      labels.relabel(islandLabels.get(isl.path)!, on ? `${isl.name} · not explored` : isl.name)
    }
  }
  function moveClearings(t: number) {
    for (const [path, c] of clearings) {
      const isl = islandAt.get(path)!, mist = mists.get(path)!, now = clearing(t - c.start, opts.reduced)
      puff(mist, now.push, now.opacity)
      c.sparks.visible = now.sparks
      c.sparks.children.forEach((s, k) => {
        const [x, z] = around(isl.r * (0.5 + now.push * 0.9), (k / SPARKS) * Math.PI * 2)
        s.position.set(x, 1.2 + (k % 3) * 0.35, z)
      })
      if (!now.done) continue
      mist.group.visible = false
      c.sparks.removeFromParent()
      c.sparks.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
      clearings.delete(path)
      for (const b of banners.get(path) ?? []) b.visible = true
      if (opts.reduced) continue
      risings.push({ start: t, banners: banners.get(path) ?? [], names: names.get(path) ?? [] })
      for (let k = 0; k < 3 && scenery && !presenting; k++) {
        const b = bird(0.7 + k * 0.1)
        world.add(b.group)
        lifting.push({ start: t + k * 0.15, b, x: isl.x, z: isl.z, a: FRONT + k * 2.1 })
      }
    }
    // Details come in: banners rise up their poles and names fade in (0.6 s); birds lift off and fly out (2.5 s).
    for (const r of [...risings]) {
      const u = Math.min(1, (t - r.start) / 0.6), up = 1 - (1 - u) ** 2
      for (const b of r.banners) b.scale.y = Math.max(0.01, up)
      for (const l of r.names) l.el.style.opacity = u < 1 ? String(u) : ''
      if (u === 1) risings.splice(risings.indexOf(r), 1)
    }
    for (const f of [...lifting]) {
      const u = (t - f.start) / 2.5
      if (u < 0) continue
      const [x, z] = around(u * 9, f.a)
      f.b.group.position.set(f.x + x, 1 + u * 8, f.z + z)
      f.b.group.rotation.y = f.a
      f.b.flap(t * 1.3)
      if (u < 1) continue
      f.b.group.removeFromParent()
      f.b.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
      lifting.splice(lifting.indexOf(f), 1)
    }
  }
  // For the corner map: where the camera looks on the ground, and about how much of it shows.
  function view() {
    const w = (camera.right - camera.left) / camera.zoom, h = ((camera.top - camera.bottom) / camera.zoom) * 1.4  // the ground runs away from an angled camera
    return { x: controls.target.x - world.position.x, z: controls.target.z - world.position.z, w, h }
  }

  let pulsing: THREE.Group | null = null
  function pulse(id: string | null) {
    pulsing?.scale.set(1, 1, 1)
    pulsing = id ? placed.get(id)?.keep.group ?? null : null
  }

  // ---- Loop ---------------------------------------------------------------------------------------
  let far = false
  const clock = new THREE.Clock()
  px.renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    moveClearings(t)  // with reduced motion too: then it is a short fade
    if (!opts.reduced) {
      moveCritters(t)
      moveBeads(t)
      moveBlast(t)
      moveRequests(t)
      for (const land of lands.values()) if (land.decor.visible) land.move(t)
      for (const br of bridges) if (br.kind === 'rope') br.group.position.set(Math.sin(t * 1.3 + br.ends[0][0]) * 0.06, 0, Math.cos(t * 1.1 + br.ends[0][1]) * 0.06)
      for (const w of hot) w.emissiveIntensity = 0.75 + 0.25 * Math.sin(t * 2)
      world.position.y = Math.sin(t * 0.4) * 0.12  // the archipelago drifts
      sky.drift(t)
      for (const p of placed.values()) if (p.kind === 'keep' && p.keep.flag) p.keep.flag.rotation.y = Math.sin(t * 3 + p.x) * 0.35
      for (const p of placed.values()) if (p.keep.spin) p.keep.spin.rotation.z = t * 0.5  // windmill sails
    }
    if (walk) {
      const u = Math.min(1, (t - walk.start) / walk.time)
      const here = alongPath(walk.pts, u), ahead = alongPath(walk.pts, Math.min(1, u + 0.02))
      guide.group.position.set(here.x, Math.abs(Math.sin(u * Math.PI * 6)) * 0.08, here.z)
      for (const br of bridges) br.deck.emissive.set(u < 1 && onBridge(br, here) ? C.thread : '#000000')  // it glows under her feet
      if (ahead.distanceTo(here) > 1e-4) guide.group.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z)
      if (u === 1) {
        walk = null
        arrived = t
      }
    } else if (host) {  // a happy hop where she arrived, and the keep answers with one pulse
      const u = Math.min(1, (t - arrived) / 0.5), up = Math.sin(u * Math.PI)
      guide.group.position.y = up * 0.35
      host.scale.set(1 + up * 0.1, 1, 1 + up * 0.1)
      if (u === 1) host = null
    }
    if (inside && !opts.reduced) inside.move(t)
    if (fading) moveFade((t - fading.start) / FADE_S)
    if (pulsing && !opts.reduced) {
      const k = 1 + 0.08 * Math.abs(Math.sin(t * 4))
      pulsing.scale.set(k, 1, k)
    }
    eye.tick()
    // Zoomed far out, islands become labelled shapes: buildings and decoration hide.
    const seen = (camera.top - camera.bottom) / camera.zoom
    far = seen > LOD_SEEN
    for (const decor of lod) decor.visible = !far || inside !== null
    guide.group.scale.setScalar(Math.min(3, Math.max(0.7, (GUIDE_PX * seen) / (container.clientHeight || 1) / GUIDE_H)))
    placePlaque()
    yarn.visible = !inside
    sky.follow(camera)
    px.render(scene, camera)
    labels.update(camera)
    targets.update(camera)
    placeKnots()
  })

  return {
    enter,
    flyTo,
    back,
    steer,
    setThread,
    setKnots,
    pinKnots(els: (HTMLElement | null)[]) { pins = els },
    setFocus(on: boolean) { veil.visible = on },
    setFog,
    view,
    islands: islands.map(({ path, name, x, z, r }) => ({ path, name, x, z, r })),
    setMood,
    setScenery(on: boolean) { scenery = on; dress() },
    // Presenter mode: bigger names, no dragging, no critters.
    setPresenting(on: boolean) {
      presenting = on
      controls.enablePan = controls.enableRotate = !on
      labels.scale(on ? 1.25 : 1)
      dress()
    },
    show,
    pulse,
    focus,
    follow,
    // The desk whose code is open, and whether every call shows or only that desk's.
    setDesk(id: string | null, all: boolean) {
      selected = id
      allCalls = all
      markDesks()
    },
    dispose() {
      px.renderer.setAnimationLoop(null)
      observer.disconnect()
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointerleave', onLeave)
      controls.dispose()
      labels.dispose()
      targets.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          for (const m of [o.material].flat()) m.dispose()
        }
      })
      px.dispose()
    },
  }
}

export type City = ReturnType<typeof createCity>
