// The cast (docs/design/spec.md, "Characters"), ported from docs/design/pixel-smooth-scenes.html: Ariadne the guide,
// the Minotaur at a blast's origin, Daedalus who builds the city, and the birds and fireflies.
import * as THREE from 'three'
import { around, box, mat, mesh } from './builders'
import { C } from './palette'

export type Ariadne = { group: THREE.Group; head: THREE.Group; ball: THREE.Mesh; lantern: (on: boolean) => void; wave: (up: number, t: number) => void }

// How far into a gesture of `length` seconds she is after `s` of them: 0 to 1 in 0.3 s, held, and back to 0 at its end.
export const gesture = (s: number, length: number) => THREE.MathUtils.clamp(Math.min(s, length - s) / 0.3, 0, 1)

// Ariadne: a bell-shaped dress, a red-thread belt, a yarn ball in hand; at night a lantern held up high in the other.
export function ariadne({ ballR = 0.22 } = {}): Ariadne {
  const g = new THREE.Group()
  g.name = 'ariadne'
  const dress = [[0, 0], [0.55, 0], [0.52, 0.25], [0.38, 0.8], [0.24, 1.15], [0, 1.2]].map(([x, y]) => new THREE.Vector2(x, y))
  g.add(mesh(new THREE.LatheGeometry(dress, 20), mat(C.ink)))
  const belt = mesh(new THREE.TorusGeometry(0.25, 0.06, 6, 20), mat(C.thread), 0, 1.02, 0)
  belt.rotation.x = Math.PI / 2
  g.add(belt)
  g.add(mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 12), mat(C.ink), 0, 1.35, 0))
  const arms = [-1, 1].map((side) => {
    const arm = mesh(new THREE.CapsuleGeometry(0.075, 0.45, 4, 8), mat(C.skin), side * 0.3, 1.32, 0.08)
    arm.rotation.set(side < 0 ? -0.9 : 0.1, 0, side * 0.25)
    g.add(arm)
    return arm
  })
  const head = new THREE.Group()  // turns at the neck
  head.name = 'head'
  head.position.y = 1.62
  head.add(mesh(new THREE.SphereGeometry(0.28, 16, 12), mat(C.skin), 0, 0.24, 0))
  const hair = mesh(new THREE.SphereGeometry(0.31, 16, 12), mat(C.plum), 0, 0.31, -0.06)
  hair.scale.set(1, 0.95, 1)
  head.add(hair, mesh(new THREE.SphereGeometry(0.16, 12, 8), mat(C.plum), 0, 0.46, -0.3))  // and a bun
  for (const side of [-1, 1]) head.add(box(0.06, 0.08, 0.04, mat(C.bg), side * 0.1, 0.26, 0.27))
  g.add(head)
  const ball = mesh(new THREE.SphereGeometry(ballR, 14, 10), mat(C.thread), -0.32, 1.12, 0.42)
  g.add(ball)
  const lamp = new THREE.Group()
  lamp.add(mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.24, 8), mat(C.cream, C.impact)))
  lamp.add(mesh(new THREE.ConeGeometry(0.15, 0.12, 8), mat(C.navy), 0, 0.18, 0), mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 8), mat(C.navy), 0, -0.13, 0))
  lamp.add(new THREE.PointLight(C.impact, 16, 9, 1.2))
  lamp.position.set(0.62, 2.05, 0.12)
  lamp.visible = false
  g.add(lamp)
  const raise = (up: number, swing = 0) => {  // the free arm, from her side (0) to over her head (1)
    arms[1].position.y = 1.32 + 0.3 * up
    arms[1].rotation.z = 0.25 + 2.35 * up + swing
  }
  const lantern = (on: boolean) => {
    lamp.visible = on
    raise(on ? 1 : 0)
  }
  const wave = (up: number, t: number) => raise(up, up * 0.35 * Math.sin(t * 9))
  return { group: g, head, ball, lantern, wave }
}

// The Minotaur: where a blast radius starts. Bulky, horned, a gold nose ring, glowing eyes, a labrys in hand.
export function minotaur() {
  const g = new THREE.Group()
  for (const side of [-1, 1]) {
    g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.45, 4, 10), mat(C.deep), side * 0.22, 0.42, 0))
    g.add(box(0.26, 0.14, 0.32, mat(C.bg), side * 0.22, 0.07, 0.04))
  }
  g.add(mesh(new THREE.CylinderGeometry(0.4, 0.46, 0.38, 16), mat(C.wine), 0, 0.88, 0))
  const belt = mesh(new THREE.TorusGeometry(0.41, 0.05, 6, 20), mat(C.impact), 0, 1.06, 0)
  belt.rotation.x = Math.PI / 2
  g.add(belt)
  const chest = mesh(new THREE.CapsuleGeometry(0.42, 0.42, 4, 14), mat(C.brown), 0, 1.45, 0)
  chest.scale.set(1.2, 1, 0.85)
  g.add(chest)
  for (const side of [-1, 1]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.15, 0.55, 4, 10), mat(C.brown), side * 0.66, 1.35, 0.05)
    arm.rotation.z = side * 0.25
    g.add(arm)
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(C.deep), side * 0.75, 0.95, 0.08))
  }
  const head = mesh(new THREE.SphereGeometry(0.32, 16, 12), mat(C.brown), 0, 2.12, 0.02)
  head.scale.set(1, 0.95, 1.05)
  g.add(head)
  const snout = mesh(new THREE.SphereGeometry(0.21, 14, 10), mat(C.terra), 0, 2.0, 0.27)
  snout.scale.set(1.15, 0.8, 0.9)
  g.add(snout)
  const ring = mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12), mat(C.impact, C.sunset), 0, 1.9, 0.44)
  g.add(ring)
  for (const side of [-1, 1]) {
    g.add(box(0.07, 0.06, 0.04, mat(C.wine, C.wine), side * 0.13, 2.18, 0.3))
    const horn = mesh(new THREE.ConeGeometry(0.075, 0.5, 8), mat(C.cream), side * 0.42, 2.36, 0)
    horn.rotation.z = -side * 0.95
    g.add(horn)
    const ear = mesh(new THREE.ConeGeometry(0.06, 0.18, 6), mat(C.terra), side * 0.33, 2.16, -0.05)
    ear.rotation.z = -side * 1.7
    g.add(ear)
  }
  // A giant labrys (the double axe of Minoan Crete), held upright in his right hand.
  const axe = new THREE.Group()
  axe.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.0, 8), mat(C.brown), 0, 1.5, 0))
  for (const y of [0.85, 1.05]) axe.add(mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.1, 8), mat(C.wine), 0, y, 0))
  const blade = new THREE.Shape()
  blade.moveTo(0.05, -0.2)
  blade.quadraticCurveTo(0.35, -0.25, 0.62, -0.5)
  blade.quadraticCurveTo(0.82, 0, 0.62, 0.5)
  blade.quadraticCurveTo(0.35, 0.25, 0.05, 0.2)
  blade.lineTo(0.05, -0.2)
  const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 0.06, bevelEnabled: false, curveSegments: 10 })
  bladeGeo.translate(0, 0, -0.03)
  const steel = new THREE.MeshLambertMaterial({ color: C.light, side: THREE.DoubleSide })
  for (const side of [-1, 1]) {
    const b = mesh(bladeGeo, steel, 0, 2.7, 0)
    b.scale.x = side
    axe.add(b)
  }
  axe.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.5, 10), mat(C.impact), 0, 2.7, 0))
  axe.add(mesh(new THREE.ConeGeometry(0.09, 0.25, 8), mat(C.light), 0, 3.1, 0))
  axe.position.set(0.6, 0.1, 0.12)  // the grip sits in his right fist, the head clears his horns
  axe.rotation.z = -0.22
  g.add(axe)
  return { group: g, axe }
}

// Daedalus: the builder. He raises the city while a repo is indexing. Robe, beard, wings he made, a blueprint.
export function daedalus() {
  const g = new THREE.Group()
  const robe = [[0, 0], [0.5, 0], [0.47, 0.3], [0.34, 1.0], [0.25, 1.3], [0, 1.34]].map(([x, y]) => new THREE.Vector2(x, y))
  g.add(mesh(new THREE.LatheGeometry(robe, 20), mat(C.teal)))
  const sash = mesh(new THREE.TorusGeometry(0.29, 0.05, 6, 20), mat(C.sand), 0, 1.08, 0)
  sash.rotation.x = Math.PI / 2
  g.add(sash)
  g.add(mesh(new THREE.CapsuleGeometry(0.21, 0.28, 4, 12), mat(C.teal), 0, 1.48, 0))
  for (const side of [-1, 1]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.08, 0.42, 4, 8), mat(C.teal), side * 0.28, 1.36, 0.14)
    arm.rotation.set(-0.9, 0, side * 0.15)
    g.add(arm)
  }
  const scroll = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.62, 10), mat(C.sand), 0, 1.2, 0.42)
  scroll.rotation.z = Math.PI / 2
  g.add(scroll)
  g.add(mesh(new THREE.SphereGeometry(0.26, 16, 12), mat(C.skin), 0, 1.95, 0))
  const fringe = mesh(new THREE.TorusGeometry(0.2, 0.07, 6, 16, Math.PI), mat(C.light), 0, 1.93, -0.06)
  fringe.rotation.set(0, 0, Math.PI)
  fringe.rotation.x = -0.2
  g.add(fringe)
  const beard = mesh(new THREE.ConeGeometry(0.14, 0.34, 10), mat(C.ink), 0, 1.7, 0.17)
  beard.rotation.x = Math.PI
  g.add(beard)
  for (const side of [-1, 1]) g.add(box(0.05, 0.06, 0.04, mat(C.bg), side * 0.09, 1.98, 0.24))
  // The wings he made: a curved wooden spar with a gold tip, 12 long primary feathers hanging from it (ink and cream,
  // longest at the tip), sand coverts over their roots; strapped across his chest, angled back and slightly out.
  const feather = (len: number, w: number) => {
    const sh = new THREE.Shape()
    sh.moveTo(-w * 0.35, 0)
    sh.quadraticCurveTo(w, -len * 0.35, 0.02, -len)
    sh.quadraticCurveTo(-w, -len * 0.45, -w * 0.35, 0)
    return new THREE.ShapeGeometry(sh, 6)
  }
  const fmat = (c: string) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })
  const wings: THREE.Group[] = []  // left, then right: the indexing stage flaps them
  for (const side of [-1, 1]) {
    const wing = new THREE.Group()
    const arc = (t: number) => new THREE.Vector3(side * (0.12 + 1.2 * t), 0.18 * Math.sin(Math.PI * Math.min(1, t * 1.1)) + 0.42 * t, 0)
    const spar = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(arc))
    wing.add(mesh(new THREE.TubeGeometry(spar, 24, 0.045, 6), mat(C.brown)))
    const tip = arc(1)
    wing.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(C.impact), tip.x, tip.y, tip.z))
    const n = 12
    for (let i = 0; i < n; i++) {
      const t = (i + 0.6) / n, p = arc(t)
      const prim = mesh(feather(0.6 + 0.65 * t, 0.24), fmat(i % 2 ? C.ink : C.cream), p.x, p.y, p.z - 0.01)
      prim.rotation.z = side * (0.15 + 0.55 * t)
      wing.add(prim)
      const cov = mesh(feather(0.38 + 0.12 * t, 0.22), fmat(C.sand), p.x, p.y + 0.02, p.z + 0.02)
      cov.rotation.z = side * (0.1 + 0.4 * t)
      wing.add(cov)
    }
    wing.position.set(0, 1.66, -0.24)
    wing.rotation.y = side * 0.35
    wing.rotation.x = -0.12
    g.add(wing)
    wings.push(wing)
    const strap = box(0.07, 0.62, 0.05, mat(C.brown), side * 0.1, 1.5, 0.19)  // leather straps over the chest
    strap.rotation.z = side * 0.55
    g.add(strap)
  }
  // A hammer on his belt: the builder's tool.
  const hammer = new THREE.Group()
  hammer.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6), mat(C.brown)))
  hammer.add(box(0.2, 0.09, 0.09, mat(C.light), 0, 0.21, 0))
  hammer.position.set(0.36, 0.95, 0.12)
  hammer.rotation.z = 0.25
  g.add(hammer)
  return { group: g, wings }
}

export function bird(s = 1) {
  const g = new THREE.Group()
  const wings = [-1, 1].map((side) => {
    const w = box(0.55 * s, 0.05, 0.16 * s, mat(C.bg), side * 0.25 * s, 0, 0)
    w.rotation.z = side * 0.45
    g.add(w)
    return w
  })
  g.add(mesh(new THREE.SphereGeometry(0.1 * s, 8, 6), mat(C.bg)))
  const tail = mesh(new THREE.ConeGeometry(0.06 * s, 0.22 * s, 4), mat(C.bg), 0, 0, -0.16 * s)
  tail.rotation.x = -Math.PI / 2
  g.add(tail)
  const flap = (t: number) => wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * (0.2 + 0.45 * Math.sin(t * 9)) })
  return { group: g, flap }
}

// Poles and planks around a keep that is still being built.
export function scaffold(h: number, r: number) {
  const g = new THREE.Group()
  for (let k = 0; k < 6; k++) {
    const [x, z] = around(r + 0.35, (k / 6) * Math.PI * 2)
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 5), mat(C.sand), x, h / 2, z))
  }
  for (let y = 0.8; y < h; y += 0.9) {
    const ring = mesh(new THREE.TorusGeometry(r + 0.35, 0.05, 4, 6), mat(C.brown), 0, y, 0)
    ring.rotation.x = Math.PI / 2
    g.add(ring)
  }
  return g
}
