// An island and what grows on it, ported from `islandRich`, `tree` and `TREE_KINDS` in pixel-smooth-scenes.html.
// Everything comes from a seed (the folder's path), so a repo always looks the same. None of it carries meaning.
import * as THREE from 'three'
import { bake } from './bake'
import { box, mat, mesh, own, rng } from './builders'
import { C } from './palette'

export const TREE_KINDS = ['oak', 'pine', 'birch', 'autumn', 'willow', 'fruit'] as const
export type TreeKind = (typeof TREE_KINDS)[number]

// A tree: one of six kinds, varied by its seed: size, lean, how its blobs sit. Baked, so it costs a few draw calls.
export function tree(x: number, z: number, size: number, seed: number, kind?: TreeKind) {
  const R = rng(seed), g = new THREE.Group()
  const k0 = TREE_KINDS[Math.floor(R() * TREE_KINDS.length)], is = kind ?? k0, s = size * (0.85 + R() * 0.35)
  const trunk = (h: number, c: string = C.brown, w = 0.16) => g.add(mesh(new THREE.CylinderGeometry(w * 0.7 * s, w * s, h * s, 7), mat(c), 0, (h / 2) * s, 0))
  const blob = (r: number, c: string, px: number, py: number, pz: number) => g.add(mesh(new THREE.IcosahedronGeometry(r * s, 1), mat(c), px * s, py * s, pz * s))
  const off = (w: number) => (R() - 0.5) * w
  if (is === 'pine') {
    trunk(0.7, C.brown, 0.14)
    for (let k = 0; k < 4; k++) {
      const c = mesh(new THREE.ConeGeometry((0.95 - k * 0.2) * s, (0.9 - k * 0.08) * s, 8), mat(k % 2 ? C.teal : C.green), 0, (0.75 + k * 0.52) * s, 0)
      c.rotation.y = R() * 2
      g.add(c)
    }
  } else if (is === 'birch') {
    trunk(1.5, C.cream, 0.12)
    for (let k = 0; k < 4; k++) g.add(box(0.13 * s, 0.05 * s, 0.13 * s, mat(C.bg), 0, (0.3 + k * 0.3) * s, 0))
    for (let k = 0; k < 4; k++) blob(0.42 + R() * 0.2, k % 2 ? C.lime : C.impact, off(0.7), 1.55 + R() * 0.6, off(0.7))
  } else if (is === 'autumn') {
    trunk(1.0)
    for (let k = 0; k < 5; k++) blob(0.45 + R() * 0.3, [C.thread, C.wine, C.impact][k % 3], off(1.0), 1.35 + R() * 0.7, off(1.0))
    for (let k = 0; k < 3; k++) g.add(box(0.12 * s, 0.03, 0.12 * s, mat(k % 2 ? C.thread : C.impact), off(1.6) * s, 0.03, off(1.6) * s))  // fallen leaves
  } else if (is === 'willow') {
    trunk(1.1, C.brown, 0.2)
    blob(0.85, C.green, 0, 1.7, 0)
    blob(0.5, C.lime, 0.2, 2.15, 0.1)
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, len = 0.8 + R() * 0.5
      g.add(box(0.09 * s, len * s, 0.09 * s, mat(k % 2 ? C.lime : C.green), Math.sin(a) * 0.75 * s, (1.6 - len / 2) * s, Math.cos(a) * 0.75 * s))
    }
  } else if (is === 'fruit') {
    trunk(0.9)
    blob(0.75, C.green, 0, 1.45, 0)
    blob(0.5, C.lime, 0.3, 1.85, 0.15)
    for (let k = 0; k < 6; k++) {
      const a = R() * Math.PI * 2
      g.add(mesh(new THREE.SphereGeometry(0.08 * s, 6, 4), mat(R() > 0.5 ? C.wine : C.thread, C.wine), Math.sin(a) * 0.72 * s, (1.2 + R() * 0.7) * s, Math.cos(a) * 0.72 * s))
    }
  } else {  // oak: a wide, layered crown
    trunk(1.0, C.brown, 0.2)
    for (let k = 0; k < 5; k++) blob(0.5 + R() * 0.35, k < 3 ? C.green : C.lime, off(1.1), 1.4 + R() * 0.6 + (k >= 3 ? 0.3 : 0), off(1.1))
  }
  g.rotation.set(off(0.12), R() * Math.PI * 2, off(0.12))
  g.position.set(x, 0, z)
  return bake(g)
}

// What hangs under an island, one style per folder path.
export const STYLES = ['crystal', 'ore', 'roots', 'moss'] as const
export type Style = (typeof STYLES)[number]
export const styleOf = (seed: number): Style => STYLES[(seed >>> 4) % STYLES.length]

// No cone: a mass of rock lumps that shrink and wander as they go down; wide islands stay chunky. `detail` is the
// style's own dressing, apart from the rock so a slow device can drop it.
export function underside(r: number, seed: number, style = styleOf(seed)) {
  const R = rng(seed ^ 0x5bd1e995), rock = new THREE.Group(), detail = new THREE.Group()
  const depth = Math.min(r * 0.9, 5.5) + R() * 1.2, tiers = 4
  const lumps: { x: number; y: number; z: number; size: number }[] = []
  let cx = 0, cz = 0
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers, rr = r * (0.85 - k * 0.55), y = -1.2 - k * depth, n = Math.max(2, Math.round(7 - t * 1.5))
    cx += (R() - 0.5) * r * 0.25
    cz += (R() - 0.5) * r * 0.25
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R(), size = rr * (0.42 + R() * 0.25), reach = Math.max(0, r - size * 1.2)
      let x = cx + Math.sin(a) * rr * (0.25 + R() * 0.5), z = cz + Math.cos(a) * rr * (0.25 + R() * 0.5)
      const d = Math.hypot(x, z)
      if (d > reach) { x *= reach / d; z *= reach / d }  // never wider than the plaza above
      const l = { x, z, y: Math.min(y - R() * depth * 0.18, -0.6 - size * 1.2), size }  // nor poking up through it
      const m = mesh(new THREE.DodecahedronGeometry(size, 0), mat(t % 2 ? C.slate : C.stone), l.x, l.y, l.z)
      m.rotation.set(R() * 3, R() * 3, R() * 3)
      m.scale.y = 0.8 + R() * 0.4
      rock.add(m)
      lumps.push(l)
    }
  }
  const any = (n = lumps.length) => lumps[Math.floor(R() * Math.min(lumps.length, n))]
  const outward = (l: (typeof lumps)[number]): [number, number, number] => {  // a point on a lump's side, facing away from the middle
    const a = Math.atan2(l.x, l.z) + (R() - 0.5) * 1.6
    return [l.x + Math.sin(a) * l.size * 0.95, l.y - R() * l.size * 0.6, l.z + Math.cos(a) * l.size * 0.95]
  }
  if (style === 'crystal') for (let i = 0; i < 14; i++) {  // glowing clusters poking out of the rock
    const l = any(), a = R() * Math.PI * 2
    const c = mesh(new THREE.OctahedronGeometry(0.4 + R() * 0.3, 0), i % 3 ? mat(C.glow, C.sky) : mat(C.sky, C.blue), l.x + Math.sin(a) * l.size * 0.85, l.y - l.size * 0.3, l.z + Math.cos(a) * l.size * 0.85)
    c.scale.y = (0.6 + R()) * 2.2
    c.rotation.set((R() - 0.5) * 0.9, R() * 3, Math.PI + (R() - 0.5) * 0.9)
    detail.add(c)
  }
  if (style === 'ore') for (let i = 0; i < 26; i++) {  // gold and copper glinting on the outer rock
    const o = mesh(new THREE.OctahedronGeometry(0.22 + R() * 0.2, 0), i % 3 ? mat(C.impact, C.impact) : mat(C.thread, C.sunset), ...outward(any()))
    o.rotation.set(R() * 3, R() * 3, 0)
    o.scale.set(1.3, 0.8, 1)
    detail.add(o)
  }
  if (style === 'roots') for (let i = 0; i < 14; i++) {  // thick roots, curling, with leaves
    const [x, y, z] = outward(any(10)), len = 1.4 + R() * 2.8, off = (w: number) => (R() - 0.5) * w
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, y, z), new THREE.Vector3(x + off(0.8), y - len * 0.5, z + off(0.8)), new THREE.Vector3(x + off(1.2), y - len, z + off(1.2))])
    detail.add(mesh(new THREE.TubeGeometry(curve, 10, 0.13, 5), mat(C.terra)))
    for (let k = 0; k < 2; k++) detail.add(mesh(new THREE.SphereGeometry(0.17, 6, 4), mat(C.lime), x + off(0.4), y - len * (0.3 + k * 0.35), z + off(0.4)))
  }
  if (style === 'moss') {  // curtains hanging off the rock, glowing mushrooms on the ledges
    for (let i = 0; i < 18; i++) {
      const [x, y, z] = outward(any(12)), len = 0.6 + R() * 1.4
      detail.add(box(0.28, len, 0.08, mat(i % 2 ? C.green : C.lime), x, y - len / 2, z))
    }
    for (let i = 0; i < 8; i++) {
      const [x, y, z] = outward(any())
      detail.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.22, 5), mat(C.cream), x, y + 0.1, z))
      detail.add(mesh(new THREE.SphereGeometry(0.17, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? mat(C.glow, C.sky) : mat(C.lime, C.green), x, y + 0.2, z))
    }
  }
  return { rock: bake(rock), detail: bake(detail) }
}

// An island seen from far away: a disc of grass on a rock, a few roofs as plain blocks, no props (`scene === 'regions'`).
export function islet(r: number, seed: number) {
  const R = rng(seed), g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(r, r * 0.92, 0.35, 14), mat(C.green), 0, -0.17, 0))
  const under = mesh(new THREE.DodecahedronGeometry(r * 0.75, 0), mat(C.slate), 0, -r * 0.65, 0)
  under.scale.y = 1.1
  g.add(under)
  for (let k = 0, roofs = 1 + Math.floor(R() * 4); k < roofs; k++) {
    const h = 0.3 + R() * 0.9
    g.add(box(0.45, h, 0.45, mat([C.terra, C.wine, C.light, C.sand][k]), (R() - 0.5) * r, h / 2, (R() - 0.5) * r))
  }
  return g
}

// The tiled plaza on top, a grassy rim, its underside, and its own mix of vines, waterfalls, bushes, trees and
// boulders. Returns the rock (always shown), what stands on it (`decor`, hidden when zoomed far out: the scene adds
// the buildings there, next to the greenery in `props`, which "Less scenery" hides) and `move`, which sways the vines
// and runs the water at time t. `grass` lights up with the island (hotspots, blast radius). fallTo: how far down the
// waterfalls go, into the cloud sea.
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
  g.add(mesh(new THREE.CylinderGeometry(r + 0.1, r * 0.95, 1.0, 18), mat(C.stone), 0, -0.9, 0))
  const { rock, detail } = underside(r, seed)
  g.add(rock, detail)
  const rim = (a: number, inset = 0.25): [number, number] => [Math.sin(a) * (r - inset), Math.cos(a) * (r - inset)]
  const vines = Math.floor(2 + R() * (r + 2)), falls = R() > 0.45 ? 1 + Math.floor(R() * 1.6) : 0, trees = 1 + Math.floor(R() * Math.min(4, r / 2))
  const fallsAt: [number, number][] = []
  const vineAt: THREE.Group[] = [], streaks: { m: THREE.Mesh; len: number; at: number }[] = []
  for (let k = 0; k < vines; k++) {  // vines hanging over the edge, with leaves
    const a = R() * Math.PI * 2, len = 0.8 + R() * 1.8, [vx, vz] = rim(a, -0.05)
    const vine = new THREE.Group()  // hung from its top, so it swings there
    vine.position.set(vx, -0.4, vz)
    vine.add(box(0.09, len, 0.09, mat(R() > 0.4 ? C.green : C.teal), 0, -len / 2, 0))
    for (let l = 0; l < 3; l++) vine.add(mesh(new THREE.SphereGeometry(0.11, 6, 4), mat(C.lime), 0.06, -0.1 - R() * len, 0))
    const baked = bake(vine)
    vineAt.push(baked)
    props.add(baked)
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
  const low = new THREE.Group()  // bushes, flowers and a boulder along the rim
  for (let k = 0; k < 5 + Math.floor(R() * 5); k++) {
    const [bx, bz] = rim(R() * Math.PI * 2, 0.35)
    low.add(mesh(new THREE.IcosahedronGeometry(0.28 + R() * 0.25, 0), mat(R() > 0.5 ? C.green : C.lime), bx, 0.15, bz))
    if (R() > 0.5) low.add(mesh(new THREE.SphereGeometry(0.08, 6, 4), mat(R() > 0.5 ? C.wine : C.impact), bx + 0.25, 0.1, bz))
  }
  if (R() > 0.4) {
    const [rx, rz] = rim(R() * Math.PI * 2, 0.5)
    low.add(mesh(new THREE.DodecahedronGeometry(0.35), mat(C.light), rx, 0.2, rz))
  }
  props.add(bake(low))
  const treesAt: [number, number][] = []
  for (let k = 0; k < trees; k++) {  // one by one: a tree in the way of the thread fades on its own
    const [tx, tz] = rim(R() * Math.PI * 2, 0.6)
    treesAt.push([tx, tz])
    props.add(tree(tx, tz, 0.55 + R() * 0.4, seed + k * 977))
  }
  g.add(decor)
  const move = (t: number) => {
    vineAt.forEach((v, i) => { v.rotation.x = v.rotation.z = Math.sin(t * 1.1 + i) * 0.09 })
    for (const s of streaks) s.m.position.y = s.len * (0.5 - ((s.at + (t * 2.4) / s.len) % 1)) * 0.9
  }
  move(0)
  return { group: g, decor, props, detail, grass, fallsAt, treesAt, move }
}
