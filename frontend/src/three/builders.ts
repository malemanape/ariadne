// Smooth building blocks for the pixel 3D view, ported from docs/design/pixel-smooth-scenes.html: round shapes
// (cylinders, cones, spheres, lathe curves) under Lambert light, which the pixel pass bands into dithered steps.
// Pure three.js, no React.
import * as THREE from 'three'
import { C } from './palette'

const mats = new Map<string, THREE.MeshLambertMaterial>()
// Shared Lambert materials. Anything recoloured later (walls, windows, desks) gets its own with `own`.
export function mat(color: string, emissive?: string) {
  const key = color + (emissive ?? '')
  if (!mats.has(key)) mats.set(key, own(color, emissive))
  return mats.get(key)!
}
export const own = (color: string, emissive?: string) => new THREE.MeshLambertMaterial({ color, emissive: emissive ?? '#000000' })

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  return m
}
export const box = (w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) =>
  mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z)
export const around = (r: number, a: number): [number, number] => [Math.sin(a) * r, Math.cos(a) * r]  // angle 0 faces +z
export const FRONT = Math.PI / 4  // faces the default camera

// An arched window or door: a slab with a round top. Both parts share `material`, so one colour change lights it.
export function arch(w: number, h: number, material: THREE.Material) {
  const g = new THREE.Group()
  g.add(box(w, h, 0.25, material, 0, h / 2, 0))
  const top = mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.25, 12), material, 0, h, 0)
  top.rotation.x = Math.PI / 2
  g.add(top)
  return g
}

// Any building on an island. Windows: one material per floor (keeps) or one for the whole building.
export const KEEP_R = 1.3, KEEP_FLOOR = 0.8, BASE = 0.4  // a keep's usual radius, floor height and plinth; its interior fits them
export type Keep = {
  group: THREE.Group
  windows: THREE.MeshLambertMaterial[]  // one per floor, lit when the thread reaches that floor or the file is hot
  flag?: THREE.Mesh
  height: number
  spin?: THREE.Object3D  // a part that turns (a windmill's sails)
}

// A code file as a keep: a round tower, one floor per class (a band marks each), arched windows, a door,
// battlements and a cone roof; an entry point gets a spire instead. Square on Java-style islands.
// shortcut: ~40 meshes per keep, unmerged; fine for the ~300-file cap, merge geometries if big repos stutter.
export function keep({ floors, r = KEEP_R, floorH = KEEP_FLOOR, wall = C.mid, entry = false, square = false }: {
  floors: number; r?: number; floorH?: number; wall?: string; entry?: boolean; square?: boolean
}): Keep {
  const g = new THREE.Group()
  const segs = square ? 4 : 24  // a 4-sided cylinder is a square tower
  const turn = (m: THREE.Mesh) => { if (square) m.rotation.y = Math.PI / 4; return m }
  const wide = square ? r * 1.35 : r  // a square tower holds the same round room
  const walls = mat(wall)
  const windows: THREE.MeshLambertMaterial[] = []
  g.add(mesh(new THREE.CylinderGeometry(wide + 0.3, wide + 0.45, BASE, 24), mat(C.slate), 0, 0.2, 0))  // plinth
  let y = BASE
  for (let f = 0; f < floors; f++) {
    g.add(turn(mesh(new THREE.CylinderGeometry(wide, wide, floorH, segs), walls, 0, y + floorH / 2, 0)))
    g.add(turn(mesh(new THREE.CylinderGeometry(wide + 0.1, wide + 0.1, 0.12, segs), mat(C.light), 0, y + floorH, 0)))
    const glass = own(C.bg)
    windows.push(glass)
    const n = f === 0 ? 2 : 3
    for (let k = 0; k < n; k++) {
      const a = FRONT + Math.PI / 3 + (k * Math.PI * 2) / n
      const w = arch(0.32, 0.3, glass)
      const [x, z] = around(r - 0.06, a)
      w.position.set(x, y + 0.18, z)
      w.rotation.y = a
      g.add(w)
    }
    y += floorH
  }
  const door = arch(0.5, 0.4, mat(C.brown))
  const [dx, dz] = around(r - 0.04, FRONT)
  door.position.set(dx, 0.4, dz)
  door.rotation.y = FRONT
  g.add(door)
  g.add(turn(mesh(new THREE.CylinderGeometry(wide + 0.22, wide + 0.1, 0.32, segs), mat(C.light), 0, y + 0.16, 0)))  // parapet
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI * 2) / 8
    const [x, z] = around(r + 0.12, a)
    const m = box(0.3, 0.3, 0.22, mat(C.light), x, y + 0.45, z)
    m.rotation.y = a
    g.add(m)
  }
  let tip: number
  if (entry) {  // the repo's front door: a tall gold spire
    g.add(mesh(new THREE.ConeGeometry(r * 0.45, 2.2, 10), mat(C.impact), 0, y + 0.3 + 1.1, 0))
    tip = y + 2.5
    g.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), mat(C.cream, C.impact), 0, tip, 0))
  } else {
    const roofH = 0.9 + r * 0.8
    g.add(turn(mesh(new THREE.ConeGeometry(wide + 0.05, roofH, segs), mat(C.wine), 0, y + 0.32 + roofH / 2, 0)))
    tip = y + 0.32 + roofH
    g.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), mat(C.impact), 0, tip, 0))
  }
  g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 6), mat(C.brown), 0, tip + 0.5, 0))
  const flag = mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshLambertMaterial({ color: C.wine, side: THREE.DoubleSide }), 0.42, tip + 0.75, 0)
  g.add(flag)
  return { group: g, windows, flag, height: tip }
}

export function tree(x: number, z: number, s = 1) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.15 * s, 0.22 * s, 1.2 * s, 8), mat(C.brown), 0, 0.6 * s, 0))
  g.add(mesh(new THREE.IcosahedronGeometry(0.9 * s, 1), mat(C.green), 0, 1.7 * s, 0))
  g.add(mesh(new THREE.IcosahedronGeometry(0.55 * s, 1), mat(C.lime), 0.25 * s, 2.25 * s, 0.2 * s))
  g.position.set(x, 0, z)
  return g
}

export type Section = { class: { id: string; name: string } | null; functions: { id: string; name: string }[] }

// A seeded random source (mulberry32): the same seed always gives the same island.
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// An island: the tiled plaza on top, a grassy rim, an uneven rock underneath, and its own mix of vines, waterfalls,
// bushes, trees, boulders and flowers from `seed`. Decoration only: none of it carries meaning.
// Returns the rock (always shown), what stands on it (`decor`, hidden when zoomed far out: the scene adds the buildings
// there, next to the greenery in `props`, which "Less scenery" hides) and `move`, which sways the vines and runs the
// water at time t. `grass` lights up with the island (hotspots, blast radius).
// fallTo: how far down the waterfalls go, into the cloud sea.
export function island(r: number, seed: number, fallTo = 24) {
  const R = rng(seed)
  const g = new THREE.Group(), decor = new THREE.Group(), props = new THREE.Group()
  decor.add(props)
  const tile = r > 6 ? 1.6 : 1.0, n = Math.ceil(r / tile)
  const spots: [number, number, boolean][] = []
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const cx = (i + 0.5) * tile, cz = (j + 0.5) * tile
    if (Math.hypot(cx, cz) <= r - 0.55) spots.push([cx, cz, (i + j) % 2 !== 0])
  }
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(tile * 0.95, 0.3, tile * 0.95), own('#ffffff'), spots.length)
  const m4 = new THREE.Matrix4(), dark = new THREE.Color(C.stone), lightTile = new THREE.Color(C.mid)
  spots.forEach(([x, z, odd], k) => {
    tiles.setMatrixAt(k, m4.makeTranslation(x, -0.15, z))
    tiles.setColorAt(k, odd ? dark : lightTile)
  })
  tiles.receiveShadow = true
  g.add(tiles)
  const grass = own(C.green)
  g.add(mesh(new THREE.CylinderGeometry(r, r + 0.1, 0.4, 40), grass, 0, -0.22, 0))
  g.add(mesh(new THREE.CylinderGeometry(r + 0.1, r * 0.9, 1.2, 14), mat(C.stone), 0, -1.0, 0))
  const underH = r * (0.8 + R() * 0.6)  // its base stays under the plaza
  const under = mesh(new THREE.ConeGeometry(r * 0.9, underH, 9), mat(C.slate), 0, -1.5 - underH / 2, 0)
  under.rotation.set(Math.PI, R() * 3, 0)
  g.add(under)
  for (let k = 0; k < 4; k++) {  // lumps of rock, so the underside isn't a perfect cone
    const a = R() * Math.PI * 2, d = r * (0.3 + R() * 0.45), size = r * (0.22 + R() * 0.18)
    g.add(mesh(new THREE.DodecahedronGeometry(size), mat(R() > 0.5 ? C.stone : C.slate), Math.sin(a) * d, -1.5 - size - R() * r * 0.3, Math.cos(a) * d))
  }
  const rim = (a: number, inset = 0.25): [number, number] => [Math.sin(a) * (r - inset), Math.cos(a) * (r - inset)]
  const vines = Math.floor(2 + R() * (r + 2)), falls = R() > 0.45 ? 1 + Math.floor(R() * 1.6) : 0, trees = Math.floor(R() * 3)
  const fallsAt: [number, number][] = []
  const vineAt: THREE.Group[] = [], streaks: { m: THREE.Mesh; len: number; at: number }[] = []
  for (let k = 0; k < vines; k++) {  // vines hanging over the edge, with leaves
    const a = R() * Math.PI * 2, len = 0.8 + R() * 1.8, [vx, vz] = rim(a, -0.05)
    const vine = new THREE.Group()  // hung from its top, so it swings there
    vine.position.set(vx, -0.4, vz)
    vine.add(box(0.09, len, 0.09, mat(R() > 0.4 ? C.green : C.teal), 0, -len / 2, 0))
    for (let l = 0; l < 3; l++) vine.add(mesh(new THREE.SphereGeometry(0.11, 6, 4), mat(C.lime), 0.06, -0.1 - R() * len, 0))
    vineAt.push(vine)
    props.add(vine)
  }
  for (let k = 0; k < falls; k++) {  // a waterfall: a lip across the rim, spray there, and a fall all the way into the clouds
    const a = Math.PI * (0.15 + R() * 0.7) + k * Math.PI, [fx, fz] = rim(a, -0.12), len = fallTo, n = Math.ceil(len / 5)
    const fall = box(0.95, len, 0.16, mat(C.sky, C.blue), fx, -0.25 - len / 2, fz)
    fall.rotation.y = a
    fallsAt.push([fx, fz])
    props.add(fall)
    for (let s = 0; s < n; s++) {  // foam sliding down the fall
      const m = box(0.16, 0.7, 0.18, mat(C.glow, C.sky), ((s * 37) % 70) / 100 - 0.35, 0, 0.02)
      fall.add(m)
      streaks.push({ m, len, at: s / n })
    }
    const [lx, lz] = rim(a, 0.3)
    const lip = box(1.0, 0.12, 0.9, mat(C.glow, C.sky), lx, -0.02, lz)
    lip.rotation.y = a
    props.add(lip)
    for (let m = 0; m < 5; m++) props.add(mesh(new THREE.SphereGeometry(0.22 + R() * 0.25, 8, 6), mat(C.cream, C.light), fx + (R() - 0.5) * 0.9, -0.35 - R() * 0.6, fz + (R() - 0.5) * 0.9))
  }
  for (let k = 0; k < 5 + Math.floor(R() * 5); k++) {  // bushes and flowers along the rim
    const [bx, bz] = rim(R() * Math.PI * 2, 0.35)
    props.add(mesh(new THREE.IcosahedronGeometry(0.28 + R() * 0.25, 0), mat(R() > 0.5 ? C.green : C.lime), bx, 0.15, bz))
    if (R() > 0.5) props.add(mesh(new THREE.SphereGeometry(0.08, 6, 4), mat(R() > 0.5 ? C.wine : C.impact), bx + 0.25, 0.1, bz))
  }
  for (let k = 0; k < trees; k++) {
    const [tx, tz] = rim(R() * Math.PI * 2, 0.6)
    props.add(tree(tx, tz, 0.55 + R() * 0.4))
  }
  if (R() > 0.4) {
    const [rx, rz] = rim(R() * Math.PI * 2, 0.5)
    props.add(mesh(new THREE.DodecahedronGeometry(0.35), mat(C.light), rx, 0.2, rz))
  }
  g.add(decor)
  const move = (t: number) => {
    vineAt.forEach((v, i) => { v.rotation.x = v.rotation.z = Math.sin(t * 1.1 + i) * 0.09 })
    for (const s of streaks) s.m.position.y = s.len * (0.5 - ((s.at + (t * 2.4) / s.len) % 1)) * 0.9
  }
  move(0)
  return { group: g, decor, props, grass, fallsAt, move }
}

// A walled district: a ring of wall blocks with a gap for the gate, facing the camera.
export function walls(r: number) {
  const g = new THREE.Group()
  const n = Math.max(10, Math.round(r * 5))
  for (let i = 1; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + FRONT
    const b = box(((2 * Math.PI * r) / n) * 0.8, 0.55, 0.22, mat(C.light), Math.sin(a) * r, 0.27, Math.cos(a) * r)
    b.rotation.y = a + Math.PI / 2
    g.add(b)
  }
  return g
}

// A way through the air (world x, z), smoothed: it passes through every point, curving where `layout.wayBetween`
// turned it around an island. `at(t)` gives the point a share t (0..1) along it, and the heading there.
function way(points: [number, number][]) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
  const at = (t: number) => {
    const p = curve.getPointAt(t), d = curve.getTangentAt(t)
    return { p, ang: Math.atan2(d.x, d.z) }
  }
  return { at, len: curve.getLength() }
}
// The way sampled for walking on, at height y(t): what Ariadne follows.
const walkPath = (at: (t: number) => { p: THREE.Vector3 }, y: (t: number) => number, n = 24) =>
  Array.from({ length: n + 1 }, (_, i) => at(i / n).p.setY(y(i / n)))

// A district on a big island: a low round terrace of its own ground colour, a pale curb, and a name plate at the front
// (its name is an HTML label over the plate). From `scene === 'districts'` in the prototype. No near-black grounds:
// those read as a pit in the plaza.
export const DISTRICT_GROUNDS = [C.terra, C.teal, C.dusk, C.blue, C.brown, C.green]
export const DISTRICT_H = 0.08  // how far the terrace rises above the plaza: its buildings stand on it
export function district(r: number, ground: string) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(r, r, DISTRICT_H, 36), mat(ground), 0, DISTRICT_H / 2, 0))
  const curb = mesh(new THREE.TorusGeometry(r + 0.05, 0.13, 6, 40), mat(C.light), 0, 0.08, 0)
  curb.rotation.x = Math.PI / 2
  const [px, pz] = around(r + 0.1, FRONT + 0.6)
  const plate = box(1.8, 0.5, 0.12, mat(C.navy), px, 0.55, pz)
  plate.rotation.y = FRONT
  g.add(curb, plate, mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 6), mat(C.brown), px, 0.15, pz))
  return { group: g, plate: new THREE.Vector3(px, 1.2, pz) }
}

// A street of sand on an island's plaza, from (x0, z0) to (x1, z1).
export function street(x0: number, z0: number, x1: number, z1: number) {
  const s = box(1.0, 0.05, Math.hypot(x1 - x0, z1 - z0), mat(C.sand), (x0 + x1) / 2, 0.025, (z0 + z1) / 2)
  s.rotation.y = Math.atan2(x1 - x0, z1 - z0)
  return s
}

// A bridge along island-edge points (world x, z): rope (sags, thin), wood (planks and rails), stone (arched, wide,
// on piers). Planks run from the first point to the last; returns the group, the deck material (lit when the thread
// crosses) and the deck's path.
export function bridge(points: [number, number][], kind: 'rope' | 'wood' | 'stone') {
  const g = new THREE.Group()
  const { at, len } = way(points), n = Math.max(6, Math.round(len * 2.5))
  const w = { rope: 0.5, wood: 0.9, stone: 1.5 }[kind]
  const deck = own(kind === 'stone' ? C.light : C.sand)
  const post = mat(kind === 'stone' ? C.light : C.brown)
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n
    const y = sagAt(kind, t)
    const { p, ang } = at(t)
    const plank = box(w, kind === 'stone' ? 0.45 : 0.1, (len / n) * (kind === 'rope' ? 0.7 : 1.0), deck, p.x, y - 0.05, p.z)
    plank.rotation.y = ang
    g.add(plank)
    if ((kind === 'stone' && i % 2) || (kind === 'rope' && i % 2)) continue
    for (const s of [-1, 1]) {
      const h = kind === 'stone' ? 0.35 : 0.5
      g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, h, 5), post, p.x + Math.cos(ang) * s * w / 2, y + h / 2, p.z - Math.sin(ang) * s * w / 2))
    }
  }
  if (kind === 'stone') for (const t of [0.33, 0.66]) {
    const { p } = at(t)
    g.add(mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.6, 8), mat(C.stone), p.x, -1.4, p.z))
  }
  return { group: g, deck, path: walkPath(at, (t) => sagAt(kind, t)) }
}

// Stepping stones: wide flat slabs at plaza height, close together like a footpath, from one island's rim to another's
// (an island with no import to its parent folder still has a way home). Returns the group and the path over their tops.
export const STONE_R = 0.6, STONE_STEP = 1.35
export function stones(points: [number, number][]) {
  const g = new THREE.Group()
  const { at, len } = way(points), n = Math.max(3, Math.round(len / STONE_STEP))
  for (let i = 0; i < n; i++) {
    const { p } = at((i + 0.5) / n)
    const st = mesh(new THREE.CylinderGeometry(STONE_R, STONE_R * 0.85, 0.24, 8), mat(i % 2 ? C.light : C.mid), p.x, -0.12, p.z)
    st.rotation.y = i
    g.add(st)
  }
  return { group: g, path: walkPath(at, () => 0) }
}

// The mist over a folder you haven't opened: puffs in three tones (lit top, warm middle, cool shadow), as the clouds.
// Each child is one puff around the middle (userData: its angle, distance and height), so they can push outwards.
export function mist(r: number, seed: number) {
  const R = rng(seed), group = new THREE.Group()
  const tone = (color: string, emissive: string, k: number) => new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: k, transparent: true })
  const top = tone(C.cream, C.sunset, 0.15), mid = tone(C.skin, C.dusk, 0.25), low = tone(C.dusk, C.plum, 0.3), n = 11
  for (let k = 0; k < n; k++) {
    const puff = new THREE.Group(), s = r * (0.26 + R() * 0.12) + 0.4
    for (const [m, size, y, flat] of [[low, 1, -0.2, 0.5], [mid, 0.96, 0.1, 0.7], [top, 0.72, 0.45, 0.8]] as const) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(s * size, 12, 8), m)
      ball.position.set(m === top ? -s * 0.12 : 0, y * s, m === top ? s * 0.12 : 0)
      ball.scale.y = flat
      puff.add(ball)
    }
    puff.userData = k ? { a: k * 2.399963 + R() * 0.5, d: r * (0.35 + 0.6 * Math.sqrt(k / n)), y: 0.5 + R() * 1.2 } : { a: 0, d: 0, y: 1.6 }
    group.add(puff)
  }
  return { group, mats: [top, mid, low] }
}

// The deck's height along a bridge (t from 0 to 1): rope sags, stone arches, wood runs flat.
export const sagAt = (kind: 'rope' | 'wood' | 'stone', t: number) =>
  kind === 'rope' ? -Math.sin(t * Math.PI) * 0.6 : kind === 'stone' ? Math.sin(t * Math.PI) * 0.35 : 0

// A docs file: a gabled hall with columns and a round window, taller with more top headings. A skill's library
// flies a banner.
export const LIBRARY = { w: 2.7, d: 1.8, floor: 0.84 }  // as its interior, scaled down
export function library({ floors = 1, banner = null as string | null } = {}): Keep {
  const g = new THREE.Group()
  const w = LIBRARY.w, d = LIBRARY.d, h = LIBRARY.floor * floors
  g.add(box(w + 0.3, 0.3, d + 0.3, mat(C.light), 0, 0.15, 0))
  g.add(box(w, h, d, mat(C.sand), 0, 0.3 + h / 2, 0))
  for (let i = 0; i < 4; i++) g.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, h, 8), mat(C.cream), -w / 2 + 0.25 + (i * (w - 0.5)) / 3, 0.3 + h / 2, d / 2 + 0.12))
  const tri = new THREE.Shape()
  tri.moveTo(-w / 2 - 0.2, 0)
  tri.lineTo(w / 2 + 0.2, 0)
  tri.lineTo(0, 0.8)
  tri.lineTo(-w / 2 - 0.2, 0)
  const roof = new THREE.ExtrudeGeometry(tri, { depth: d + 0.4, bevelEnabled: false })
  roof.translate(0, 0, -(d + 0.4) / 2)
  g.add(mesh(roof, mat(C.teal), 0, 0.3 + h, 0))
  const glass = own(C.bg)
  const win = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 16), glass, 0, 0.3 + h + 0.32, d / 2 + 0.22)
  win.rotation.x = Math.PI / 2
  g.add(win)
  g.add(box(0.5, 0.8, 0.1, mat(C.brown), 0, 0.7, d / 2 + 0.02))
  let flag: THREE.Mesh | undefined
  if (banner) {
    g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), mat(C.brown), w / 2 + 0.3, 1.4 + h - 1.2, d / 2))
    flag = box(0.06, 0.9, 0.55, mat(banner), w / 2 + 0.3, 2.05 + h - 1.2, d / 2 + 0.3)
    g.add(flag)
  }
  return { group: g, windows: [glass], flag, height: 0.3 + h + 0.8 }
}

// A config file: a low workshop with a slanted roof and a chimney.
export function workshop(): Keep {
  const g = new THREE.Group()
  g.add(box(1.5, 1.0, 1.2, mat(C.terra), 0, 0.5, 0))
  const roof = box(1.7, 0.12, 1.4, mat(C.brown), 0, 1.15, 0)
  roof.rotation.z = 0.25
  g.add(roof)
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.9, 8), mat(C.slate), 0.45, 1.45, -0.25))
  const glass = own(C.bg)
  g.add(box(0.4, 0.35, 0.05, glass, -0.3, 0.6, 0.61))
  g.add(box(0.4, 0.65, 0.05, mat(C.brown), 0.35, 0.33, 0.61))
  g.rotation.y = FRONT
  return { group: g, windows: [glass], height: 1.9 }
}

// Any other text file: a plain house.
export function house(): Keep {
  const g = new THREE.Group()
  g.add(box(1.0, 0.8, 1.0, mat(C.light), 0, 0.4, 0))
  const roof = mesh(new THREE.ConeGeometry(0.9, 0.7, 4), mat(C.plum), 0, 1.15, 0)
  roof.rotation.y = Math.PI / 4
  g.add(roof)
  const glass = own(C.bg)
  g.add(box(0.3, 0.3, 0.05, glass, -0.22, 0.45, 0.51))
  g.add(box(0.3, 0.5, 0.05, mat(C.brown), 0.22, 0.25, 0.51))
  g.rotation.y = FRONT
  return { group: g, windows: [glass], height: 1.5 }
}

// A binary file: a sealed crate. Nothing inside to read.
export function crate(): Keep {
  const g = new THREE.Group()
  g.add(box(0.8, 0.8, 0.8, mat(C.brown), 0, 0.4, 0))
  for (const y of [0.15, 0.65]) g.add(box(0.84, 0.08, 0.84, mat(C.sand), 0, y, 0))
  g.rotation.y = FRONT
  return { group: g, windows: [], height: 0.8 }
}

// A git submodule: a ferry dock with a boat. Not fetched: the code lives in another repo.
export function dock(): Keep {
  const g = new THREE.Group()
  g.add(box(2.2, 0.12, 0.8, mat(C.sand), 0, 0.05, 0))
  for (const x of [-0.8, 0.2, 1.0]) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 6), mat(C.brown), x, -0.1, 0.45))
  const boat = mesh(new THREE.CapsuleGeometry(0.3, 0.9, 4, 8), mat(C.wine), 0.6, 0.15, -0.8)
  boat.rotation.z = Math.PI / 2
  boat.scale.y = 0.5
  g.add(boat)
  g.rotation.y = FRONT
  return { group: g, windows: [], height: 0.6 }
}

// ---- Buildings by what a file does (design pass 3); a pennant in the language's colour says which language ----
// Ported from `guildhall`, `blueprintOffice`, `vault`, `windmill`, `theatre`, `dyeworks`, `trainingYard` and
// `pennant` in pixel-smooth-scenes.html. Each faces the camera, as the workshop does.

// A pole with a triangular flag. Unlit, so the language's colour reads exactly under any mood.
export function pennant(color: string, h = 1.3) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, h, 6), mat(C.brown), 0, h / 2, 0))
  const tri = new THREE.Shape()
  tri.moveTo(0, 0)
  tri.lineTo(0.85, -0.22)
  tri.lineTo(0, -0.44)
  tri.lineTo(0, 0)
  const flag = mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), 0.03, h - 0.02, 0)
  g.add(flag, mesh(new THREE.SphereGeometry(0.08, 8, 6), mat(C.impact), 0, h + 0.05, 0))
  return { group: g, flag }
}

// A pitched roof, its ridge along x.
function gable(w: number, d: number, h: number, color: string) {
  const tri = new THREE.Shape()
  tri.moveTo(-w / 2, 0)
  tri.lineTo(w / 2, 0)
  tri.lineTo(0, h)
  tri.lineTo(-w / 2, 0)
  const geo = new THREE.ExtrudeGeometry(tri, { depth: d, bevelEnabled: false })
  geo.translate(0, 0, -d / 2)
  return mesh(geo, mat(color))
}

const facing = (g: THREE.Group, windows: THREE.MeshLambertMaterial[], height: number, more: Partial<Keep> = {}): Keep => {
  g.rotation.y = FRONT
  return { group: g, windows, height, ...more }
}

// Functions only: a long, low guild hall with one market stall per function along its front (2 to 5).
export const hallWidth = (functions: number) => Math.min(5, Math.max(2, functions)) * 0.85
export function guildhall(functions: number): Keep {
  const g = new THREE.Group(), stalls = Math.min(5, Math.max(2, functions)), w = hallWidth(functions), d = 1.3, h = 1.0
  g.add(box(w + 0.3, 0.25, d + 0.9, mat(C.light), 0, 0.12, 0.3), box(w, h, d, mat(C.sand), 0, 0.25 + h / 2, 0))
  for (let i = 0; i < 5; i++) g.add(box(0.12, h, 0.12, mat(C.brown), -w / 2 + (i * w) / 4, 0.25 + h / 2, d / 2 + 0.02))  // timber frame
  g.add(box(w + 0.1, 0.1, 0.1, mat(C.brown), 0, 0.25 + h, d / 2 + 0.03))
  const roof = gable(w + 0.5, d + 0.4, 0.75, C.terra)
  roof.position.y = 0.25 + h
  g.add(roof)
  const glass = own(C.bg)
  g.add(box(0.5, 0.3, 0.05, glass, 0, 0.25 + h * 0.62, -d / 2 - 0.03))  // a back window, lit like a keep's
  const cols = [C.thread, C.cream, C.teal]
  const step = w / stalls
  for (let i = 0; i < stalls; i++) {  // a counter and a striped awning per stall
    const x = -w / 2 + step * (i + 0.5), slat = (step - 0.2) / 3
    g.add(box(step - 0.25, 0.45, 0.35, mat(C.brown), x, 0.47, d / 2 + 0.45))
    for (let k = 0; k < 3; k++) {
      const a = box(slat, 0.06, 0.6, mat(cols[(i + k) % 2 ? 1 : i % 2 ? 2 : 0]), x - slat + k * slat, 1.05, d / 2 + 0.4)
      a.rotation.x = 0.35
      g.add(a)
    }
    g.add(box(0.12, 0.12, 0.12, mat([C.impact, C.lime, C.sky, C.thread][i % 4]), x - 0.15, 0.76, d / 2 + 0.45))
  }
  return facing(g, [glass], 0.25 + h + 0.75)
}

// Types: a flat-roofed drawing office, blueprints on the walls, a skylight.
export function blueprintOffice(): Keep {
  const g = new THREE.Group(), w = 1.9, d = 1.7, h = 1.7
  g.add(box(w + 0.3, 0.25, d + 0.3, mat(C.light), 0, 0.12, 0), box(w, h, d, mat(C.light), 0, 0.25 + h / 2, 0))
  g.add(box(w + 0.15, 0.2, d + 0.15, mat(C.mid), 0, 0.25 + h + 0.1, 0))  // parapet
  g.add(box(0.8, 0.3, 0.7, mat(C.glow, C.sky), 0, 0.25 + h + 0.3, 0))  // skylight
  for (const x of [-0.48, 0.48]) {  // blueprints: blue sheets with cream lines
    const y = 1.25
    g.add(box(0.7, 0.8, 0.05, mat(C.blue), x, y, d / 2 + 0.03))
    for (let k = 0; k < 3; k++) g.add(box(0.5, 0.04, 0.06, mat(C.cream), x, y - 0.25 + k * 0.22, d / 2 + 0.05))
    g.add(box(0.04, 0.6, 0.06, mat(C.cream), x - 0.12, y, d / 2 + 0.05))
  }
  g.add(box(0.55, 0.75, 0.06, mat(C.brown), 0, 0.62, d / 2 + 0.03))
  const roll = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8), mat(C.cream), 0.6, 0.25 + h + 0.3, 0.4)
  roll.rotation.z = Math.PI / 2
  g.add(roll)
  return facing(g, [], 0.25 + h + 0.45)
}

// Data: a vault half sunk in the ground, a round iron door, steps down, crates of records.
export function vault(): Keep {
  const g = new THREE.Group()
  const dome = mesh(new THREE.SphereGeometry(1.35, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(C.stone))
  dome.scale.y = 0.75
  g.add(dome)
  for (let k = 0; k < 3; k++) {
    const band = mesh(new THREE.TorusGeometry(1.35 - k * 0.05, 0.05, 6, 32, Math.PI), mat(C.slate))
    band.rotation.y = (k - 1) * 0.6
    band.scale.y = 0.75
    g.add(band)
  }
  const frame = mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.3, 24), mat(C.slate), 0, 0.5, 1.05)
  const door = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.2, 24), mat(C.impact), 0, 0.5, 1.15)
  frame.rotation.x = door.rotation.x = Math.PI / 2
  g.add(frame, door, mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 16), mat(C.brown), 0, 0.5, 1.27))
  for (let k = 0; k < 3; k++) {
    const spoke = box(0.05, 0.5, 0.05, mat(C.brown), 0, 0.5, 1.27)
    spoke.rotation.z = (k * Math.PI) / 3
    g.add(spoke)
  }
  for (let k = 0; k < 3; k++) g.add(box(0.9 - k * 0.1, 0.12, 0.3, mat(C.light), 0, 0.06, 1.55 + k * 0.28))
  const c1 = crate().group, c2 = crate().group
  c1.position.set(-1.4, 0, 0.7)
  c2.position.set(-1.1, 0, 1.25)
  c2.scale.setScalar(0.7)
  g.add(c1, c2)
  return facing(g, [], 1.1)
}

// Scripts: a windmill. Its sails (`spin`) turn slowly, step after step.
export function windmill(): Keep {
  const g = new THREE.Group()
  g.add(box(1.6, 0.25, 1.6, mat(C.light), 0, 0.12, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.55, 0.85, 2.6, 8), mat(C.cream), 0, 0.25 + 1.3, 0))
  g.add(mesh(new THREE.ConeGeometry(0.75, 0.9, 8), mat(C.brown), 0, 0.25 + 2.6 + 0.45, 0))
  g.add(box(0.4, 0.65, 0.1, mat(C.brown), 0, 0.58, 0.8))
  const glass = own(C.bg)
  g.add(box(0.28, 0.32, 0.1, glass, 0, 1.9, 0.66))
  const hub = new THREE.Group()
  hub.position.set(0, 2.45, 0.78)
  hub.add(mesh(new THREE.SphereGeometry(0.14, 8, 6), mat(C.brown)))
  for (let k = 0; k < 4; k++) {
    const arm = new THREE.Group()
    arm.rotation.z = (k * Math.PI) / 2 + 0.35
    arm.add(box(0.07, 1.5, 0.05, mat(C.brown), 0, 0.8, 0), box(0.42, 1.15, 0.03, mat(k % 2 ? C.cream : C.sand), 0.24, 0.95, 0.02))
    hub.add(arm)
  }
  g.add(hub)
  return facing(g, [glass], 0.25 + 2.6 + 0.9, { spin: hub })
}

// Pages: a theatre. A columned front, red curtains in the arch, a pediment.
export function theatre(): Keep {
  const g = new THREE.Group(), w = 2.4, d = 1.8, h = 1.9
  g.add(box(w + 0.4, 0.3, d + 0.6, mat(C.light), 0, 0.15, 0.1), box(w, h, d, mat(C.dusk), 0, 0.3 + h / 2, 0))
  g.add(box(w + 0.1, 0.25, d + 0.1, mat(C.cream), 0, 0.3 + h, 0))
  const ped = gable(w + 0.3, 0.4, 0.7, C.cream)
  ped.position.set(0, 0.42 + h, d / 2 - 0.1)
  g.add(ped, mesh(new THREE.CircleGeometry(0.2, 12), mat(C.impact, C.sunset), 0, 0.42 + h + 0.25, d / 2 + 0.11))
  const glass = own(C.bg)
  const stage = arch(1.2, 1.0, glass)
  stage.position.set(0, 0.35, d / 2 + 0.01)
  g.add(stage)
  for (const s of [-1, 1]) {
    g.add(box(0.42, 1.25, 0.1, mat(C.wine), s * 0.38, 0.95, d / 2 + 0.12))
    for (const inset of [0.15, 0.55]) g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, h, 10), mat(C.cream), s * (w / 2 - inset), 0.3 + h / 2, d / 2 + 0.2))
    g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), mat(C.brown), s * (w / 2 + 0.25), 1.0, d / 2 + 0.3), box(0.05, 0.6, 0.35, mat(C.thread), s * (w / 2 + 0.25), 1.6, d / 2 + 0.48))
  }
  g.add(box(1.25, 0.12, 0.14, mat(C.wine), 0, 1.6, d / 2 + 0.14))
  return facing(g, [glass], 0.42 + h + 0.7)
}

// Styles: a dye works. Vats of colour under an open shed, cloth drying on a line.
export function dyeworks(): Keep {
  const g = new THREE.Group(), w = 2.4, d = 1.4
  g.add(box(w + 0.3, 0.2, d + 0.9, mat(C.light), 0, 0.1, 0.2))
  for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6), mat(C.brown), x, 0.95, z))
  const roof = box(w + 0.4, 0.12, d * 0.55, mat(C.teal), 0, 1.75, -d * 0.3)
  roof.rotation.x = -0.12
  g.add(roof)
  ;[C.thread, C.sky, C.lime].forEach((c, i) => {
    const x = -0.8 + i * 0.8
    g.add(mesh(new THREE.CylinderGeometry(0.33, 0.3, 0.55, 14), mat(C.brown), x, 0.47, 0.1), mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 14), mat(c, c), x, 0.74, 0.1))
  })
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 6), mat(C.brown), s * 1.2, 0.85, d / 2 + 0.55))
  g.add(box(2.4, 0.03, 0.03, mat(C.cream), 0, 1.4, d / 2 + 0.55))
  const cloth = new THREE.PlaneGeometry(0.42, 0.55)
  ;[C.wine, C.impact, C.blue, C.plum].forEach((c, i) => g.add(mesh(cloth, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }), -0.8 + i * 0.53, 1.1, d / 2 + 0.55)))
  return facing(g, [], 1.8)
}

// Tests: a training yard. A fence, practice dummies (one per test, up to 3), a target.
export function trainingYard(tests: number): Keep {
  const g = new THREE.Group(), w = 2.6, d = 1.8, dummies = Math.min(3, Math.max(1, tests))
  g.add(box(w, 0.08, d, mat(C.sand), 0, 0.04, 0))
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    for (const y of [0.45, 0.25]) {
      const r = box(Math.hypot(x1 - x0, z1 - z0), 0.07, 0.07, mat(C.brown), (x0 + x1) / 2, y, (z0 + z1) / 2)
      r.rotation.y = -Math.atan2(z1 - z0, x1 - x0)
      g.add(r)
    }
  }
  const cs = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
  for (const [x, z] of cs) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6), mat(C.brown), x, 0.3, z))
  rail(cs[0][0], cs[0][1], cs[1][0], cs[1][1])
  rail(cs[1][0], cs[1][1], cs[2][0], cs[2][1])
  rail(cs[3][0], cs[3][1], cs[0][0], cs[0][1])
  rail(cs[2][0], cs[2][1], 0.35, d / 2)
  rail(-0.35, d / 2, cs[3][0], cs[3][1])
  for (let i = 0; i < dummies; i++) {
    const x = -0.8 + i * 0.8, z = -0.15
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 6), mat(C.brown), x, 0.3, z))
    g.add(mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.55, 10), mat(i === 1 ? C.lime : C.sand), x, 0.8, z))
    g.add(box(0.7, 0.08, 0.08, mat(C.brown), x, 0.95, z), mesh(new THREE.SphereGeometry(0.15, 10, 8), mat(C.sand), x, 1.2, z))
  }
  const target = new THREE.Group()
  target.position.set(0.9, 0, 0.55)
  target.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), mat(C.brown), 0, 0.4, 0))
  ;([[0.32, C.cream], [0.22, C.wine], [0.11, C.cream]] as const).forEach(([r, c], k) => {
    const m = mesh(new THREE.CylinderGeometry(r, r, 0.05, 16), mat(c), 0, 0.85, 0.03 + k * 0.02)
    m.rotation.x = Math.PI / 2
    target.add(m)
  })
  g.add(target)
  return facing(g, [], 1.4)
}

// A front door that isn't a keep (a README library, say) still gets the gold spire.
export function spire(g: THREE.Group, y: number) {
  g.add(mesh(new THREE.ConeGeometry(0.35, 2.2, 8), mat(C.impact), 0, y + 1.1, 0))
  g.add(mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(C.cream, C.impact), 0, y + 2.3, 0))
}

// A web route's gate on an island's rim: two pillars, a lintel and a banner in its method's colour. It faces out.
export function gate(color: string) {
  const g = new THREE.Group()
  for (const s of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.4, 10), mat(C.light), s * 0.9, 1.2, 0))
  g.add(box(2.4, 0.35, 0.5, mat(C.light), 0, 2.5, 0), box(1.3, 0.9, 0.06, mat(color, color), 0, 1.85, 0.3), box(1.3, 0.1, 0.08, mat(C.impact), 0, 2.32, 0.31))
  return g
}
