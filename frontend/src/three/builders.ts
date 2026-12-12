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
export type Keep = {
  group: THREE.Group
  windows: THREE.MeshLambertMaterial[]  // one per floor, lit when the thread reaches that floor or the file is hot
  flag?: THREE.Mesh
  height: number
}

// A code file as a keep: a round tower, one floor per class (a band marks each), arched windows, a door,
// battlements and a cone roof; an entry point gets a spire instead. Square on Java-style islands.
// shortcut: ~40 meshes per keep, unmerged; fine for the ~300-file cap, merge geometries if big repos stutter.
export function keep({ floors, r = 1.0, floorH = 1.1, wall = C.mid, entry = false, square = false }: {
  floors: number; r?: number; floorH?: number; wall?: string; entry?: boolean; square?: boolean
}): Keep {
  const g = new THREE.Group()
  const segs = square ? 4 : 24  // a 4-sided cylinder is a square tower
  const turn = (m: THREE.Mesh) => { if (square) m.rotation.y = Math.PI / 4; return m }
  const walls = mat(wall)
  const windows: THREE.MeshLambertMaterial[] = []
  g.add(mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.45, 0.4, 24), mat(C.slate), 0, 0.2, 0))  // plinth
  let y = 0.4
  for (let f = 0; f < floors; f++) {
    g.add(turn(mesh(new THREE.CylinderGeometry(r, r, floorH, segs), walls, 0, y + floorH / 2, 0)))
    g.add(turn(mesh(new THREE.CylinderGeometry(r + 0.1, r + 0.1, 0.14, segs), mat(C.light), 0, y + floorH, 0)))
    const glass = own(C.bg)
    windows.push(glass)
    const n = f === 0 ? 2 : 3
    for (let k = 0; k < n; k++) {
      const a = FRONT + Math.PI / 3 + (k * Math.PI * 2) / n
      const w = arch(0.32, 0.4, glass)
      const [x, z] = around(r - 0.06, a)
      w.position.set(x, y + 0.3, z)
      w.rotation.y = a
      g.add(w)
    }
    y += floorH
  }
  const door = arch(0.5, 0.55, mat(C.brown))
  const [dx, dz] = around(r - 0.04, FRONT)
  door.position.set(dx, 0.4, dz)
  door.rotation.y = FRONT
  g.add(door)
  g.add(turn(mesh(new THREE.CylinderGeometry(r + 0.22, r + 0.1, 0.32, segs), mat(C.light), 0, y + 0.16, 0)))  // parapet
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
    g.add(turn(mesh(new THREE.ConeGeometry(r + 0.05 + (square ? 0.35 : 0), roofH, segs), mat(C.wine), 0, y + 0.32 + roofH / 2, 0)))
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

export type Ariadne = { group: THREE.Group; ball: THREE.Mesh }

// Ariadne: a bell-shaped dress, a red-thread belt, a yarn ball in hand.
export function ariadne({ ballR = 0.22 } = {}): Ariadne {
  const g = new THREE.Group()
  const dress = [[0, 0], [0.55, 0], [0.52, 0.25], [0.38, 0.8], [0.24, 1.15], [0, 1.2]].map(([x, y]) => new THREE.Vector2(x, y))
  g.add(mesh(new THREE.LatheGeometry(dress, 20), mat(C.ink)))
  const belt = mesh(new THREE.TorusGeometry(0.25, 0.06, 6, 20), mat(C.thread), 0, 1.02, 0)
  belt.rotation.x = Math.PI / 2
  g.add(belt)
  g.add(mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 12), mat(C.ink), 0, 1.35, 0))
  for (const side of [-1, 1]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.075, 0.45, 4, 8), mat(C.skin), side * 0.3, 1.32, 0.08)
    arm.rotation.set(side < 0 ? -0.9 : 0.1, 0, side * 0.25)
    g.add(arm)
  }
  g.add(mesh(new THREE.SphereGeometry(0.28, 16, 12), mat(C.skin), 0, 1.86, 0))
  const hair = mesh(new THREE.SphereGeometry(0.31, 16, 12), mat(C.plum), 0, 1.93, -0.06)
  hair.scale.set(1, 0.95, 1)
  g.add(hair)
  g.add(mesh(new THREE.SphereGeometry(0.16, 12, 8), mat(C.plum), 0, 2.08, -0.3))  // bun
  for (const side of [-1, 1]) g.add(box(0.06, 0.08, 0.04, mat(C.bg), side * 0.1, 1.88, 0.27))
  const ball = mesh(new THREE.SphereGeometry(ballR, 14, 10), mat(C.thread), -0.32, 1.12, 0.42)
  g.add(ball)
  return { group: g, ball }
}

// A text label that stays facing the camera (a canvas sprite, nearest filtering so it pixelates with the scene).
export function plaque(text: string, { size = 28, unit = 56, bg = C.navy as string, fg = C.ink as string } = {}) {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  const font = `700 ${size}px "Space Grotesk", sans-serif`
  ctx.font = font
  c.width = Math.ceil(ctx.measureText(text).width) + 24
  c.height = Math.round(size * 1.6)
  ctx.font = font
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.strokeStyle = fg
  ctx.lineWidth = 4
  ctx.strokeRect(2, 2, c.width - 4, c.height - 4)
  ctx.fillStyle = fg
  ctx.fillText(text, 12, Math.round(size * 1.1))
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = tex.minFilter = THREE.NearestFilter
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex }))
  s.scale.set(c.width / unit, c.height / unit, 1)
  return s
}

export type Section = { class: { id: string; name: string } | null; functions: { id: string; name: string }[] }
const IN_R = 4.2, IN_H = 2.0

// A keep cut open (the back half stands, the front is gone): one floor per section, a desk per function around
// the wall. Desks carry { id, label } for picking. (7.6 adds stairs, strings, curtains and the key.)
export function interior(sections: Section[]) {
  const g = new THREE.Group()
  const desks: THREE.Mesh[] = []
  const back = FRONT + Math.PI / 2
  const wallMat = new THREE.MeshLambertMaterial({ color: C.mid, side: THREE.DoubleSide })
  sections.forEach((s, f) => {
    const y = f * IN_H
    const light = new THREE.PointLight(C.impact, 10, 8, 1.2)
    light.position.set(-1, y + 1.4, -1)
    g.add(light)
    g.add(mesh(new THREE.CylinderGeometry(IN_R, IN_R, 0.2, 40, 1, false, back - 0.2, Math.PI + 0.4), mat(f % 2 ? C.sand : C.terra), 0, y, 0))
    g.add(mesh(new THREE.CylinderGeometry(IN_R, IN_R, IN_H, 40, 1, true, back, Math.PI), wallMat, 0, y + IN_H / 2, 0))
    const sign = plaque(s.class ? `class ${s.class.name}` : 'top-level functions', { size: 24, unit: 60, bg: C.ink, fg: C.bg })
    const [lx, lz] = around(IN_R + 0.6, back + Math.PI + 0.25)
    sign.position.set(lx, y + 1.0, lz)
    g.add(sign)
    s.functions.forEach((fn, i) => {
      const a = back + ((i + 0.5) / s.functions.length) * Math.PI
      const [x, z] = around(IN_R - 1.0, a)
      const desk = box(0.9, 0.5, 0.5, own(C.brown), x, y + 0.35, z)
      desk.rotation.y = a
      desk.userData = { id: fn.id, label: s.class ? `${s.class.name}.${fn.name}` : fn.name }
      desks.push(desk)
      g.add(desk)
      g.add(mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(C.impact, C.impact), x, y + 0.75, z))
      const [cx, cz] = around(IN_R - 1.7, a)
      g.add(box(0.35, 0.4, 0.35, mat(C.plum), cx, y + 0.3, cz))  // chair
    })
  })
  return { group: g, desks, height: sections.length * IN_H, radius: IN_R }
}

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
// Returns the rock (always shown) and the decoration (hidden when zoomed far out).
export function island(r: number, seed: number) {
  const R = rng(seed)
  const g = new THREE.Group(), decor = new THREE.Group()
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
  g.add(mesh(new THREE.CylinderGeometry(r, r + 0.1, 0.4, 40), mat(C.green), 0, -0.22, 0))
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
  for (let k = 0; k < vines; k++) {  // vines hanging over the edge, with leaves
    const a = R() * Math.PI * 2, len = 0.8 + R() * 1.8, [vx, vz] = rim(a, -0.05)
    decor.add(box(0.09, len, 0.09, mat(R() > 0.4 ? C.green : C.teal), vx, -0.4 - len / 2, vz))
    for (let l = 0; l < 3; l++) decor.add(mesh(new THREE.SphereGeometry(0.11, 6, 4), mat(C.lime), vx + 0.06, -0.5 - R() * len, vz))
  }
  for (let k = 0; k < falls; k++) {  // a waterfall: a lip across the rim, a long fall, mist at the bottom
    const a = Math.PI * (0.15 + R() * 0.7) + k * Math.PI, [fx, fz] = rim(a, -0.12), len = r * 1.4 + R() * 2
    const fall = box(0.95, len, 0.16, mat(C.sky, C.blue), fx, -0.25 - len / 2, fz)
    fall.rotation.y = a
    decor.add(fall)
    const [lx, lz] = rim(a, 0.3)
    const lip = box(1.0, 0.12, 0.9, mat(C.glow, C.sky), lx, -0.02, lz)
    lip.rotation.y = a
    decor.add(lip)
    for (let k2 = 0; k2 < 4; k2++) decor.add(mesh(new THREE.SphereGeometry(0.25 + R() * 0.2, 8, 6), mat(C.cream, C.light), fx + (R() - 0.5) * 0.8, -0.3 - len, fz + (R() - 0.5) * 0.8))
  }
  for (let k = 0; k < 5 + Math.floor(R() * 5); k++) {  // bushes and flowers along the rim
    const [bx, bz] = rim(R() * Math.PI * 2, 0.35)
    decor.add(mesh(new THREE.IcosahedronGeometry(0.28 + R() * 0.25, 0), mat(R() > 0.5 ? C.green : C.lime), bx, 0.15, bz))
    if (R() > 0.5) decor.add(mesh(new THREE.SphereGeometry(0.08, 6, 4), mat(R() > 0.5 ? C.wine : C.impact), bx + 0.25, 0.1, bz))
  }
  for (let k = 0; k < trees; k++) {
    const [tx, tz] = rim(R() * Math.PI * 2, 0.6)
    decor.add(tree(tx, tz, 0.55 + R() * 0.4))
  }
  if (R() > 0.4) {
    const [rx, rz] = rim(R() * Math.PI * 2, 0.5)
    decor.add(mesh(new THREE.DodecahedronGeometry(0.35), mat(C.light), rx, 0.2, rz))
  }
  g.add(decor)
  return { group: g, decor }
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

// A bridge between two island edges (world x, z): rope (sags, thin), wood (planks and rails), stone (arched, wide,
// on piers). Planks run from `a` to `b`; returns the group and the deck material (lit when the thread crosses).
export function bridge(a: [number, number], b: [number, number], kind: 'rope' | 'wood' | 'stone') {
  const g = new THREE.Group()
  const A = new THREE.Vector3(a[0], 0, a[1]), B = new THREE.Vector3(b[0], 0, b[1])
  const len = A.distanceTo(B), n = Math.max(6, Math.round(len * 2.5))
  const ang = Math.atan2(B.x - A.x, B.z - A.z)
  const w = { rope: 0.5, wood: 0.9, stone: 1.5 }[kind]
  const deck = own(kind === 'stone' ? C.light : C.sand)
  const post = mat(kind === 'stone' ? C.light : C.brown)
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n
    const y = sagAt(kind, t)
    const p = A.clone().lerp(B, t)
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
    const p = A.clone().lerp(B, t)
    g.add(mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.6, 8), mat(C.stone), p.x, -1.4, p.z))
  }
  return { group: g, deck }
}

// The deck's height along a bridge (t from 0 to 1): rope sags, stone arches, wood runs flat.
export const sagAt = (kind: 'rope' | 'wood' | 'stone', t: number) =>
  kind === 'rope' ? -Math.sin(t * Math.PI) * 0.6 : kind === 'stone' ? Math.sin(t * Math.PI) * 0.35 : 0

// A docs file: a gabled hall with columns and a round window, taller with more top headings. A skill's library
// flies a banner.
export function library({ floors = 1, banner = null as string | null } = {}): Keep {
  const g = new THREE.Group()
  const w = 2.4, d = 1.6, h = 1.2 + 0.4 * Math.min(5, floors)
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
  g.rotation.y = FRONT  // its door faces the camera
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

// A front door that isn't a keep (a README library, say) still gets the gold spire.
export function spire(g: THREE.Group, y: number) {
  g.add(mesh(new THREE.ConeGeometry(0.35, 2.2, 8), mat(C.impact), 0, y + 1.1, 0))
  g.add(mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(C.cream, C.impact), 0, y + 2.3, 0))
}
