// The city plate itself, from `scene === 'plate'` in pixel-smooth-scenes.html: checker tiles with a thick edge, pale
// streets with lamps where they cross, the park with its fountain, trees and flower beds. Where they go: plate.ts.
import * as THREE from 'three'
import { bake, instances } from './bake'
import { box, DISTRICT_GROUNDS, mat, mesh, own, rng } from './builders'
import { tree } from './island'
import { C } from './palette'
import { cells, GROUND, TILE, type Block, type District, type Plan } from './plate'

function lamp(x: number, z: number) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.3, 6), mat(C.slate), 0, 0.65, 0), mesh(new THREE.SphereGeometry(0.18, 10, 8), mat(C.impact, C.impact), 0, 1.4, 0))
  g.position.set(x, 0, z)
  return g
}

function fountain(x: number, z: number) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(1.0, 1.1, 0.4, 18), mat(C.light), 0, 0.3, 0), mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.06, 18), mat(C.sky, C.blue), 0, 0.5, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.9, 8), mat(C.light), 0, 0.8, 0), mesh(new THREE.SphereGeometry(0.22, 8, 6), mat(C.glow, C.sky), 0, 1.3, 0))
  g.position.set(x, 0, z)
  return g
}

function flowerBed(x: number, z: number) {
  const g = new THREE.Group()
  g.add(box(1.2, 0.12, 1.2, mat(C.green), 0, 0.06, 0))
  ;[C.wine, C.impact, C.thread, C.cream].forEach((c, k) => g.add(mesh(new THREE.SphereGeometry(0.1, 6, 4), mat(c), -0.35 + k * 0.23, 0.2, k % 2 ? 0.2 : -0.2)))
  g.position.set(x, 0, z)
  return g
}

// A district: its own ground colour inside a pale curb (`scene === 'plate-big'`).
function districtGround({ x, z, w }: District, tint: string) {
  const g = new THREE.Group(), side = w / 2
  g.add(box(w, GROUND, w, mat(tint), 0, GROUND / 2, 0))
  for (const s of [-1, 1]) g.add(box(w + 0.25, 0.18, 0.25, mat(C.light), 0, 0.1, s * side), box(0.25, 0.18, w + 0.25, mat(C.light), s * side, 0.1, 0))
  g.position.set(x, 0, z)
  return g
}

// A district too big to show: a wall with towers and a gate, a few plain roofs behind it.
export function walledBlock({ x, z, w }: Block, tint: string, seed: number) {
  const g = new THREE.Group(), R = rng(seed), side = w / 2 - 0.2, n = Math.max(2, Math.floor(w / 2.6))
  g.add(box(w, GROUND, w, mat(tint), 0, GROUND / 2, 0))
  for (const s of [-1, 1]) {
    g.add(box(w - 0.4, 1.2, 0.35, mat(C.light), 0, 0.6, s * side), box(0.35, 1.2, w - 0.4, mat(C.light), s * side, 0.6, 0))
    for (const s2 of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.45, 0.5, 1.7, 8), mat(C.light), s * side, 0.85, s2 * side), mesh(new THREE.ConeGeometry(0.6, 0.7, 8), mat(C.wine), s * side, 2.05, s2 * side))
  }
  g.add(box(0.9, 0.9, 0.1, mat(C.brown), 0, 0.5, side + 0.18))
  for (const [cx, cz] of cells(n, (w - 1.6) / n)) {
    const h = 0.7 + R() * 1.1
    g.add(box(0.9, h, 0.9, mat([C.sand, C.mid, C.terra][Math.floor(R() * 3)]), cx, h / 2, cz), mesh(new THREE.ConeGeometry(0.75, 0.6, 4).rotateY(Math.PI / 4), mat([C.wine, C.brown, C.teal][Math.floor(R() * 3)]), cx, h + 0.3, cz))
  }
  g.position.set(x, 0, z)
  return bake(g)
}

// Returns the whole board, and what "Less scenery" hides of it: the greenery (`props`), one child per tree, so one in
// the way of the camera can fade on its own.
export function board(plan: Plan, seed: number) {
  const group = new THREE.Group(), ground = new THREE.Group(), props = new THREE.Group(), side = plan.half * 2, n = side / TILE
  const spots = Array.from({ length: n * n }, (_, i) => new THREE.Matrix4().makeTranslation(((i % n) - (n - 1) / 2) * TILE, -0.3, (Math.floor(i / n) - (n - 1) / 2) * TILE))
  const tiles = instances(box(TILE * 0.96, 0.6, TILE * 0.96, own('#ffffff')), spots).children[0] as THREE.InstancedMesh
  const stone = new THREE.Color(C.stone), mid = new THREE.Color(C.mid)
  spots.forEach((_, i) => tiles.setColorAt(i, ((i % n) + Math.floor(i / n)) % 2 ? stone : mid))
  ground.add(box(side + 0.4, 0.9, side + 0.4, mat(C.slate), 0, -0.75, 0))
  plan.streets.forEach((s, i) => ground.add(box(s.w, 0.05, s.d, mat(C.light), s.x, 0.02 + (i % 2) * 0.005, s.z)))
  plan.districts.forEach((d, i) => ground.add(districtGround(d, DISTRICT_GROUNDS[i % DISTRICT_GROUNDS.length])))
  for (const [x, z] of plan.lamps) ground.add(lamp(x, z))
  const { park } = plan, R = rng(seed)
  if (park.w > 0) ground.add(box(park.w, 0.12, park.w, mat(C.green), park.x, 0.06, park.z), fountain(park.x, park.z))
  const low = new THREE.Group()
  for (const [x, z] of plan.beds) low.add(flowerBed(x, z))
  props.add(bake(low))
  const parkTrees: [number, number][] = park.w > 3 ? [[-0.36, 0.36], [0.36, -0.36], [-0.36, -0.36]].map(([x, z]) => [park.x + x * park.w, park.z + z * park.w]) : []
  ;[...parkTrees, ...plan.trees].forEach(([x, z], i) => props.add(tree(x, z, 0.55 + R() * 0.15, seed + i * 977)))
  group.add(tiles, bake(ground), props)
  return { group, props }
}
