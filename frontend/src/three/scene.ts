// The repo as a pixel-art archipelago: folders are islands, files are keeps, imports are roads and bridges.
// Smooth shapes under the mode's mood (mood.ts), then the pixel pass (pixel.ts) turns the render into palette pixels.
import * as THREE from 'three'
import type { Move } from '../moves'
import { around, BASE, bridgeFoot, drawbridge, FRONT, box, bridge as buildBridge, stones as buildStones, gate as buildGate, own, library as buildLibrary, workshop as buildWorkshop, house as buildHouse, crate as buildCrate, dock as buildDock, spire as buildSpire, keep as buildKeep, KEEP_R, mat, mesh, walls, type Keep, type Section,
  blueprintOffice, district as buildDistrict, DISTRICT_GROUNDS, DISTRICT_H, mist as buildMist, dyeworks, guildhall, hallWidth, pennant, street, theatre, trainingYard, vault, windmill } from './builders'
import { bake, instances, merged } from './bake'
import { createBatch, type One } from './batch'
import { board, walledBlock } from './board'
import { createEye, FLY_S } from './camera'
import { ariadne as buildAriadne, gesture, minotaur } from './characters'
import { createCritters, skyBird } from './critters'
import { clearing, fade, MIST, type Fade } from './fade'
import { keepInterior, keepRadius, libraryInterior, type Interior } from './interiors'
import { island as buildIsland } from './island'
import { createLabels, type Label, type Rect } from './labels'
import { basename, buildingFor, buildingOf, BUILDINGS, canEnter, connections, doorRank, ENTRY_NAMES, filesOn, buildingLabel, GATE, gateAngles, isDocs, layout, pennantOf, route, seedOf, squareKeeps, walkways, wayBetween, type Building, type Category, type Island, type Spot } from './layout'
import type { Stop } from './marks'
import { TINT, type What } from '../compared'
import { createTurn, GLOW, light, only, PANE, tint, type Mood } from './mood'
import { C, methodColor } from './palette'
import { createPace, SLOW } from './pace'
import { createPixelRenderer } from './pixel'
import { edgeAt, plan as layPlate, type Plan } from './plate'
import { MAX_FLOORS, roomOf } from './room'
import { createSky, seaDepth } from './sky'
import { createTargets } from './targets'

// category: what the file does, decided by the backend from the parser and the file name (repo_map.category).
export type MapFile = { id: string; path: string; lines: number; category?: Category; sections: Section[] }
type Edge = { source_id: string; target_id: string }
// Ids: doc sections that hold a `code` block; functions and classes that are `documented` (a docstring), `decorated`, or typing `overloads`.
type Route = { id: string; name: string; path: string; handler: string | null }  // name: "GET /items/{id}"
export type RepoMap = { files: MapFile[]; routes: Route[]; code: string[]; documented: string[]; decorated: string[]; overloads: string[]; imports: Edge[]; calls: Edge[]; inherits: Edge[]; links: Edge[]; embeds: Edge[] }
// A file's building where it stands. reach: from its middle to its doorstep; keep: its own model, on a plate (on an
// island it is one of a batch, lit and stretched through `one`).
type Placed = { file: MapFile; kind: Building; x: number; z: number; island: string; reach: number; height: number; one?: One; keep?: Keep }
// An open folder: its buildings on a city plate, where its island was.
type Open = {
  key: string; group: THREE.Group; plan: Plan
  placed: Map<string, Placed>
  things: THREE.Object3D[]  // what can stand in front of a building
  roads: THREE.Group  // between the files a thread or a blast joins
  requests: Request[]
  names: Label[]
  props: THREE.Object3D
  rise: Fade  // the plate, coming up or going down
  islands: Fade  // the archipelago, out of sight until you leave
}
type Request = { m: THREE.Mesh; from: THREE.Vector3; gate: THREE.Vector3; to: THREE.Vector3; phase: number }  // a light on its way in through a route's gate

const LOD_SEEN = 130  // world units top to bottom beyond which islands are drawn simply
const VARIANTS = 8  // how many different houses and crate stacks there are
const GUIDE_PX = 76, GUIDE_H = 2.3  // Ariadne is at least this tall on screen, whatever the zoom; her height in units
const FADE_S = 0.4  // walls, then the camera: never both at once
const DIM = { above: 0.06, below: 0.12 }  // the other floors, while one is in focus

const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`

function entryIds(files: MapFile[]) {
  const named = files.filter((f) => ENTRY_NAMES.has(basename(f.path)))
  const inits = files.filter((f) => basename(f.path) === '__init__.py').sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  return new Set((named.length ? named : inits.slice(0, 1)).map((f) => f.id))
}

// Where you are: the whole archipelago (all null), on one folder's plate, inside one of its buildings, or at one floor
// of it. block: in a folder too big for one plate, the walled block you opened ("src\nui/": the island, then the blocks).
export type Place = { island: string | null; block?: string; file: string | null; floor: number | null }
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
  let over: string | null = null  // what the pointer is on: a file's id, or a plate's key
  let shown: string[] = []  // the files the thread visits, in order
  const placed = new Map<string, Placed>()  // every file's building on its island
  let open: Open | null = null  // the city plate you're on
  // Where a file's building stands now: on the open plate (nowhere, if it is another folder's), or on its island.
  const standing = (id: string | null | undefined) => (open ? open.placed : placed).get(id ?? '')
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
  const banners = new Map<string, THREE.Object3D>()  // per island: flags and pennants, which rise once its mist clears
  const names = new Map<string, Label[]>()  // per island: its own and its districts' names, which fade in then
  const squares = new Set(islands.filter((i) => squareKeeps(filesOn(i).map((f) => f.path))).map((i) => i.path))
  const isEntry = (id: string, isl: Island) => id === isl.frontDoor || entries.has(id)
  // What a file's building looks like (the same for the same key), and how to make one, with what flies from its roof.
  function lookOf(id: string, isl: Island) {
    const file = fileById.get(id)!, kind = kinds.get(id)!, entry = isEntry(id, isl), lang = pennantOf(file.path), square = squares.has(isl.path), r = widths.get(id)!
    const floors = Math.min(MAX_FLOORS, Math.max(1, file.sections.length)), fns = Math.min(5, functionsIn(file)), variant = seedOf(file.path) % VARIANTS
    const size = kind === 'keep' ? [floors, r, square] : isDocs(kind) ? [floors] : kind === 'hall' || kind === 'yard' ? [fns] : [variant]
    // An entry with code in it has a drawbridge: from a keep's plinth, or from a hall's front edge. None on a square keep,
    // whose corner faces the front.
    const bridge = !entry ? null : kind === 'hall' ? { from: 1.35, sill: 0.25 } : kind === 'keep' && !square ? { from: r + 0.25, sill: BASE } : null
    const make = () => {
      const pennants: THREE.Object3D[] = []
      const keep = kind === 'keep' ? buildKeep({ floors, entry, square, r })
        : kind === 'library' || kind === 'skill' ? buildLibrary({ floors, banner: kind === 'skill' ? C.lime : null })
        : kind === 'hall' ? guildhall(fns) : kind === 'yard' ? trainingYard(fns)
        : { office: blueprintOffice, vault, windmill, theatre, dyeworks, workshop: buildWorkshop, house: buildHouse, crate: buildCrate, dock: buildDock }[kind](variant)
      if (entry && kind !== 'keep') buildSpire(keep.group, keep.height)
      if (bridge) {
        const deck = drawbridge(bridge.from, bridge.sill)
        deck.rotation.y = FRONT - keep.group.rotation.y  // a hall is turned to the front already
        keep.group.add(deck)
      }
      // The language: a keep's own flag takes its colour; any other building flies a pennant on its roof.
      if (lang && kind === 'keep' && keep.flag) keep.flag.material = new THREE.MeshBasicMaterial({ color: lang.color, side: THREE.DoubleSide })
      else if (lang && !isDocs(kind)) {
        const p = pennant(lang.color)
        p.group.position.set(entry ? -0.6 : 0, keep.height - 0.15, 0)
        keep.group.add(p.group)
        pennants.push(p.group)
      }
      if (keep.flag) pennants.push(keep.flag)
      return { keep, pennants }
    }
    const placedAt = (x: number, z: number, height: number): Placed => ({ file, kind, x: isl.x + x, z: isl.z + z, island: isl.path, reach: Math.max(r + 0.65, bridge ? bridgeFoot(bridge.from) : 0), height })
    return { key: [kind, entry, lang?.color, ...size].join(), make, placedAt }
  }
  // A building of its own, for a plate: at x, y, z from its island's middle. Those that look the same share their baked
  // shapes; what moves stays apart, and each has its own windows to light.
  const baked = new Map<string, { keep: Keep; parts: ReturnType<typeof merged> }>()
  function building(id: string, isl: Island, x: number, y: number, z: number): Placed & { keep: Keep } {
    const { key, make, placedAt } = lookOf(id, isl)
    let of = baked.get(key)
    if (!of) {
      const { keep } = make()
      for (const o of [keep.flag, keep.spin]) o?.removeFromParent()
      baked.set(key, of = { keep, parts: merged(keep.group) })
    }
    const { keep, parts } = of, group = new THREE.Group(), windows = keep.windows.map(() => own(C.bg)), flag = keep.flag?.clone(), spin = keep.spin?.clone()
    for (const { geometry, material, shadow } of parts) {
      const floor = keep.windows.findIndex((w) => w === material), m = new THREE.Mesh(geometry, floor < 0 ? material : windows[floor])
      m.castShadow = m.receiveShadow = shadow
      group.add(m)
    }
    for (const o of [flag, spin]) if (o) group.add(o)
    group.quaternion.copy(keep.group.quaternion)
    group.userData = { fileId: id }
    group.position.set(x, y, z)
    return { ...placedAt(x, z, keep.height), keep: { group, windows, flag, spin, height: keep.height } }
  }
  // On the islands, buildings that look the same are one batch (batch.ts).
  const batch = createBatch(), models = new Map<string, ReturnType<ReturnType<typeof lookOf>['make']>>()
  world.add(batch.group)
  for (const isl of islands) {
    const land = buildIsland(isl.r, seedOf(isl.path), seaDepth(span))
    land.group.userData.plate = isl.path
    land.group.position.set(isl.x, 0, isl.z)
    world.add(land.group)
    lands.set(isl.path, land)
    let top = 0
    const flags = new THREE.Group(), texts: Label[] = []
    names.set(isl.path, texts)
    const put = (spot: Spot, x: number, z: number, y = 0) => {
      const { key, make, placedAt } = lookOf(spot.id, isl)
      let model = models.get(key)
      if (!model) {
        models.set(key, model = make())
        for (const p of model.pennants) p.removeFromParent()  // these rise on their own
      }
      const { keep, pennants } = model, pole = new THREE.Group(), p = placedAt(x, z, keep.height)
      p.one = batch.add(key, keep, { id: spot.id, island: isl.path, color: BUILDINGS[p.kind].color }, new THREE.Vector3(p.x, y, p.z))
      pole.position.set(x, y, z)
      pole.quaternion.copy(keep.group.quaternion)
      if (pennants.length) flags.add(pole.add(...pennants.map((o) => o.clone())))
      placed.set(spot.id, p)
      top = Math.max(top, p.height)
    }
    for (const s of isl.files) put(s, s.x, s.z)
    // A skill's island is a walled compound.
    if (isl.files.some((f) => buildingOf(f.path) === 'skill')) land.decor.add(bake(walls(isl.r - 0.8)))
    // Districts: a patch of ground with a curb and a name plate each, and a sand street to it from the middle. The
    // ground and names stay when zoomed far out (the buildings go): they stand in for what's there.
    isl.districts.forEach((d, i) => {
      const patch = buildDistrict(d.r, d.corner ? C.sand : DISTRICT_GROUNDS[i % DISTRICT_GROUNDS.length])  // a small folder's corner: a sand yard
      patch.group.position.set(d.x, 0, d.z)
      const reach = Math.hypot(d.x, d.z)
      if (reach > d.r) land.group.add(street(0, 0, d.x * (1 - d.r / reach), d.z * (1 - d.r / reach)))
      land.group.add(patch.group)
      for (const s of d.files) put(s, d.x + s.x, d.z + s.z, DISTRICT_H)
      texts.push(labels.add('district', `${d.name}${d.folder ? '/' : ''} · ${count(d.files.length)}`, { at: patch.plate.clone().add(patch.group.position), parent: land.group, show: () => !open }))
    })
    const flying = bake(flags)
    land.decor.add(flying)
    banners.set(isl.path, flying)
    // Its name's rank: pointed at, on the thread, then the bigger the sooner.
    const share = filesOn(isl).length / Math.max(1, map.files.length)
    islandLabels.set(isl.path, labels.add('island', isl.name, {
      at: new THREE.Vector3(0, top + 1.2, 0), parent: land.group, show: () => !open,
      rank: () => (over === isl.path ? -1 : shown.some((id) => placed.get(id)?.island === isl.path) ? 2.5 : 4 - share),
    }))
    texts.push(islandLabels.get(isl.path)!)
    lod.push(land.decor)
  }
  batch.build()

  sky.catchFalls(islands.flatMap((i) => lands.get(i.path)!.fallsAt.map(([x, z]): [number, number] => [i.x + x + world.position.x, i.z + z + world.position.z])))

  // ---- Imports: roads on the plaza within an island, one bridge per pair of islands ------------------
  const door = (p: Placed, y = 0.03) => {
    const [x, z] = around(p.reach, FRONT)
    return new THREE.Vector3(p.x + x, y, p.z + z)
  }
  const { roads: roadEdges, bridges: bridgeEdges } = connections(islands, map.imports)
  const roads = new Map<string, { a: string; b: string; i: number }>()  // i: its strip in `paving`
  const strips: THREE.Matrix4[] = [], UP = new THREE.Vector3(0, 1, 0)
  for (const e of roadEdges) {
    const key = [e.source_id, e.target_id].sort().join('\n')
    if (roads.has(key)) continue
    const from = door(placed.get(e.source_id)!), to = door(placed.get(e.target_id)!), len = from.distanceTo(to)
    if (len < 0.01) continue
    roads.set(key, { a: e.source_id, b: e.target_id, i: strips.length })
    strips.push(new THREE.Matrix4().compose(from.clone().lerp(to, 0.5).setY(0.06),  // clears a district's terrace
      new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(to.x - from.x, to.z - from.z)), new THREE.Vector3(0.4, 0.12, len)))
  }
  const paving = instances(box(1, 1, 1, own('#ffffff')), strips).children[0] as THREE.InstancedMesh
  paving.userData = { islands: [...roads.values()].map((r) => placed.get(r.a)!.island) }
  batch.near.add(paving)
  // Bridges and stepping stones curve around any island in their way (layout.wayBetween).
  const bridges = bridgeEdges.map((e) => {
    const pts = wayBetween(islandAt.get(e.a)!, islandAt.get(e.b)!, islands)
    const ends: [[number, number], [number, number]] = [pts[0], pts[pts.length - 1]]
    const built = buildBridge(pts, e.kind), group = bake(built.group)
    world.add(group)
    return { ...e, ends, group, deck: built.deck, path: built.path, plain: built.deck.color.clone() }
  })
  // Always connected: stepping stones to the parent folder's island wherever no import bridge joins them.
  const walks = walkways(islands, bridgeEdges).map((w) => {
    const built = buildStones(wayBetween(islandAt.get(w.a)!, islandAt.get(w.b)!, islands)), group = bake(built.group)
    world.add(group)
    return { ...w, path: built.path, group }
  })
  const ways: { a: string; b: string; path: THREE.Vector3[] }[] = [...bridges, ...walks]
  // ---- Routes: gates on the rim, each with a sand road to its handler's keep; requests come in from outside ----
  const fileAt = new Map(map.files.map((f) => [f.path, f.id]))
  // A route's gate at x, z facing `turn`, on an island or a plate whose middle is `parent`'s; `p` holds its handler.
  function routeGate(parent: THREE.Object3D, isl: Island, r: Route, p: Placed, { x, z, turn }: { x: number; z: number; turn: number }, size: number, phase: number): Request {
    const g = bake(buildGate(methodColor(r.name)))
    g.position.set(x, 0, z)
    g.rotation.y = turn
    g.scale.setScalar(size)
    g.userData.route = r
    const to = door(p).sub(new THREE.Vector3(isl.x, 0, isl.z)), len = Math.hypot(to.x - x, to.z - z)
    const road = box(0.45, 0.12, len, mat(C.sand), (x + to.x) / 2, 0.065, (z + to.z) / 2)
    road.rotation.y = Math.atan2(to.x - x, to.z - z)
    const m = mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(C.cream, C.impact))
    m.visible = false
    parent.add(g, road, m)
    return { m, from: new THREE.Vector3(x + Math.sin(turn) * 5, 2.5, z + Math.cos(turn) * 5), gate: new THREE.Vector3(x, 0.6, z), to: to.setY(0.3), phase }
  }
  const requests: Request[] = []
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
      const [x, z] = around(rim, angles[i])
      requests.push(routeGate(decor, isl, r, p, { x, z, turn: angles[i] }, size, i * 1.7))
    })
  }
  // A light flies in from outside the city, through the gate and up the road to the handler.
  const moveRequests = (t: number) => {
    for (const r of open?.requests ?? requests) {
      const u = ((t + r.phase) % 6) / 3
      r.m.visible = u < 1
      if (u < 0.5) r.m.position.lerpVectors(r.from, r.gate, u * 2)
      else if (u < 1) r.m.position.lerpVectors(r.gate, r.to, u * 2 - 1)
    }
  }
  type Built = (typeof bridges)[number]
  // The way from one keep's door to another's: straight across a plaza or a plate, or over the bridges and stepping
  // stones between their islands (through the air only where nothing joins them).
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
  guide.group.rotation.order = 'YXZ'  // she leans back from what she faces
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
  const critters = createCritters(), cast = new THREE.Group()
  cast.add(bull.group, critters.near, critters.far)  // one group, so stepping inside hides them without losing who was out
  world.add(cast)
  // The small ones live where you are: by the trees of the islands, or of the open plate.
  const settleCritters = () => (open
    ? critters.live([{ x: open.group.position.x, z: open.group.position.z, r: open.plan.half, trees: open.plan.trees }], open.group.position, open.plan.half * 2)
    : critters.live(islands.map((i) => ({ x: i.x, z: i.z, r: i.r, trees: lands.get(i.path)!.treesAt })), new THREE.Vector3(-world.position.x, 0, -world.position.z), span))
  settleCritters()

  // The sun stays low at the front left, far enough out to light (and shadow) the whole city.
  const aimSun = (at: THREE.Vector3, reach: number) => {
    sun.target.position.copy(at)
    sun.position.set(-8, 14, 22).multiplyScalar(reach / 14).add(at)
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: reach * 0.05, far: reach * 5 })
    sun.shadow.camera.updateProjectionMatrix()
  }
  const lightUp = () => {
    if (open) aimSun(open.group.position.clone().setY(0).add(world.position), open.plan.half * 1.6)
    else aimSun(new THREE.Vector3(), Math.max(14, span * 0.75))
  }
  lightUp()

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
  // What a route can lead to: "show()", or a Django class view, "Show".
  const handlers = new Map(map.files.flatMap((f) => f.sections.flatMap((s): [string, string][] => [...(s.class ? [[s.class.id, s.class.name] as [string, string]] : []), ...s.functions.map((fn): [string, string] => [fn.id, `${fn.name}()`])])))
  const handlerOf = (r: Route) => `${r.handler && handlers.has(r.handler) ? `${handlers.get(r.handler)} in ` : ''}${basename(r.path)}`
  // On a plate: the building or gate under the pointer (a gate leads to a route's handler, or to another folder).
  // or the walled block. Out over the archipelago: the island.
  function pickAt(e: PointerEvent): { keep?: Placed; gate?: Route; plate?: string } {
    const hit = inside ? undefined : hits(e, open ? [open.group] : [...landGroups, batch.group])[0], of = hit?.object.userData.islands as string[] | undefined
    if (of) return { plate: of[hit!.instanceId!] }
    let o: THREE.Object3D | null = hit?.object ?? null
    for (; o; o = o.parent) {
      if (open && o.userData.fileId) return { keep: standing(o.userData.fileId as string) }
      if (open && o.userData.route) return { gate: o.userData.route as Route }
      if (o.userData.plate !== undefined) return { plate: o.userData.plate as string }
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
    const { keep: p, gate, plate } = pickAt(e)
    over = p?.file.id ?? plate ?? null
    el.style.cursor = p || gate || plate !== undefined ? 'pointer' : ''
    if (gate) return opts.onHover(`${gate.name} · goes to ${handlerOf(gate)}`, e.clientX, e.clientY)
    const land = plate !== undefined ? `Open ${plateName(plate)} · ${count(filesIn(plate).length)}` : null
    const what = p && marked.tags?.get(p.file.id)
    opts.onHover(p ? `${p.file.path} · ${buildingLabel(p.file)}${what ? ` · ${what}` : ''}` : land,e.clientX, e.clientY)
  }
  let down: [number, number] | null = null
  const onDown = (e: PointerEvent) => { down = e.button === 0 ? [e.clientX, e.clientY] : null }
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return  // a drag, not a click
    const { desk, floor } = roomAt(e)
    if (desk) return opts.onPick(desk.userData.id as string)
    if (floor !== undefined && inside!.floor === null) return focus(floor)
    if (inside) return
    const { keep: p, gate, plate } = pickAt(e)
    if (gate) opts.onPick(gate.id)
    else if (p) opts.onPick(p.file.id)
    else if (plate !== undefined) flyTo(plate)
  }
  const onLeave = () => { over = null; hoverDesk(null); opts.onHover(null, 0, 0) }
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  // ---- Levels: the archipelago, one folder's city plate, inside one building -----------------------
  let here: Place = { island: null, file: null, floor: null }
  function move(place: Place) {
    const from = here
    here = place
    setTargets(from)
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
    if (!arrive && !fading && !targets.inView(t, camera)) aim(world.localToWorld(t.at.clone()), camera.zoom, angle())
  })
  function setTargets(from: Place) {
    if (here.file) return targets.set('Building', [])  // inside, the floors and desks are buttons already
    if (here.island === null) {
      return targets.set('Islands', islands.map((i) => ({ id: i.path, name: i.name, label: `Open ${i.name}: ${count(filesOn(i).length)}`, at: new THREE.Vector3(i.x, 1, i.z), go: () => flyTo(i.path) })), from.island)
    }
    const key = here.block ?? here.island, isl = islandOf(key)!, { plan, gates } = planOf(key), at = (x: number, y: number, z: number) => new THREE.Vector3(isl.x + x, y, isl.z + z)
    const came = (from.block ?? from.island) !== key && from.island !== null ? from.block ?? from.island : null  // the plate you came from
    targets.set(`Buildings in ${plateName(key)}`, [
      ...plan.lots.map((l) => ({ l, file: fileById.get(l.id)!, p: placed.get(l.id)! })).map(({ l, file, p }) => ({
        id: file.id, name: basename(file.path), label: `Open ${file.path}, ${buildingLabel(file)}`, at: at(l.x, p.height / 2, l.z), go: () => opts.onPick(file.id),
      })),
      ...plan.blocks.map((b) => ({ id: `${key}\n${b.name}`, name: b.name, label: `Open ${b.name}: ${count(b.files)}`, at: at(b.x, 1.2, b.z), go: () => flyTo(`${key}\n${b.name}`) })),
      ...gates.flatMap((g) => (g.to === undefined ? [] : [{ id: g.to, name: `→ ${plateName(g.to)}`, label: `Go to ${plateName(g.to)}`, at: at(g.x, 1.2, g.z), go: () => flyTo(g.to!) }])),
    ], from.file ?? came)
  }

  // The dock's buttons and the camera keys.
  function steer(m: Move) {
    if (m === 'home') flyTo(null)
    else if (m === 'back') back()
    else if (!fading && !arrive) eye.nudge(m, m.startsWith('turn') ? drawThread : undefined)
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
  // A flight, and what comes after it. A drag on the way cuts it short: you are there.
  let arrive: (() => void) | null = null
  const land = () => {
    const then = arrive
    arrive = null
    then?.()
  }
  function fly(target: THREE.Vector3, zoom: number, then: () => void) {
    arrive = then
    aim(target, zoom, MAP_VIEW, undefined, land)
  }
  controls.addEventListener('start', land)
  // Whatever is still under way, done: every command starts from a settled place.
  const settle = () => { while (fading || arrive) if (fading) moveFade(1); else land() }

  // ---- Plates: an open folder's files on a clean square board --------------------------------------
  type Gate = { to?: string; route?: Route; x: number; z: number; turn: number; size: number }  // to another folder, or to a route's handler
  const plans = new Map<string, { plan: Plan; gates: Gate[] }>()
  // A plate's key: its island's path; a walled block's has the blocks it is in after that, "app\nui/\nicons/".
  const islandOf = (key: string) => islandAt.get(key.split('\n')[0])
  const outer = (key: string) => (key.includes('\n') ? key.slice(0, key.lastIndexOf('\n')) : null)  // the plate a block stands on
  const blockOf = (key: string) => planOf(outer(key)!).plan.blocks.find((b) => key.endsWith(`\n${b.name}`))
  const plateName = (key: string) => (outer(key) === null ? islandOf(key)!.name : blockOf(key)!.name)
  const filesIn = (key: string) => (outer(key) === null ? filesOn(islandOf(key)!).map((f) => f.id) : blockOf(key)!.ids)
  // The plate a file's building stands on.
  function plateOf(id: string) {
    let key = placed.get(id)!.island
    for (;;) {
      const block = planOf(key).plan.blocks.find((b) => b.ids.includes(id))
      if (!block) return key
      key += `\n${block.name}`
    }
  }
  function planOf(key: string) {
    const known = plans.get(key)
    if (known) return known
    const isl = islandOf(key)!, ids = filesIn(key), up = outer(key), pathOf = (id: string) => fileById.get(id)!.path
    const entry = ids.filter((id) => doorRank(pathOf(id)) < doorRank('')).sort((a, b) => doorRank(pathOf(a)) - doorRank(pathOf(b)))[0] ?? ids.find((id) => entries.has(id)) ?? null
    const plan = layPlate(ids.map((id) => ({ id, path: pathOf(id), r: widths.get(id)! + 0.7, h: placed.get(id)!.height, job: BUILDINGS[kinds.get(id)!].job })), entry, up === null ? isl.path : blockOf(key)!.base)
    // A gate towards each folder a bridge or stepping stones lead to (from a block: back to the plate it stands on),
    // and one per web route near its handler.
    const next = [...new Set(ways.flatMap((w) => (w.a === key ? [w.b] : w.b === key ? [w.a] : [])))].sort()
    const doors = [...(up === null ? next.map((to) => ({ to, x: islandAt.get(to)!.x - isl.x, z: islandAt.get(to)!.z - isl.z })) : [{ to: up, x: -1, z: 0 }]),
      ...(byIsland.get(isl.path) ?? []).flatMap(({ route, p }) => plan.lots.filter((l) => l.id === p.file.id).map(({ x, z }) => ({ route, x, z })))]
    const rim = plan.half - 0.7, size = Math.min(0.7, (Math.PI * 2 * rim) / (doors.length * GATE))  // small, so one at the front hides no building
    const angles = gateAngles(doors.map((d) => (d.x || d.z ? Math.atan2(d.x, d.z) : FRONT)), rim)
    const gates = doors.map((d, i): Gate => ({ ...('to' in d ? { to: d.to } : { route: d.route }), ...edgeAt(angles[i], rim), size }))
    plans.set(key, { plan, gates })
    return plans.get(key)!
  }
  // Where the camera sees the whole plate.
  function frameOf(key: string) {
    const isl = islandOf(key)!, { half } = planOf(key).plan
    return { at: new THREE.Vector3(isl.x, 1.5, isl.z).add(world.position), zoom: tallView / Math.max(half * 0.74 + 2.5, (half * 1.45) / camAspect()) }
  }
  const camAspect = () => (container.clientWidth || 1) / (container.clientHeight || 1)
  function buildPlate(key: string): Open {
    const isl = islandOf(key)!, { plan, gates } = planOf(key), { group, props } = board(plan, seedOf(key))
    const on = new Map<string, Placed>(), names: Label[] = [], roads = new THREE.Group()
    const show = () => open?.group === group && !inside && !fading
    group.position.set(isl.x, 0, isl.z)
    group.add(roads)
    const longest = Math.max(1, ...plan.lots.map((l) => fileById.get(l.id)!.lines))
    for (const l of plan.lots) {
      const p = building(l.id, isl, l.x, l.y ?? 0, l.z)
      group.add(p.keep.group)
      on.set(l.id, p)
      const top = new THREE.Box3().setFromObject(p.keep.group).max.y + 0.15
      names.push(labels.add('file', basename(p.file.path), {  // pointed at, on the thread, the entry, then the bigger the sooner
        at: new THREE.Vector3(l.x, top, l.z), parent: group, show: () => show() && !marked.tags?.has(l.id), rank: () => (over === l.id ? -1 : shown.includes(l.id) ? 2.5 : l.id === plan.entry ? 3.5 : 7 - p.file.lines / longest),
      }))
    }
    for (const d of plan.districts) names.push(labels.add('district', `${d.name} · ${count(d.files)}`, { at: new THREE.Vector3(d.x + d.w / 2, 0.9, d.z + d.w / 2), parent: group, show }))  // at its front corner
    plan.blocks.forEach((b, i) => {
      const walls = walledBlock(b, DISTRICT_GROUNDS[i % DISTRICT_GROUNDS.length], seedOf(`${key}\n${b.name}`))
      walls.userData.plate = `${key}\n${b.name}`
      group.add(walls)
      names.push(labels.add('block', `${b.name} · ${count(b.files)}`, { at: new THREE.Vector3(b.x, 2.8, b.z), parent: group, show, onClick: () => flyTo(`${key}\n${b.name}`) }))
      names[names.length - 1].el.tabIndex = -1  // Tab reaches blocks and gates themselves (setTargets)
    })
    const requests = gates.flatMap((g, i) => {
      const at = new THREE.Vector3(g.x, 3 * g.size, g.z)
      if (g.route) {
        names.push(labels.add('gate', g.route.name, { at, parent: group, color: methodColor(g.route.name), show }))
        return [routeGate(group, isl, g.route, on.get(fileAt.get(g.route.path)!)!, g, g.size, i * 1.7)]
      }
      const way = buildGate(C.sand)
      way.position.set(g.x, 0, g.z)
      way.rotation.y = g.turn
      way.scale.setScalar(g.size)
      way.userData.plate = g.to
      group.add(way)
      names.push(labels.add('sign', `→ ${plateName(g.to!)}`, { at, parent: group, show, onClick: () => flyTo(g.to!) }))
      names[names.length - 1].el.tabIndex = -1
      return []
    })
    const things = [...group.children.filter((o) => o.userData.fileId || o.userData.route || o.userData.plate !== undefined), ...props.children]
    return { key, group, plan, placed: on, things, roads, requests, names, props, rise: fade([]), islands: fade([...lands.values(), ...bridges, ...walks, batch].map((x) => x.group)) }
  }
  // The island fades while the plate comes up in its place.
  function raise(key: string, then: () => void) {
    const { at, zoom } = frameOf(key)
    fly(at, zoom, () => {
      open = buildPlate(key)
      world.add(open.group)
      lightUp()
      settleCritters()
      dress()
      repaint()
      open.rise = fade([open.group])
      open.rise.set(0)
      fadeThen([[open.islands, 0], [open.rise, 1]], then)
    })
  }
  // And back: the plate sinks, the islands return.
  function lower(then: () => void) {
    if (!open) return then()
    const gone = open
    gone.rise = fade([gone.group])
    fadeThen([[gone.rise, 0], [gone.islands, 1]], () => {
      open = null
      labels.remove(gone.names)
      gone.group.removeFromParent()
      gone.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
      lightUp()
      settleCritters()
      repaint()
      then()
    })
  }
  // To a folder's plate, or (null) out to the archipelago: out of the room, off the old plate, over, and up.
  function travel(to: string | null, then: () => void) {
    leaveRoom(() => {
      solid()
      if ((open?.key ?? null) === to) then()
      else lower(() => (to === null ? then() : raise(to, then)))
    })
  }

  // The thread goes on in another folder: back out to the two islands, one arc drawn from this one to that, then down
  // into its plate.
  let leap: { group: THREE.Group; start: number } | null = null
  function leapTo(to: string, then: () => void) {
    const a = islandOf(open!.key)!, b = islandOf(to)!
    leaveRoom(() => {
      solid()
      lower(() => {
        const from = new THREE.Vector3(a.x, 1, a.z), end = new THREE.Vector3(b.x, 1, b.z), far = from.distanceTo(end), mid = from.clone().lerp(end, 0.5)
        const reach = far / 2 + Math.max(a.r, b.r) + 3, zoom = tallView / (reach * Math.max(0.8, 1 / camAspect())), at = mid.clone().add(world.position)
        const curve = new THREE.CatmullRomCurve3([from, mid.setY(3 + far * 0.2), end]), unit = ((tallView * 2) / (container.clientHeight || 1)) / zoom
        const group = new THREE.Group()
        for (const [r, m, order] of [[7.5, inkMat, 60], [5.5, walkMat, 61]] as const) {
          const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, unit * r, 8), m)
          tube.renderOrder = order
          tube.geometry.setDrawRange(0, 0)
          group.add(tube)
        }
        world.add(group)
        leap = { group, start: Infinity }
        fly(at, zoom, () => {
          leap!.start = clock.getElapsedTime()
          fly(at, zoom, () => {  // holds still while the arc draws itself
            group.removeFromParent()
            for (const m of group.children) (m as THREE.Mesh).geometry.dispose()
            leap = null
            raise(to, then)
          })
        })
      })
    })
  }
  function moveLeap(t: number) {
    if (!leap) return
    const u = Math.min(1, Math.max(0, (t - leap.start) / (FLY_S * 0.8)))
    for (const m of leap.group.children) {
      const { geometry } = m as THREE.Mesh
      geometry.setDrawRange(0, Math.floor((geometry.index!.count * u) / 3) * 3)
    }
  }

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
    const own = shape(p.keep!.group), step = door(p, 0).add(world.position)
    for (const y of [0, 2]) for (const side of [-0.8, 0.8]) {
      const v = new THREE.Vector3(side, 0, 0).applyQuaternion(camera.quaternion).add(step).setY(y).project(camera)
      own.flat.expandByPoint(new THREE.Vector2(v.x, v.y))
    }
    return (open?.things ?? []).filter((o) => {
      if (o === p.keep!.group) return false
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
    const p = standing(inside.id)!, { floor, radius, floorH, height, base } = inside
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
      lightUp()
      then()
    })
  }
  // Where a plate's key is, as a Place.
  const placeAt = (key: string | null): Place => ({ island: key === null ? null : key.split('\n')[0], ...(key !== null && outer(key) !== null && { block: key }), file: null, floor: null })
  // Open a folder's plate (or a walled block's), or (null) go out to the whole archipelago.
  function flyTo(key: string | null) {
    const to = key !== null && islandOf(key) ? key : null
    settle()
    move(placeAt(to))
    travel(to, () => {
      const { at, zoom } = to === null ? { at: home, zoom: 1 } : frameOf(to)
      aim(at, zoom, MAP_VIEW)
    })
  }
  // One level up: from a floor to the building, from the building to its folder, from a block to the plate it stands on, from the folder to all of them.
  function back() {
    settle()
    if (inside && !inside.leaving && inside.floor !== null && !inside.crowded && inside.floors.length > 1) focus(null)
    else flyTo(here.file ? here.block ?? here.island : here.block ? outer(here.block) : null)
  }
  // Open a file, at one of its floors or at all of them: its folder's plate first, then inside.
  function enter(id: string, floor?: number) {
    const p = placed.get(id)
    if (!p || !canEnter(p.kind)) return  // workshops, houses, crates and docks stay shut
    settle()
    if (inside?.id === id) return floor === undefined ? undefined : focus(floor)
    const key = plateOf(id)
    move({ ...placeAt(key), file: id })
    travel(key, () => stepIn(id, floor))
  }
  // The camera holds still while the walls fade, then moves in at the same angle.
  function stepIn(id: string, floor?: number) {
    const p = standing(id)!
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
    const shell = fade([p.keep!.group, guide.group, cast, ...inFront(p)])
    world.add(room.group)
    room.visit(visited)
    paint(room)
    const now: Inside = { ...room, id, floor: null, shell, dims: new Map(), signs: [], names: [], leaving: false }
    inside = now
    now.floor = floor !== undefined && floor < room.floors.length ? floor : room.crowded || room.floors.length === 1 ? floorOf(visited) ?? 0 : null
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
    move({ ...placeAt(open!.key), file: id, floor: now.floor })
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
    plaque = labels.add('plaque', step.name, { at: new THREE.Vector3(), parent: world, small: step.small, color, show: () => !!standing(step.file) && (!inside || inside.id === step.file) })
    if (!camera) return
    settle()
    if (inside && inside.id === step.file) {
      const floor = floorOf(step.node)
      if (inside.floor !== null && floor !== undefined) focus(floor)
      return
    }
    const key = plateOf(step.file)
    move(placeAt(key))
    const go = open && islandOf(open.key) !== islandOf(key) && !opts.reduced ? leapTo : travel
    go(key, () => {
      const there = standing(step.file)!
      ghosts = fade(inFront(there))
      fadeThen([[ghosts, 0.15]], () => aim(new THREE.Vector3(there.x, there.height * 0.45, there.z).add(world.position), tallView / Math.max(5, there.height * 0.95), angle()))
    })
  }
  // Over the keep's roof; inside, over the desk itself (or the room, for a step on the whole file).
  function placePlaque() {
    const p = standing(stepAt?.file)
    if (!plaque || !stepAt || !p) return
    const desk = inside?.desks.find((d) => d.userData.id === stepAt!.node)
    plaque.parent = desk ?? world
    if (desk) plaque.at.set(0, 1.2, 0)
    else plaque.at.set(p.x, inside ? inside.base + inside.height : p.height + 1.1, p.z)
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
  let avoid: () => Rect[] = () => []
  let thick = false  // the pointer is on the thread
  // On the side of the building that faces the camera, at the floor of the class that holds the step.
  function knotSpot(s: NonNullable<Stop>, toward: THREE.Vector3) {
    const p = standing(s.file)!, floors = canEnter(p.kind) ? Math.min(MAX_FLOORS, Math.max(1, p.file.sections.length)) : 1
    const y = s.floor === null ? p.height * 0.6 : (p.height * 0.85 * (s.floor + 0.5)) / floors
    return new THREE.Vector3(p.x + toward.x * p.reach * 0.85, Math.max(0.5, y), p.z + toward.z * p.reach * 0.85)
  }
  function drawThread() {
    for (const o of yarn.children) (o as THREE.Mesh).geometry.dispose()
    yarn.clear()
    beads = []
    knotAt = knots.stops.map(() => null)
    const toward = angle().setY(0).normalize(), side = new THREE.Vector3(-toward.z, 0, toward.x)
    // Its runs: one over the whole archipelago; on a plate, one per visit to this folder, in and out by its edge.
    type Run = { pts: THREE.Vector3[]; at: number[] }  // the arcs' control points, and the step each one leads to
    const runs: Run[] = []
    let run: Run | null = null, away: string | null = null  // away: the file it is at meanwhile, on another plate
    const arcTo = ({ pts, at }: Run, p: THREE.Vector3, i: number) => {
      const prev = pts[pts.length - 1], mid = prev.clone().lerp(p, 0.5)
      mid.y = Math.max(prev.y, p.y) + 1.2 + prev.distanceTo(p) * 0.12  // a raised arc, higher for a longer way
      pts.push(mid, p)
      at.push(i, i)
    }
    knots.stops.forEach((s, i) => {
      if (!s || !placed.has(s.file)) return
      const here = standing(s.file)
      if (!here) {
        if (run) arcTo(run, wayOut(s.file), i)
        run = null
        away = s.file
        return
      }
      const p = knotSpot(s, toward)
      p.addScaledVector(side, knotAt.filter((k) => k && k.distanceTo(p) < 0.6).length * 0.8)  // steps on one floor sit side by side
      if (!run) runs.push(run = { pts: [away === null ? door(here, 0.05) : wayOut(away)], at: [i] })  // it rises from step 1's doorstep
      arcTo(run, p, i)
      knotAt[i] = p
    })
    for (const r of runs) drawRun(r.pts, r.at.findLastIndex((i) => i <= knots.current))
    moveBeads(clock.getElapsedTime())
  }
  // Where the thread leaves the open plate for a file on another: over the walled block it is in, the gate back to the
  // plate this block stands on, or the gate to its folder.
  function wayOut(id: string) {
    const { key, plan } = open!, isl = islandOf(key)!, to = placed.get(id)!, up = outer(key)
    const { x, z } = plan.blocks.find((b) => b.ids.includes(id)) ?? planOf(key).gates.find((g) => g.to === (up ?? to.island)) ?? edgeAt(Math.atan2(to.x - isl.x, to.z - isl.z), plan.half)
    return new THREE.Vector3(isl.x + x, 1.6, isl.z + z)
  }
  const pixel = () => (camera.top - camera.bottom) / (container.clientHeight || 1) / (open ? frameOf(open.key).zoom : 1)  // world units per CSS pixel, seen whole
  // One run of arcs through `pts`, walked as far as point `reached`.
  function drawRun(pts: THREE.Vector3[], reached: number) {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const n = Math.max(60, Math.round(curve.getLength() * 6)), all = curve.getPoints(n)
    const cut = Math.round((Math.max(0, reached) / (pts.length - 1)) * n)
    const unit = pixel() * (thick ? 1.4 : 1)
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
  }
  // Other questions' threads: thin, dim lines on the ground from door to door, all of them one mesh. On a plate, a way
  // to a file elsewhere runs to where the thread would leave it.
  const past = new THREE.Group(), pastMat = new THREE.MeshBasicMaterial({ color: C.plum }), PAST_Y = 0.2  // plum: no ground has it; the height clears the curbs
  world.add(past)
  let pastWays: [string, string][] = []
  function drawStrands() {
    past.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    past.clear()
    const tubes = new THREE.Group(), r = pixel() * 2
    for (const [a, b] of pastWays) {
      const from = standing(a), to = standing(b), here = from ?? to
      if (!here) continue
      const pts = from && to ? floorPath(from, to, PAST_Y) : [door(here, PAST_Y), wayOut(from ? b : a).setY(PAST_Y)]
      tubes.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * 2, r, 4), pastMat))
    }
    if (tubes.children.length) past.add(bake(tubes))
  }
  function setStrands(ways: [string, string][]) {
    pastWays = ways
    drawStrands()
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
      const on = !!at && !inside && !leap && x > 0 && x < w && y > 0 && y < h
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
  let arrived = -9
  let host: Placed | null = null  // the keep she's walking to; it pulses when she gets there
  const stretch = (p: Placed | null | undefined, k: number) => { p?.one?.stretch(k); p?.keep?.group.scale.set(k, 1, k) }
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
    const last = standing(steps[steps.length - 1]), before = standing(shown[shown.length - 1])
    shown = steps
    if (!grew || !last || !before || opts.reduced) return stand()
    host = last
    const pts = floorPath(before, last, 0)
    const far = lengthsOf(pts).reduce((a, b) => a + b, 0)
    walk = { pts, start: clock.getElapsedTime(), time: Math.min(4, Math.max(1.1, far / 12)) }  // a long way takes longer, up to a point
  }
  // Ariadne at the last step here, or else by the entry.
  function stand() {
    const p = standing(shown.findLast((id) => standing(id))) ?? standing(open?.plan.entry) ?? start
    walk = null
    stretch(host, 1)
    host = null
    guide.group.rotation.x = 0
    if (!p) return
    post.copy(door(p, 0))
    guide.group.position.copy(post)
    if (!bull.group.visible) return
    retreat.subVectors(post, bull.group.position).setY(0).normalize()  // away from the Minotaur
    facing = Math.atan2(-retreat.x, -retreat.z)  // she turns to look
    const front = new THREE.Vector3(Math.sin(FRONT), 0, Math.cos(FRONT))
    retreat.addScaledVector(front, Math.max(0, -retreat.dot(front))).setLength(STEP_BACK)  // but not into the building behind her
  }

  // ---- Her reactions: a building that lights up makes her look up, a blast makes her step back --------
  const LOOK_S = 1.6, STEP_BACK = 0.7
  let facing = 0  // which way she stands when nothing catches her eye
  const post = new THREE.Vector3(), retreat = new THREE.Vector3()  // her place, and her step away from it
  let look: { id: string; start: number | null } | null = null  // the building that lit up; no start until she's there
  function react(t: number) {
    const lit = look && !walk && !fading && !arrive ? standing(look.id) : undefined
    let up = 0, turn = 0
    if (look && lit) {
      const s = t - (look.start ??= t), to = Math.atan2(lit.x - post.x, lit.z - post.z) - facing
      up = gesture(s, LOOK_S)
      turn = Math.atan2(Math.sin(to), Math.cos(to))  // the short way round
      if (s >= LOOK_S) look = null
    }
    guide.head.rotation.x = -0.5 * up
    guide.group.rotation.y = facing + turn * up
  }
  // The same thread and marks, on whichever buildings stand now.
  function repaint() {
    show(marked)
    stand()
    drawThread()
    drawStrands()
  }

  let mood: Mood = 'golden'
  // What's there only for looks. "Less scenery" drops all of it, presenter mode just the critters.
  let scenery = true, presenting = false, slow = 0
  const lively = () => !opts.reduced && scenery && !presenting && slow < SLOW.critters
  function dress() {
    critters.show(lively() ? mood : null)
    for (const land of lands.values()) {
      land.props.visible = scenery
      land.detail.visible = slow < SLOW.undersides
    }
    if (open) open.props.visible = scenery
    sky.near.visible = scenery
    sky.thin(slow >= SLOW.sea)
  }
  const pace = createPace((level) => { slow = level; dress() })
  let shows = only(mood)  // the moods in the sky now: two of them while it turns
  const paint = (room: Interior) => {
    tint(room.glass.color, shows, (m) => PANE[m][0])
    tint(room.glass.emissive, shows, (m) => PANE[m][1])
  }
  const turn = createTurn(opts.reduced, (b) => {
    shows = b
    sky.paint(b)
    light(b, { fill, sun, rim })
    if (inside) paint(inside)
  })
  function setMood(m: Mood) {
    mood = m
    turn.set(m)
    dress()
    guide.lantern(m === 'night')
  }
  dress()
  setTargets(here)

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
    const back = THREE.MathUtils.smoothstep(since, 0.25, 0.85)  // Ariadne, once the axe is down; she stays there
    guide.group.position.copy(post).addScaledVector(retreat, back)
    guide.group.rotation.x = -0.2 * back
  }
  let hot: THREE.MeshLambertMaterial[] = []  // lit windows that breathe at night
  let tagNames: Label[] = []  // "added · signer.py" over the buildings that differ between two versions
  type Marked = { floors?: Map<string, number[]>; rings?: Map<string, string>; tags?: Map<string, What>; linked?: Set<string>; pathColor?: string; visited?: string | null; yarn?: number; pulse?: string | null; hops?: Map<string, number>; walk?: string[]; warmth?: Map<string, number> }
  let marked: Marked = {}
  function show(marks: Marked) {
    if (marks !== marked) {  // not a repaint
      const last = marks.walk?.at(-1), before = marked.floors?.get(last ?? '')
      look = last && !opts.reduced && marks.floors?.get(last)?.some((i) => !before?.includes(i)) ? { id: last, start: null } : null
    }
    marked = marks
    const { floors = new Map(), rings = new Map(), tags = new Map(), linked = new Set(), pathColor = C.sky, visited: at = null, yarn: left = 1, pulse: origin = null, hops = new Map(), walk: ids = [], warmth = new Map() } = marks
    guide.ball.scale.setScalar(left)
    const o = standing(origin)
    bull.group.visible = !!o
    if (o) {
      bull.group.position.set(o.x + Math.sin(FRONT - 0.9) * (o.reach + 0.4), 0, o.z + Math.cos(FRONT - 0.9) * (o.reach + 0.4))
      bull.group.rotation.y = FRONT
    }
    visited = at
    inside?.visit(at)
    const [glass, glow] = GLOW[mood]
    hot = []
    for (const [id, p] of open?.placed ?? placed) {
      const lit = new Set<number>(floors.get(id) ?? [])
      p.one?.light(lit, glass)
      p.keep?.windows.forEach((w, i, all) => {
        const on = all.length === 1 ? lit.size > 0 : lit.has(i)  // one window: lit if any floor is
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
      const p = standing(id)
      if (!p) continue
      const ring = mesh(new THREE.TorusGeometry(p.reach + 0.1, 0.1, 6, 40), mat(color, color), p.x, 0.1, p.z)
      ring.rotation.x = Math.PI / 2
      ringGroup.add(ring)
      blast?.rings.push({ m: ring, hop: hops.get(id) ?? 1 })
    }
    for (const b of open?.plan.blocks ?? []) {  // a walled block stands for the files in it
      const color = rings.get(b.ids.find((id) => rings.has(id)) ?? '')
      if (!color) continue
      const ring = mesh(new THREE.TorusGeometry(b.w * 0.75, 0.15, 6, 40), mat(color, color), open!.group.position.x + b.x, 0.1, open!.group.position.z + b.z)
      ring.rotation.x = Math.PI / 2
      ringGroup.add(ring)
    }
    labels.remove(tagNames)
    const tag = (text: string, x: number, y: number, z: number, id?: string, color?: string) =>
      labels.add('file', text, { color, at: new THREE.Vector3(x, y, z), parent: world, show: () => !inside && !fading, rank: () => (id && over === id ? -1 : 3.2) })  // pointed at, else after the islands' names
    tagNames = [...tags].flatMap(([id, what]) => {
      const p = standing(id)
      return p ? [tag(`${what} · ${basename(p.file.path)}`, p.x, p.height + 0.6, p.z, id, C[TINT[what as What]])] : []
    })
    for (const b of open?.plan.blocks ?? []) {
      const n = b.ids.filter((id) => tags.has(id)).length
      if (n) tagNames.push(tag(`${n} ${n === 1 ? 'file differs' : 'files differ'}`, open!.group.position.x + b.x, 1.6, open!.group.position.z + b.z))
    }
    const road = new THREE.Color()
    for (const r of roads.values()) paving.setColorAt(r.i, road.set(linked.has(r.a) && linked.has(r.b) ? pathColor : C.light))  // pale stone: sand would read as thread orange at golden hour
    if (paving.instanceColor) paving.instanceColor.needsUpdate = true
    if (open) {  // a plate has streets: an import shows as a road of its own only where the thread or the blast uses it
      for (const o of open.roads.children) (o as THREE.Mesh).geometry.dispose()
      open.roads.clear()
      for (const { a, b } of roads.values()) {
        const pa = standing(a), pb = standing(b)
        if (!pa || !pb || !linked.has(a) || !linked.has(b)) continue
        const from = door(pa).sub(open.group.position), to = door(pb).sub(open.group.position)
        const strip = box(0.4, 0.12, from.distanceTo(to), mat(pathColor), (from.x + to.x) / 2, 0.06, (from.z + to.z) / 2)
        strip.rotation.y = Math.atan2(to.x - from.x, to.z - from.z)
        open.roads.add(strip)
      }
    }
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
  const risings: { start: number; banners: THREE.Object3D; names: Label[] }[] = []
  const lifting: { start: number; b: ReturnType<typeof skyBird>; x: number; z: number; a: number }[] = []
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
      banners.get(isl.path)!.visible = !on && !clearings.has(isl.path)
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
      banners.get(path)!.visible = true
      if (opts.reduced) continue
      risings.push({ start: t, banners: banners.get(path)!, names: names.get(path) ?? [] })
      for (let k = 0; k < 3 && lively(); k++) {
        const b = skyBird(0.7 + k * 0.1)
        world.add(b.group)
        lifting.push({ start: t + k * 0.15, b, x: isl.x, z: isl.z, a: FRONT + k * 2.1 })
      }
    }
    // Details come in: banners rise up their poles and names fade in (0.6 s); birds lift off and fly out (2.5 s).
    for (const r of [...risings]) {
      const u = Math.min(1, (t - r.start) / 0.6), up = 1 - (1 - u) ** 2
      r.banners.scale.y = Math.max(0.01, up)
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

  let pulsing: string | null = null
  function pulse(id: string | null) {
    stretch(placed.get(pulsing ?? ''), 1)
    stretch(standing(pulsing), 1)
    pulsing = id
  }

  // ---- Loop ---------------------------------------------------------------------------------------
  const clock = new THREE.Clock()
  let onFrame: ((canvas: HTMLCanvasElement) => void) | null = null
  px.renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    pace(t)
    turn.move(t)
    moveClearings(t)  // with reduced motion too: then it is a short fade
    if (!opts.reduced) {
      critters.move(t, camera)
      moveBeads(t)
      moveBlast(t)
      moveRequests(t)
      if (!open) for (const land of lands.values()) if (land.decor.visible) land.move(t)
      for (const br of bridges) if (br.kind === 'rope') br.group.position.set(Math.sin(t * 1.3 + br.ends[0][0]) * 0.06, 0, Math.cos(t * 1.1 + br.ends[0][1]) * 0.06)
      for (const w of hot) w.emissiveIntensity = 0.75 + 0.25 * Math.sin(t * 2)
      world.position.y = Math.sin(t * 0.4) * 0.12  // the archipelago drifts
      sky.drift(t)
      batch.glow(mood === 'night' ? 0.75 + 0.25 * Math.sin(t * 2) : 1)
      for (const p of open?.placed.values() ?? []) {
        if (p.kind === 'keep' && p.keep?.flag) p.keep.flag.rotation.y = Math.sin(t * 3 + p.x) * 0.35
        if (p.keep?.spin) p.keep.spin.rotation.z = t * 0.5  // windmill sails
      }
    }
    if (walk) {
      const u = Math.min(1, (t - walk.start) / walk.time)
      const here = alongPath(walk.pts, u), ahead = alongPath(walk.pts, Math.min(1, u + 0.02))
      guide.group.position.set(here.x, Math.abs(Math.sin(u * Math.PI * 6)) * 0.08, here.z)
      for (const br of bridges) br.deck.emissive.set(u < 1 && onBridge(br, here) ? C.thread : '#000000')  // it glows under her feet
      if (ahead.distanceTo(here) > 1e-4) facing = Math.atan2(ahead.x - here.x, ahead.z - here.z)
      if (u === 1) {
        post.copy(here)
        walk = null
        arrived = t
      }
    } else if (host) {  // a happy hop where she arrived, and the keep answers with one pulse
      const u = Math.min(1, (t - arrived) / 0.5), up = Math.sin(u * Math.PI)
      guide.group.position.y = up * 0.35
      stretch(host, 1 + up * 0.1)
      if (u === 1) host = null
    }
    react(t)
    if (inside && !opts.reduced) inside.move(t)
    if (fading) moveFade((t - fading.start) / FADE_S)
    if (open) open.group.position.y = (open.rise.opacity - 1) * 4
    if (!opts.reduced) stretch(standing(pulsing), 1 + 0.08 * Math.abs(Math.sin(t * 4)))
    eye.tick()
    // Zoomed far out, islands become labelled shapes: a few plain roofs, no decoration.
    const seen = (camera.top - camera.bottom) / camera.zoom, far = seen > LOD_SEEN || slow >= SLOW.far
    for (const decor of lod) decor.visible = !far
    batch.setFar(far)
    guide.group.scale.setScalar(Math.min(3, Math.max(0.7, (GUIDE_PX * seen) / (container.clientHeight || 1) / GUIDE_H)))
    placePlaque()
    yarn.visible = !inside && !leap
    past.visible = !inside
    past.position.y = open ? open.group.position.y : 0  // it comes up with its plate
    moveLeap(t)
    sky.follow(camera)
    px.render(scene, camera)
    onFrame?.(el)  // right away: the browser clears a WebGL canvas once the frame is shown
    labels.update(camera, avoid())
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
    setStrands,
    pinKnots(els: (HTMLElement | null)[]) { pins = els },
    keepOut(boxes: () => Rect[]) { avoid = boxes },  // screen boxes over the scene that names must not go under
    setFocus(on: boolean) { veil.visible = on },
    setFog,
    watch(each: typeof onFrame) { onFrame = each },  // gets the canvas after every frame, to record it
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
