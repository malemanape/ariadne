// The repo as a pixel-art archipelago: folders are islands, files are keeps, imports are roads and bridges.
// Smooth shapes under the mode's mood (mood.ts), then the pixel pass (pixel.ts) turns the render into palette pixels.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { around, FRONT, box, bridge as buildBridge, gate as buildGate, own, sagAt, library as buildLibrary, workshop as buildWorkshop, house as buildHouse, crate as buildCrate, dock as buildDock, spire as buildSpire, island as buildIsland, keep as buildKeep, mat, mesh, plaque, rng, walls, type Keep, type Section } from './builders'
import { ariadne as buildAriadne, bird, firefly, minotaur } from './characters'
import { keepInterior, libraryInterior, type Interior } from './interiors'
import { buildingOf, connections, GATE, gateAngles, layout, route, seedOf, squareKeeps, type Building, type Spot } from './layout'
import { flows } from './marks'
import { driftSky, GLOW, LIGHTS, PANE, sky, type Mood } from './mood'
import { C, methodColor } from './palette'
import { createPixelRenderer } from './pixel'
import { roomOf } from './room'

export type MapFile = { id: string; path: string; lines: number; sections: Section[] }
type Edge = { source_id: string; target_id: string }
// Ids: doc sections that hold a `code` block; functions and classes that are `documented` (a docstring) or `decorated`.
export type Route = { id: string; name: string; path: string; handler: string | null }  // name: "GET /items/{id}"
export type RepoMap = { files: MapFile[]; routes: Route[]; code: string[]; documented: string[]; decorated: string[]; imports: Edge[]; calls: Edge[]; inherits: Edge[]; links: Edge[]; embeds: Edge[] }
type Placed = { file: MapFile; keep: Keep; kind: Building; x: number; z: number; island: string }

export const MAX_FLOORS = 7
const HAS_FLOORS = new Set<Building>(['keep', 'library', 'skill'])
const LOD_SEEN = 130  // world units top to bottom beyond which islands drop their buildings
const LABEL_SEEN = 45  // labels are drawn for this view height and grow past it
const ENTRY_NAMES = new Set(['__main__.py', 'main.py', 'app.py', 'cli.py', 'manage.py', 'server.py', 'wsgi.py', 'asgi.py'])
const ROOM_VIEW = new THREE.Vector3(30, 8, 30)  // near eye level, so an opened keep's floors don't hide each other

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1)

function entryIds(files: MapFile[]) {
  const named = files.filter((f) => ENTRY_NAMES.has(basename(f.path)))
  const inits = files.filter((f) => basename(f.path) === '__init__.py').sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  return new Set((named.length ? named : inits.slice(0, 1)).map((f) => f.id))
}

// Where you are: the whole archipelago (both null), over one island, or inside one of its buildings.
export type Place = { island: string | null; file: string | null }

export type CityOptions = {
  reduced: boolean
  pixel: number  // screen pixels per rendered pixel, 1–4
  onPick: (id: string) => void  // a keep (file id) or, inside a file, a desk (function id)
  onHover: (label: string | null, x: number, y: number) => void
  onPlace?: (place: Place) => void  // moved to another level
}

export function createCity(container: HTMLElement, map: RepoMap, opts: CityOptions) {
  const px = createPixelRenderer(container)
  const el = px.renderer.domElement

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
  const controls = new OrbitControls(camera, el)
  controls.enableDamping = true
  controls.enablePan = false
  controls.zoomToCursor = true  // panning is off: this is how you get closer to something off-centre
  controls.minZoom = 0.3
  controls.autoRotate = !opts.reduced
  controls.autoRotateSpeed = 0.4
  controls.addEventListener('start', () => {
    controls.autoRotate = false
    goal.moving = false  // a drag takes over from a glide
  })

  // ---- Layout: folders are islands (layout.ts), files are keeps on them ------------------------------
  const world = new THREE.Group()
  scene.add(world)
  const landscape = new THREE.Group()  // signposts: one group, so stepping inside hides them all
  world.add(landscape)
  const placed = new Map<string, Placed>()
  const entries = entryIds(map.files)
  const fileById = new Map(map.files.map((f) => [f.id, f]))
  const islands = layout(map.files)
  const lod: { decor: THREE.Object3D; label: THREE.Sprite; size: THREE.Vector3 }[] = []
  const islandAt = new Map(islands.map((i) => [i.path, i]))
  const lands = new Map<string, ReturnType<typeof buildIsland>>()
  for (const isl of islands) {
    const land = buildIsland(isl.r, seedOf(isl.path))
    land.group.userData.island = isl.path
    land.group.position.set(isl.x, 0, isl.z)
    world.add(land.group)
    lands.set(isl.path, land)
    let top = 0
    const square = squareKeeps([...isl.files, ...isl.districts.flatMap((d) => d.files)].map((f) => f.path))
    const put = (spot: Spot, x: number, z: number) => {
      const file = fileById.get(spot.id)!
      const kind = buildingOf(file.path)
      const floors = Math.min(MAX_FLOORS, Math.max(1, file.sections.length))
      const entry = spot.id === isl.frontDoor || entries.has(file.id)
      const keep = kind === 'keep' ? buildKeep({ floors, entry, square })
        : kind === 'library' || kind === 'skill' ? buildLibrary({ floors, banner: kind === 'skill' ? C.lime : null })
        : { workshop: buildWorkshop, house: buildHouse, crate: buildCrate, dock: buildDock }[kind]()
      if (entry && kind !== 'keep') buildSpire(keep.group, keep.height)
      keep.group.userData.kind = kind
      keep.group.position.set(x, 0, z)
      keep.group.userData.fileId = file.id
      land.decor.add(keep.group)
      placed.set(file.id, { file, keep, kind, x: isl.x + x, z: isl.z + z, island: isl.path })
      top = Math.max(top, keep.height)
    }
    for (const s of isl.files) put(s, s.x, s.z)
    // A skill's island is a walled compound.
    if (isl.files.some((f) => buildingOf(f.path) === 'skill')) land.decor.add(walls(isl.r - 0.8))
    for (const d of isl.districts) {
      const w = walls(d.r)
      w.position.set(d.x, 0, d.z)
      land.decor.add(w)
      for (const s of d.files) put(s, d.x + s.x, d.z + s.z)
      const sign = plaque(`${d.name} (district)`, { size: 24, unit: 44 })
      sign.position.set(d.x, 2.6, d.z)
      land.decor.add(sign)
    }
    const label = plaque(isl.name, { size: 28, unit: 40 })
    label.position.set(0, top + 1.6, 0)
    land.group.add(label)
    lod.push({ decor: land.decor, label, size: label.scale.clone() })
  }

  // ---- Imports: roads on the plaza within an island, one bridge per pair of islands ------------------
  const [doorX, doorZ] = around(1.5, FRONT)
  const door = (p: Placed, y = 0.03) => new THREE.Vector3(p.x + doorX, y, p.z + doorZ)
  const { roads: roadEdges, bridges: bridgeEdges } = connections(islands, map.imports)
  const roads = new Map<string, { a: string; b: string; mat: THREE.MeshLambertMaterial }>()
  for (const e of roadEdges) {
    const key = [e.source_id, e.target_id].sort().join('\n')
    if (roads.has(key)) continue
    const pa = placed.get(e.source_id)!, pb = placed.get(e.target_id)!, isl = islandAt.get(pa.island)!
    const from = door(pa), to = door(pb), len = from.distanceTo(to)
    if (len < 0.01) continue
    const roadMat = own(C.light)  // pale stone: sand would read as thread orange at golden hour
    const strip = box(0.4, 0.04, len, roadMat, (from.x + to.x) / 2 - isl.x, 0.02, (from.z + to.z) / 2 - isl.z)
    strip.rotation.y = Math.atan2(to.x - from.x, to.z - from.z)
    lands.get(pa.island)!.decor.add(strip)
    roads.set(key, { a: e.source_id, b: e.target_id, mat: roadMat })
  }
  // shortcut: a bridge runs straight between its islands, even over a third one; route around them if it gets busy.
  const bridges = bridgeEdges.map((e) => {
    const A = islandAt.get(e.a)!, B = islandAt.get(e.b)!
    const dir = new THREE.Vector2(B.x - A.x, B.z - A.z).normalize()
    const ends: [[number, number], [number, number]] = [[A.x + dir.x * (A.r - 0.4), A.z + dir.y * (A.r - 0.4)], [B.x - dir.x * (B.r - 0.4), B.z - dir.y * (B.r - 0.4)]]
    const built = buildBridge(ends[0], ends[1], e.kind)
    world.add(built.group)
    return { ...e, ends, group: built.group, deck: built.deck, plain: built.deck.color.clone() }
  })
  // Signposts at an island's bridges, naming where each leads; they stand only while you're over that island.
  const signs = new Map(islands.map((i) => [i.path, new THREE.Group()]))
  for (const br of bridges) for (const [from, to, end] of [[br.a, br.b, br.ends[0]], [br.b, br.a, br.ends[1]]] as const) {
    const s = plaque(`→ ${islandAt.get(to)!.name}`, { size: 24, unit: 60, bg: C.sand, fg: C.bg })
    s.position.set(end[0], 1.5, end[1])
    signs.get(from)!.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), mat(C.brown), end[0], 0.6, end[1]), s)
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
      const road = box(0.45, 0.04, len, mat(C.sand), (x + to.x) / 2, 0.025, (z + to.z) / 2)
      road.rotation.y = Math.atan2(to.x - x, to.z - z)
      const [ox, oz] = around(rim + 5, angles[i])
      const m = mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(C.cream, C.impact))
      m.visible = false
      requests.push({ m, from: new THREE.Vector3(ox, 2.5, oz), gate: new THREE.Vector3(x, 0.6, z), to: to.setY(0.3), phase: i * 1.7 })
      decor.add(g, road, m)
      const label = plaque(r.name, { size: 24, unit: 40, bg: methodColor(r.name) })
      const [lx, lz] = around(rim, angles[i])
      label.position.set(isl.x + lx, 3.6 * size, isl.z + lz)
      signs.get(path)!.add(label)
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
  // The way from one keep's door to another's: straight across a plaza, or over the bridges between their islands
  // (through the air only where no chain of bridges joins them).
  const floorPath = (a: Placed, b: Placed, y: number) => {
    const from = door(a, y), to = door(b, y)
    const legs = route(a.island, b.island, bridges)
    if (!legs.length) return [from, from.clone().lerp(to, 0.5), to]
    const deck = legs.flatMap(({ bridge: br, from: start }) => {
      const ahead = br.a === start, [e0, e1] = ahead ? br.ends : [br.ends[1], br.ends[0]]
      return Array.from({ length: 9 }, (_, i) => {
        const t = i / 8
        return new THREE.Vector3(e0[0] + (e1[0] - e0[0]) * t, y + sagAt(br.kind, ahead ? t : 1 - t), e0[1] + (e1[1] - e0[1]) * t)
      })
    })
    return [from, ...deck, to]
  }

  const onBridge = (br: Built, p: THREE.Vector3) => {
    const [[ax, az], [bx, bz]] = br.ends, dx = bx - ax, dz = bz - az
    const t = ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz)
    return t > 0 && t < 1 && Math.hypot(p.x - ax - t * dx, p.z - az - t * dz) < 0.3
  }

  const guide = buildAriadne({ ballR: 0.13 })
  guide.group.scale.setScalar(0.7)
  world.add(guide.group)
  const start = placed.get(islands[0]?.frontDoor ?? '') ?? placed.values().next().value  // by the first island's front door
  if (start) guide.group.position.set(start.x + doorX, 0, start.z + doorZ)

  // The Minotaur waits out of sight until there is a blast; he stands left of the origin's door, Ariadne keeps away.
  const bull = minotaur()
  bull.group.scale.setScalar(0.8)
  bull.group.visible = false

  const bounds = new THREE.Box3().setFromObject(world)
  world.position.sub(bounds.getCenter(new THREE.Vector3()).setY(0))
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z)
  const home = new THREE.Vector3(0, 1.8, 0)
  const MAP_VIEW = new THREE.Vector3(30, 24.2, 30).multiplyScalar(Math.max(1, span / 40))  // camera offset from its target: outside even a big archipelago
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
  const reach = Math.max(14, span * 0.75)
  sun.position.set(-8, 14, 22).multiplyScalar(reach / 14)
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 5 })
  sun.shadow.camera.updateProjectionMatrix()

  // ---- Size: draw small, scale up crisp -----------------------------------------------------------
  let pixel = opts.pixel
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    px.setPixel(pixel, w, h)
    const view = Math.max(8, span * 0.45), aspect = w / h
    controls.maxZoom = Math.max(5, view / 3)  // close enough to fill the view with one room, however big the repo
    Object.assign(camera, { left: -view * aspect, right: view * aspect, top: view, bottom: -view, near: 0.1, far: Math.max(400, span * 8) })
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // ---- Picking ------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  const landGroups = [...lands.values()].map((l) => l.group)
  function hit(e: PointerEvent, targets: THREE.Object3D[]) {
    const r = el.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray.intersectObjects(targets, true)[0]?.object ?? null
  }
  const fnNames = new Map(map.files.flatMap((f) => f.sections.flatMap((s) => s.functions.map((fn) => [fn.id, fn.name]))))
  const handlerOf = (r: Route) => `${r.handler && fnNames.has(r.handler) ? `${fnNames.get(r.handler)}() in ` : ''}${basename(r.path)}`
  // Signposts and gate labels keep a readable size; ones that would cover another hide until you zoom in or hover.
  const spot = new THREE.Vector3()
  function settleSigns(seen: number) {
    const kept: [number, number, number, number][] = []
    for (const s of signs.get(here.island ?? '\n')?.children ?? []) {
      if (!(s instanceof THREE.Sprite)) continue
      const size = (s.userData.size ??= s.scale.clone()) as THREE.Vector3
      s.scale.copy(size).multiplyScalar(Math.max(0.6, seen / LABEL_SEEN))
      s.getWorldPosition(spot).project(camera)
      const w = (s.scale.x / seen) * (container.clientHeight / container.clientWidth || 1), h = s.scale.y / seen  // half sizes, on a screen from -1 to 1
      s.visible = !kept.some(([x, y, kw, kh]) => Math.abs(x - spot.x) < w + kw && Math.abs(y - spot.y) < h + kh)
      if (s.visible) kept.push([spot.x, spot.y, w, h])
    }
  }
  // The building or gate under the pointer, or else its island. Zoomed far out the buildings are hidden: islands only.
  function pickAt(e: PointerEvent): { keep?: Placed; gate?: Route; island?: string } {
    for (let o = inside ? null : hit(e, landGroups); o; o = o.parent) {
      if (!far && o.userData.fileId) return { keep: placed.get(o.userData.fileId as string) }
      if (!far && o.userData.route) return { gate: o.userData.route as Route }
      if (o.userData.island !== undefined) return { island: o.userData.island as string }
    }
    return {}
  }
  const deskAt = (e: PointerEvent) => (inside ? hit(e, inside.desks) : null)
  const onMove = (e: PointerEvent) => {
    const desk = deskAt(e)
    if (desk) return opts.onHover(desk.userData.label as string, e.clientX, e.clientY)
    const { keep: p, gate, island } = pickAt(e)
    if (gate) return opts.onHover(`${gate.name} · goes to ${handlerOf(gate)}`, e.clientX, e.clientY)
    const land = island !== undefined && island !== here.island ? `Fly to ${islandAt.get(island)!.name}` : null
    opts.onHover(p ? `${p.file.path} · ${p.file.sections.length} floor(s)` : land, e.clientX, e.clientY)
  }
  let down: [number, number] | null = null
  const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY] }
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return  // a drag, not a click
    const desk = deskAt(e)
    if (desk) return opts.onPick(desk.userData.id as string)
    const { keep: p, gate, island } = pickAt(e)
    if (gate) opts.onPick(gate.id)
    else if (p) opts.onPick(p.file.id)
    else if (island !== undefined && island !== here.island) flyTo(island)
  }
  const onLeave = () => opts.onHover(null, 0, 0)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  // ---- Levels: the archipelago, one island, inside one building ------------------------------------
  let here: Place = { island: null, file: null }
  function move(place: Place) {
    here = place
    for (const [path, s] of signs) s.visible = path === place.island
    opts.onPlace?.(place)
  }
  let inside: (Interior & { id: string }) | null = null
  let opened = -9  // when its front walls started to open
  let visited: string | null = null  // the function or section the thread is at
  const goal = { target: home.clone(), offset: MAP_VIEW.clone(), zoom: 1, moving: false }
  function aim(target: THREE.Vector3, zoom: number, offset: THREE.Vector3) {
    goal.target.copy(target)
    goal.offset.copy(offset)
    goal.zoom = zoom
    goal.moving = true
    controls.autoRotate = false
  }
  // Everything but the opened keep hides while you're inside it.
  function others(visible: boolean) {
    for (const o of world.children) if (o !== inside?.group) o.visible = visible
  }
  function leaveRoom() {
    if (!inside) return
    world.remove(inside.group)
    inside.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose()
      if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose() }
    })
    others(true)
    inside = null
  }
  // Glide to an island's plaza, or (null) out to the whole archipelago.
  function flyTo(path: string | null) {
    leaveRoom()
    const isl = path === null ? null : islandAt.get(path)
    if (isl) aim(new THREE.Vector3(isl.x, 1.5, isl.z).add(world.position), Math.max(8, span * 0.45) / Math.max(5.5, isl.r * 1.15), MAP_VIEW)
    else aim(home, 1, MAP_VIEW)
    move({ island: isl ? path : null, file: null })
  }
  const back = () => flyTo(here.file ? here.island : null)
  function enter(id: string) {
    const p = placed.get(id)
    if (!p || inside?.id === id || !HAS_FLOORS.has(p.kind)) return  // workshops, houses, crates and docks stay shut
    leaveRoom()
    const docs = p.kind !== 'keep'
    const room = (docs ? libraryInterior : keepInterior)(p.file.sections, roomOf(p.file, map, docs))
    room.visit(visited)
    paint(room)
    room.group.position.set(p.x, 0.3, p.z)
    world.add(room.group)
    inside = { id, ...room }
    others(false)
    const center = new THREE.Vector3(p.x, 0.3 + room.height / 2, p.z).add(world.position)
    const view = Math.max(8, span * 0.45)
    aim(center, view / Math.max(room.radius * 1.6, room.height * 0.75), ROOM_VIEW)
    opened = opts.reduced ? -9 : clock.getElapsedTime()
    room.open(opts.reduced ? 1 : 0)
    move({ island: p.island, file: id })
  }

  // ---- The thread: yarn between steps, and Ariadne walking to the newest one -----------------------
  const yarn = new THREE.Group()
  world.add(yarn)
  const yarnMat = new THREE.MeshLambertMaterial({ color: C.thread, emissive: C.wine })
  const toward = flows(map)
  const beadMat = mat(C.cream, C.impact), BEADS = 3
  let beads: { m: THREE.Mesh; curve: THREE.Curve<THREE.Vector3>; at: number; speed: number }[] = []
  const moveBeads = (t: number) => { for (const b of beads) b.m.position.copy(b.curve.getPointAt((((b.at + t * b.speed) % 1) + 1) % 1)) }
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
    for (const o of yarn.children) (o as THREE.Mesh).geometry.dispose()
    yarn.clear()
    beads = []
    for (const br of bridges) br.deck.emissive.set('#000000')  // a walk cut short may have left one glowing
    for (let i = 1; i < steps.length; i++) {
      const pts = floorPath(placed.get(steps[i - 1])!, placed.get(steps[i])!, 0.1)
      if (pts[0].distanceTo(pts[2]) <= 0.01) continue
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1)
      yarn.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 12, 0.09, 6), yarnMat))
      const a = steps[i - 1], b = steps[i], back = toward.has(`${b}\n${a}`) && !toward.has(`${a}\n${b}`)
      for (let k = 0; k < BEADS; k++) {
        const m = mesh(new THREE.SphereGeometry(0.15, 8, 6), beadMat)
        yarn.add(m)
        beads.push({ m, curve, at: (k + 0.5) / BEADS, speed: ((back ? -1 : 1) * 1.6) / curve.getLength() })
      }
    }
    moveBeads(0)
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
      guide.group.position.set(last.x + doorX, 0, last.z + doorZ)
    }
    shown = steps
  }

  let mood: Mood = 'golden'
  const paint = (room: Interior) => {
    const [glass, glow] = PANE[mood]
    room.glass.color.set(glass)
    room.glass.emissive.set(glow)
  }
  function setMood(m: Mood) {
    mood = m
    const l = LIGHTS[m]
    ;(scene.background as THREE.Texture | null)?.dispose()
    scene.background = sky(m)
    fill.color.set(l.sky)
    fill.intensity = l.fill
    sun.color.set(l.sun)
    sun.intensity = l.sunPower
    rim.intensity = l.rim
    flock.visible = m === 'golden'
    swarm.visible = m === 'night'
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
      bull.group.position.set(o.x + Math.sin(FRONT - 0.9) * 2, 0, o.z + Math.cos(FRONT - 0.9) * 2)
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
      const ring = mesh(new THREE.TorusGeometry(1.7, 0.1, 6, 40), mat(color, color), p.x, 0.1, p.z)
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

  let pulsing: THREE.Group | null = null
  function pulse(id: string | null) {
    pulsing?.scale.set(1, 1, 1)
    pulsing = id ? placed.get(id)?.keep.group ?? null : null
  }

  // ---- Loop ---------------------------------------------------------------------------------------
  let far = false
  let clouds = 0  // when they last moved
  const clock = new THREE.Clock()
  px.renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    if (!opts.reduced) {
      moveCritters(t)
      moveBeads(t)
      moveBlast(t)
      moveRequests(t)
      for (const land of lands.values()) if (land.decor.visible) land.move(t)
      for (const br of bridges) if (br.kind === 'rope') br.group.position.set(Math.sin(t * 1.3 + br.ends[0][0]) * 0.06, 0, Math.cos(t * 1.1 + br.ends[0][1]) * 0.06)
      for (const w of hot) w.emissiveIntensity = 0.75 + 0.25 * Math.sin(t * 2)
      world.position.y = Math.sin(t * 0.4) * 0.12  // the archipelago drifts
      if (t - clouds > 0.5) {
        clouds = t
        driftSky(scene.background as THREE.CanvasTexture<HTMLCanvasElement>, mood, t * 2)
      }
      for (const p of placed.values()) if (p.kind === 'keep' && p.keep.flag) p.keep.flag.rotation.y = Math.sin(t * 3 + p.x) * 0.35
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
    if (inside && !opts.reduced) inside.open(Math.min(1, Math.max(0, (t - opened - 0.5) / 0.9)))
    if (pulsing && !opts.reduced) {
      const k = 1 + 0.08 * Math.abs(Math.sin(t * 4))
      pulsing.scale.set(k, 1, k)
    }
    if (goal.moving) {  // glide the target, camera angle and zoom toward the goal
      const k = opts.reduced ? 1 : 0.1
      controls.target.lerp(goal.target, k)
      camera.position.lerp(goal.target.clone().add(goal.offset), k)
      camera.zoom += (goal.zoom - camera.zoom) * k
      camera.updateProjectionMatrix()
      if (controls.target.distanceTo(goal.target) < 1e-3 && Math.abs(goal.zoom - camera.zoom) < 1e-3) goal.moving = false
    }
    controls.update()
    // Zoomed far out, islands become labelled shapes: buildings and decoration hide, labels keep their size on screen.
    const seen = (camera.top - camera.bottom) / camera.zoom
    far = seen > LOD_SEEN
    for (const l of lod) {
      l.decor.visible = !far
      l.label.scale.copy(l.size).multiplyScalar(Math.max(1, seen / LABEL_SEEN))
    }
    if (here.island !== null && !inside) settleSigns(seen)
    px.render(scene, camera)
  })

  return {
    enter,
    flyTo,
    back,
    setThread,
    setMood,
    show,
    pulse,
    setPixel(p: number) {
      pixel = p
      resize()
    },
    dispose() {
      px.renderer.setAnimationLoop(null)
      observer.disconnect()
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointerleave', onLeave)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Sprite) {
          o.geometry?.dispose()
          for (const m of [o.material].flat()) { (m as THREE.SpriteMaterial).map?.dispose(); m.dispose() }
        }
      })
      ;(scene.background as THREE.Texture | null)?.dispose()
      px.dispose()
    },
  }
}

export type City = ReturnType<typeof createCity>
