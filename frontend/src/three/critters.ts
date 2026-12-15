// Life in the sky (spec: A living sky), from `butterfly`, `skyWhale` and `dragon` in pixel-smooth-scenes.html:
// butterflies by the trees, a flock of birds, fireflies at night, and now and then a whale or a dragon far behind it
// all. Decoration only: none of it is ever clickable or in front of the thread (names are HTML, over everything).
import * as THREE from 'three'
import { bake } from './bake'
import { box, mat, mesh, rng } from './builders'
import { bird } from './characters'
import type { Mood } from './mood'
import { C } from './palette'

// Small ones are drawn after the scene and leave no depth, so the thread, drawn later still, always covers them.
const light = (color: string) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthWrite: false })
const behindThread = <T extends THREE.Object3D>(o: T) => {
  o.traverse((m) => { m.renderOrder = 40; m.castShadow = false })
  return o
}

// `bird`, as a silhouette that keeps to those rules.
export function skyBird(s: number) {
  const b = bird(s), m = light(C.bg)
  b.group.traverse((o) => { if (o instanceof THREE.Mesh) o.material = m })
  behindThread(b.group)
  return b
}

export function butterfly(color: string) {
  const g = new THREE.Group(), m = light(color)
  const wings = [-1, 1].map((s) => {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    shape.quadraticCurveTo(0.22 * s, 0.2, 0.18 * s, -0.02)
    shape.quadraticCurveTo(0.14 * s, -0.16, 0, -0.06)
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape), m)
    g.add(w)
    return w
  })
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 4), light(C.bg)))
  g.scale.setScalar(3.2)
  const flap = (t: number) => wings.forEach((w, i) => { w.rotation.y = (i ? 1 : -1) * (0.7 + 0.6 * Math.sin(t * 7)) })
  return { group: behindThread(g), flap }
}

// A big gentle whale, its back dotted with glowing spots.
export function skyWhale() {
  const g = new THREE.Group(), body = new THREE.Group(), skin = mat(C.dusk, C.plum)
  const blob = (r: number, m: THREE.Material, x: number, y: number, z: number, [sx, sy, sz]: number[]) => {
    const b = mesh(new THREE.SphereGeometry(r, 20, 14), m, x, y, z)
    b.scale.set(sx, sy, sz)
    body.add(b)
  }
  blob(1, skin, 0, 0, 0, [3.2, 1, 1.1])
  blob(1, skin, 1.9, 0.05, 0, [1.3, 0.95, 1.05])
  blob(1, mat(C.sand, C.sunset), 0.2, -0.35, 0, [2.6, 0.6, 0.85])
  for (const s of [-1, 1]) blob(0.5, skin, 0.8, -0.5, s * 0.95, [1.2, 0.2, 0.5])
  blob(0.09, mat(C.cream, C.cream), 2.5, 0.15, 0.85, [1, 1, 1])
  for (let k = 0; k < 6; k++) blob(0.08, mat(C.glow, C.glow), -1.4 + k * 0.6, 0.55 + Math.sin(k) * 0.1, 0.92, [1, 1, 1])
  const fluke = new THREE.Shape()
  fluke.moveTo(0.4, 0)
  for (const [x, y] of [[-1.4, 1.3], [-0.8, 0], [-1.4, -1.3], [0.4, 0]]) fluke.lineTo(x, y)
  const tail = new THREE.Group()
  tail.add(mesh(new THREE.ShapeGeometry(fluke), new THREE.MeshLambertMaterial({ color: C.dusk, emissive: C.plum, side: THREE.DoubleSide }), -0.4, 0, 0))
  tail.position.set(-2.6, 0.1, 0)
  g.add(bake(body), tail)
  return { group: g, move: (t: number) => { tail.rotation.y = Math.sin(t * 1.1) * 0.35; g.rotation.z = Math.sin(t * 0.5) * 0.04 } }
}

// A serpent with wings: an S-curved body in short pieces that ripple, a spade tail, spine plates, a scaled belly, a
// horned head with a jaw and frills, two bat wings (arm, wrist, four fingers, membrane) and small clawed forelegs.
const PIECES = 14
export function dragon() {
  const g = new THREE.Group(), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  const skin = mat(C.wine, C.plum), dark = mat(C.plum), belly = mat(C.impact, C.sunset), bone = mat(C.cream), horn = mat(C.light)
  const thin = (emissive = '#000000', emissiveIntensity = 1) => new THREE.MeshLambertMaterial({ color: C.thread, emissive, emissiveIntensity, side: THREE.DoubleSide })
  const flat = (points: [number, number][]) => new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))))
  const path = new THREE.CatmullRomCurve3([V(3.2, 0.9, 0), V(2.3, 0.4, 0.15), V(1.2, 0, 0), V(0, -0.1, -0.5), V(-1.3, 0, -0.3), V(-2.4, 0.2, 0.4), V(-3.5, 0.5, 0.7), V(-4.6, 0.9, 0.3), V(-5.6, 1.2, -0.3)], false, 'catmullrom', 0.4)
  const radius = (t: number) => (t < 0.12 ? 0.2 + t * 1.6 : 0.4 * Math.pow(1 - (t - 0.12) / 0.88, 0.8) + 0.04)  // thick at the chest, thin at the tail
  const pieces = Array.from({ length: PIECES }, () => new THREE.Group()), N = 70
  const pieceAt = (t: number) => Math.min(PIECES - 1, Math.floor(t * PIECES))
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = path.getPoint(t), r = radius(t), piece = pieces[pieceAt(t)]
    piece.add(mesh(new THREE.SphereGeometry(r, 10, 8), skin, p.x, p.y, p.z))
    if (i % 2 === 0 && t > 0.08) piece.add(mesh(new THREE.SphereGeometry(r * 0.72, 8, 6), belly, p.x, p.y - r * 0.45, p.z))
    if (i % 3 === 0 && t > 0.1 && t < 0.95) {
      const plate = mesh(new THREE.ConeGeometry(r * 0.45, r * 1.3, 4), dark, p.x, p.y + r * 1.05, p.z)
      plate.rotation.z = 0.35
      piece.add(plate)
    }
  }
  const spade = mesh(flat([[0, 0], [-0.35, 0.3], [-0.75, 0], [-0.35, -0.3]]), thin(C.wine, 0.3))
  spade.position.copy(path.getPoint(1))
  spade.rotation.x = Math.PI / 2
  pieces[PIECES - 1].add(spade)

  const head = new THREE.Group()
  head.position.set(3.55, 1.05, 0)
  head.rotation.z = -0.15
  const skull = mesh(new THREE.SphereGeometry(0.42, 12, 10), skin, 0, 0.05, 0), jaw = box(0.75, 0.12, 0.34, belly, 0.52, -0.2, 0)
  skull.scale.set(1.2, 0.85, 0.9)
  jaw.rotation.z = -0.18
  head.add(skull, jaw, box(0.8, 0.28, 0.4, skin, 0.6, 0, 0))
  for (let k = 0; k < 4; k++) for (const z of [-0.14, 0.14]) {
    const tooth = mesh(new THREE.ConeGeometry(0.03, 0.1, 4), bone, 0.3 + k * 0.15, -0.12, z)
    tooth.rotation.x = Math.PI
    head.add(tooth)
  }
  for (const s of [-1, 1]) {
    const long = mesh(new THREE.ConeGeometry(0.08, 0.85, 6), horn, -0.35, 0.42, s * 0.2), short = mesh(new THREE.ConeGeometry(0.05, 0.45, 5), horn, -0.15, 0.32, s * 0.3)
    long.rotation.set(s * 0.25, 0, 1.2)
    short.rotation.set(s * 0.5, 0, 1)
    const frill = mesh(flat([[0, 0], [-0.5, 0.25], [-0.35, 0], [-0.55, -0.15], [0, -0.1]]), thin(), -0.3, 0, s * 0.32)
    frill.rotation.y = s * 0.5
    head.add(long, short, frill, mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(C.impact, C.impact), 0.22, 0.17, s * 0.24), mesh(new THREE.SphereGeometry(0.03, 4, 4), mat(C.bg), 0.98, 0.08, s * 0.1))
    const p = path.getPoint(0.2), leg = new THREE.Group()
    const upper = mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.55, 6), skin, 0, -0.25, 0), lower = mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.45, 6), skin, 0.25, -0.6, 0)
    upper.rotation.z = 0.5
    lower.rotation.z = -0.4
    leg.position.set(p.x, p.y - 0.25, p.z + s * 0.25)
    leg.add(upper, lower)
    for (let k = -1; k <= 1; k++) {
      const claw = mesh(new THREE.ConeGeometry(0.035, 0.16, 4), bone, 0.42, -0.82, k * 0.06)
      claw.rotation.z = -1.9
      leg.add(claw)
    }
    pieces[pieceAt(0.2)].add(leg)
  }
  pieces[0].add(head)
  const body = pieces.map(bake)
  g.add(...body)

  // A wing hangs from its shoulder, so it beats around it.
  const shoulder = path.getPoint(0.24)
  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Group(), S = V(0, 0, 0), E = V(0.5, 1, side * 1.1), W = V(0.2, 1.7, side * 2.4)
    const tips = [V(0.9, 2.5, side * 4.4), V(-0.6, 2.4, side * 4.6), V(-1.9, 1.8, side * 4), V(-2.8, 1, side * 2.9)]
    const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number) => wing.add(mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, r, 5), bone))
    strut(S, E, 0.08)
    strut(E, W, 0.07)
    for (const t of tips) strut(W, t, 0.04)
    wing.add(mesh(new THREE.ConeGeometry(0.05, 0.25, 4), horn, W.x, W.y + 0.12, W.z))
    const back = [0.45, 0.36, 0.3].map((t) => path.getPoint(t).add(V(0, 0.25, side * 0.2)).sub(V(shoulder.x, shoulder.y + 0.3, shoulder.z + side * 0.3)))
    const skinOf: THREE.Vector3[] = []
    for (let i = 0; i < tips.length - 1; i++) {  // the edge scallops between the finger tips
      const mid = tips[i].clone().lerp(tips[i + 1], 0.5).lerp(W, 0.22)
      skinOf.push(W, tips[i], mid, W, mid, tips[i + 1])
    }
    skinOf.push(W, tips[3], back[0], W, back[0], back[1], W, back[1], back[2], W, back[2], S, W, S, E)
    const membrane = new THREE.BufferGeometry().setFromPoints(skinOf)
    membrane.computeVertexNormals()
    wing.add(mesh(membrane, thin(C.wine, 0.25)))
    const at = bake(wing)
    at.position.set(shoulder.x, shoulder.y + 0.3, shoulder.z + side * 0.3)
    g.add(at)
    return { at, side }
  })
  const move = (t: number) => {
    const beat = Math.sin(t * 2.2)
    for (const { at, side } of wings) at.rotation.x = side * (0.25 - beat * 0.4)
    body.forEach((p, i) => { p.position.y = Math.sin(t * 2.2 - i * 0.55) * 0.02 * i })  // the ripple runs down to the tail
    g.position.y = -beat * 0.12
  }
  return { group: g, move }
}

// How far across the sky a passer-by is, 0 to 1: one pass of `takes` seconds every `every`, the first at `first`.
// Null: not there now.
export function pass(t: number, { first, every, takes }: { first: number; every: number; takes: number }) {
  const since = t - first
  return since < 0 || since % every > takes ? null : (since % every) / takes
}

export type Perch = { x: number; z: number; r: number; trees: [number, number][] }  // ground to live on; trees relative to it
const COLORS = [C.impact, C.sky, C.wine, C.cream, C.lime, C.thread], BUTTERFLIES = 14, FIREFLIES = 60

// near: what lives among the islands, in their space; far: what crosses the sky, behind everything.
export function createCritters() {
  const near = new THREE.Group(), far = new THREE.Group(), flock = new THREE.Group(), flutter = new THREE.Group(), swarm = new THREE.Group()
  near.add(flock, flutter, swarm)
  const R = rng(6), centre = new THREE.Vector3()
  let wide = 40, now: Mood | null = null
  const birds = Array.from({ length: 6 }, (_, i) => ({ ...skyBird(0.9 + R() * 0.5), r: 0.2 + R() * 0.25, y: 8 + R() * 4, phase: i * 1.3, speed: 0.1 + R() * 0.08 }))
  flock.add(...birds.map((b) => b.group))
  const glow = light(C.lime), dot = new THREE.SphereGeometry(0.13, 6, 4)
  let flies: { m: THREE.Mesh; y: number; phase: number }[] = []
  let wings: (ReturnType<typeof butterfly> & { at: THREE.Vector3; phase: number })[] = []
  const clear = () => {
    flutter.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    flutter.clear()
    swarm.clear()
  }

  // Who crosses the sky: how big (a share of the view's height per unit), how high, facing a little away.
  const passers = [
    { ...skyWhale(), moods: ['golden', 'night'], first: 12, every: 150, takes: 55, size: 0.026, y: 0.17, turn: [0.4, 0.2, 0.08] },
    { ...dragon(), moods: ['golden', 'dusk'], first: 80, every: 150, takes: 24, size: 0.034, y: 0.3, turn: [0.45, 0.5, -0.05] },
  ].map((p) => {
    const rig = new THREE.Group(), pose = new THREE.Group()
    pose.rotation.set(p.turn[0], p.turn[1], p.turn[2])
    pose.add(p.group)
    rig.add(pose)
    rig.visible = false
    rig.traverse((o) => { o.castShadow = o.receiveShadow = false })
    far.add(rig)
    return { ...p, rig }
  })

  return {
    near, far,
    // Where the near ones live, and how wide that is: the islands, or the open plate.
    live(perches: Perch[], middle: THREE.Vector3, width: number) {
      clear()
      centre.copy(middle)
      wide = width
      const R = rng(perches.length), trees = perches.flatMap((p) => p.trees.map(([x, z]) => new THREE.Vector3(p.x + x, 2.2, p.z + z)))
      const step = Math.max(1, trees.length / BUTTERFLIES)  // spread over all of them
      wings = Array.from({ length: Math.min(BUTTERFLIES, trees.length) }, (_, i) => ({ ...butterfly(COLORS[i % COLORS.length]), at: trees[Math.floor(i * step)], phase: R() * 20 }))
      if (wings.length) flutter.add(...wings.map((w) => w.group))
      const each = Math.max(1, Math.min(12, Math.floor(FIREFLIES / Math.max(1, perches.length))))
      flies = perches.slice(0, FIREFLIES).flatMap((p) => Array.from({ length: each }, () => {
        const a = R() * Math.PI * 2, d = p.r * Math.sqrt(R()), y = 1 + R() * 2.5, m = new THREE.Mesh(dot, glow)
        m.position.set(p.x + Math.sin(a) * d, y, p.z + Math.cos(a) * d)
        return { m: behindThread(m), y, phase: R() * 6 }
      }))
      if (flies.length) swarm.add(...flies.map((f) => f.m))
    },
    // null: none at all (reduced motion, presenter mode, less scenery, a slow device).
    show(mood: Mood | null) {
      now = mood
      near.visible = far.visible = mood !== null
      flock.visible = flutter.visible = mood === 'golden'
      swarm.visible = mood === 'night'
    },
    move(t: number, camera: THREE.OrthographicCamera) {
      if (!near.visible) return
      if (flock.visible) for (const b of birds) {
        const a = b.phase + t * b.speed
        b.group.position.set(centre.x + Math.sin(a) * b.r * wide, b.y, centre.z + Math.cos(a) * b.r * wide)
        b.group.rotation.y = a + Math.PI / 2
        b.flap(t + b.phase)
      }
      if (flutter.visible) for (const w of wings) {  // loops around its tree
        const a = t * 0.6 + w.phase
        w.group.position.set(w.at.x + Math.sin(a) * 1.1, w.at.y + Math.sin(a * 2.3) * 0.4, w.at.z + Math.cos(a * 0.8) * 1.1)
        w.group.rotation.set(0.5, a, 0)
        w.flap(t + w.phase)
      }
      if (swarm.visible) for (const f of flies) {
        f.m.position.y = f.y + Math.sin(t * 0.8 + f.phase) * 0.4
        f.m.visible = Math.sin(t * 1.7 + f.phase * 3) > -0.6  // they blink
      }
      const h = (camera.top - camera.bottom) / camera.zoom, w = (camera.right - camera.left) / camera.zoom
      for (const p of passers) {
        const u = p.moods.includes(now!) ? pass(t, p) : null
        p.rig.visible = u !== null
        if (u === null) continue
        p.rig.quaternion.copy(camera.quaternion)
        p.rig.scale.setScalar(p.size * h)
        // Just this side of the sky, at the far end of the camera's range: nothing is ever behind it.
        p.rig.position.set((u - 0.5) * (w + h * 0.6), h * (p.y + Math.sin(u * 5) * 0.03), -camera.far * 0.9).applyQuaternion(camera.quaternion).add(camera.position)
        far.worldToLocal(p.rig.position)  // the city it belongs to drifts; the sky doesn't
        p.move(t)
      }
    },
  }
}
