// Buildings cut open, ported from docs/design/pixel-smooth-scenes.html: the keep (code) and the library (docs).
// Every detail but the shelves stands for something in the code; room.ts decides what goes where and names it.
import * as THREE from 'three'
import { arch, around, box, FRONT, mat, mesh, own, plaque, type Section } from './builders'
import { ariadne } from './characters'
import { C } from './palette'
import { isPrivate, isSetup, type Room } from './room'

export type Interior = {
  group: THREE.Group
  desks: THREE.Mesh[]  // userData: { id, label }
  glass: THREE.MeshLambertMaterial  // the windows, showing the mood's sky
  height: number
  radius: number
  move: (t: number) => void  // beads run along the strings
  open: (u: number) => void  // the front walls swing open, 0 (shut) to 1 (gone)
  visit: (id: string | null) => void  // the desk the thread is at glows, with Ariadne beside it
}

const HUES = [C.teal, C.green, C.plum, C.blue, C.wine, C.navy]  // one per class: its banner and rug
const MAX_LAMPS = 8  // point lights are costly: tall buildings light every few floors

const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 5), m)

function rug(w: number, d: number, c: string) {
  const g = new THREE.Group()
  g.add(box(w, 0.04, d, mat(c), 0, 0.12, 0), box(w * 0.8, 0.045, d * 0.7, mat(C.cream), 0, 0.125, 0), box(w * 0.7, 0.05, d * 0.6, mat(c), 0, 0.13, 0))
  return g
}
function banner(c: string) {
  const g = new THREE.Group()
  g.add(box(0.7, 1.3, 0.05, mat(c)), box(0.8, 0.08, 0.08, mat(C.impact), 0, 0.68, 0), box(0.7, 0.12, 0.06, mat(C.impact), 0, -0.45, 0))
  return g
}
function skyWindow(glass: THREE.Material) {
  const w = arch(0.55, 0.75, glass)
  w.add(box(0.06, 1.0, 0.27, mat(C.brown), 0, 0.5, 0), box(0.6, 0.06, 0.27, mat(C.brown), 0, 0.5, 0))
  return w
}
function chest() {
  const g = new THREE.Group()
  g.add(box(0.42, 0.26, 0.28, mat(C.brown), 0, 0.13, 0), box(0.44, 0.05, 0.3, mat(C.impact), 0, 0.2, 0), box(0.08, 0.1, 0.04, mat(C.impact), 0, 0.14, 0.15))
  return g
}
// A floor name, ending at x so it grows away from the room instead of over its desks.
function sign(text: string) {
  const s = plaque(text, { size: 24, unit: 60, bg: C.ink, fg: C.bg })
  s.center.set(1, 0.5)
  return s
}
function scroll() {  // a docstring, rolled up
  const g = new THREE.Group()
  const roll = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 8), mat(C.cream))
  roll.rotation.z = Math.PI / 2
  g.add(roll, box(0.06, 0.15, 0.15, mat(C.wine)))
  return g
}
function tools() {  // a workbench's top: a hammer and an open box
  const g = new THREE.Group()
  g.add(box(0.34, 0.05, 0.05, mat(C.brown)), box(0.1, 0.1, 0.18, mat(C.light), 0.17, 0.03, 0), box(0.2, 0.14, 0.2, mat(C.teal), -0.32, 0.05, 0))
  return g
}
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, turn = 0) => {
  o.position.set(x, y, z)
  o.rotation.y = turn
  return o
}

function lampAt(f: number, floors: number, g: THREE.Group, x: number, y: number, z: number) {
  const every = Math.ceil(floors / MAX_LAMPS)
  if (f % every) return
  const light = new THREE.PointLight(C.impact, 12, 9 * every, 1.2)
  light.position.set(x, y, z)
  g.add(light)
}

// Desks and tables share this: what's clicked, its colours, and where Ariadne stands when the thread is there.
function visits(g: THREE.Group, desks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[], plain: string) {
  const guide = ariadne({ ballR: 0.13 }).group
  guide.scale.setScalar(0.8)
  guide.visible = false
  g.add(guide)
  return (id: string | null) => {
    guide.visible = false
    for (const d of desks) {
      const here = d.userData.id === id
      d.material.color.set(here ? C.thread : plain)
      d.material.emissive.set(here ? C.wine : '#000000')
      if (!here) continue
      const [x, y, z] = d.userData.stand as [number, number, number]
      guide.position.set(x, y, z)
      guide.rotation.y = Math.atan2(d.position.x - x, d.position.z - z)
      guide.visible = true
    }
  }
}

// Two front walls on hinges at [x, z], each turning its own way.
function doors(g: THREE.Group, panels: { wall: THREE.Mesh; hinge: [number, number]; turn: number }[]) {
  const hung = panels.map(({ wall, hinge: [x, z], turn }) => {
    const h = new THREE.Group()
    h.position.set(x, 0, z)
    wall.position.x -= x
    wall.position.z -= z
    h.add(wall)
    g.add(h)
    return { h, turn }
  })
  return (u: number) => {
    for (const { h, turn } of hung) {
      h.visible = u < 1
      h.rotation.y = turn * u
    }
  }
}

const IN_R = 4.2, IN_H = 2.0

// A keep: the back half stands, the front is gone. One floor per class, a desk per function around the wall.
export function keepInterior(sections: Section[], room: Room): Interior {
  const g = new THREE.Group()
  const desks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = []
  const tops = new Map<string, THREE.Vector3>()
  const glass = own(C.sunset, C.thread)
  const back = FRONT + Math.PI / 2
  const wallMat = new THREE.MeshLambertMaterial({ color: C.mid, side: THREE.DoubleSide })
  sections.forEach((s, f) => {
    const y = f * IN_H, hue = s.class ? HUES[f % HUES.length] : C.slate
    lampAt(f, sections.length, g, -1, y + 1.4, -1)
    g.add(mesh(new THREE.CylinderGeometry(IN_R, IN_R, 0.2, 40, 1, false, back - 0.2, Math.PI + 0.4), mat(f % 2 ? C.sand : C.terra), 0, y, 0))
    g.add(mesh(new THREE.CylinderGeometry(IN_R, IN_R, IN_H, 40, 1, true, back, Math.PI), wallMat, 0, y + IN_H / 2, 0))
    const [bx, bz] = around(IN_R - 0.08, back + Math.PI / 2)
    g.add(at(rug(2.4, 1.4, hue), -1.5, y, -1.5, Math.PI / 4), at(banner(hue), bx, y + 1.25, bz, back + Math.PI * 1.5))
    for (const t of [0.18, 0.82]) {
      const a = back + t * Math.PI, [x, z] = around(IN_R - 0.05, a)
      g.add(at(skyWindow(glass), x, y + 0.8, z, a + Math.PI))
    }
    if (s.class && room.scrolls.has(s.class.id)) g.add(at(scroll(), -0.6, y + 0.2, -2.2, Math.PI / 4))  // on the class's rug
    if (s.class && room.brass.has(s.class.id)) g.add(at(box(0.7, 0.22, 0.06, mat(C.impact, C.sunset)), bx, y + 0.42, bz, back + Math.PI * 1.5))  // under its banner
    const [lx, lz] = around(IN_R + 0.6, back + Math.PI + 0.25)
    g.add(at(sign(s.class ? `class ${s.class.name}` : 'top-level functions'), lx, y + 1.0, lz))

    const n = s.functions.length, k = Math.min(1, 10 / n)  // a crowded class gets smaller desks
    s.functions.forEach((fn, i) => {
      const a = back + ((i + 0.5) / n) * Math.PI
      const [x, z] = around(IN_R - 1.0, a), [cx, cz] = around(IN_R - 1.7, a), [ax, az] = around(IN_R - 2.1, a + 0.15)
      const desk = new THREE.Mesh(new THREE.BoxGeometry(0.9 * k, 0.5, 0.5), own(C.brown))
      desk.castShadow = desk.receiveShadow = true
      at(desk, x, y + 0.35, z, a)
      desk.userData = { id: fn.id, label: `${s.class ? `${s.class.name}.` : ''}${fn.name}()`, stand: [ax, y + 0.1, az] }
      desks.push(desk)
      tops.set(fn.id, new THREE.Vector3(x, y + 0.62, z))
      g.add(desk, mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(C.impact, C.impact), x, y + 0.75, z))
      g.add(box(0.35 * k, 0.4, 0.35 * k, mat(C.plum), cx, y + 0.3, cz))  // chair
      // Small details stand on the desk, or on its front: worked out around the desk, then turned with it.
      const extras = at(new THREE.Group(), x, y + 0.6, z, a + Math.PI)
      extras.scale.x = k
      if (isSetup(fn.name)) extras.add(box(1.05, 0.08, 0.62, mat(C.sand)), at(tools(), 0.1, 0.08, 0.05))
      if (room.scrolls.has(fn.id)) extras.add(at(scroll(), -0.28, 0.12, 0.2))
      if (room.brass.has(fn.id)) extras.add(box(0.4, 0.16, 0.04, mat(C.impact, C.sunset), 0.22, -0.2, 0.27))
      g.add(extras)
      if (isPrivate(fn.name)) {  // a curtain drawn half across, on its rail's pole
        const [qx, qz] = around(IN_R - 2.0, a + 0.12 * k), [px, pz] = around(IN_R - 2.0, a + 0.3 * k)
        g.add(at(box(0.75 * k, 1.4, 0.05, mat(C.wine)), qx, y + 0.8, qz, a))
        g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5), mat(C.brown), px, y + 0.85, pz))
      }
      if (i > 0 && n <= 10) {  // a low partition between neighbours
        const pa = back + (i / n) * Math.PI, [px, pz] = around(IN_R - 0.8, pa)
        g.add(at(box(0.08, IN_H * 0.5, 1.4, mat(C.light)), px, y + IN_H * 0.25, pz, pa))
      }
    })
  })
  // Inheritance: gold stairs from the parent's floor to each child's, taking turns on the left and right side.
  room.stairs.forEach(({ from, to }, i) => {
    const side = i % 2 ? -1 : 1, inset = 0.25 + (Math.floor(i / 2) % 4) * 0.3
    const a0 = side > 0 ? back + inset : back + Math.PI - inset
    const steps = 9 * Math.abs(to - from)
    for (let k = 0; k < steps; k++) {
      const t = k / steps, a = a0 + side * 0.35 * t, [x, z] = around(IN_R - 2.2 + t * 0.5, a)
      g.add(at(box(0.7, 0.12, 0.32, mat(C.impact)), x, (from + t * (to - from)) * IN_H + 0.15, z, a))
    }
  })
  // Calls: white strings between desks, over the partitions and through the floors.
  // Beads run from caller to callee and grow on the way, so a still frame shows the direction too.
  const string = own(C.ink, C.light), BEADS = 3
  const beads: { m: THREE.Mesh; curve: THREE.Curve<THREE.Vector3>; at: number }[] = []
  for (const [p, q] of room.strings) {
    const A = tops.get(p)!, B = tops.get(q)!, mid = A.clone().lerp(B, 0.5)
    mid.y = Math.max(A.y, B.y) + (A.y === B.y ? 0.55 : 0.2)
    g.add(tube([A, mid, B], 0.05, string))
    const curve = new THREE.CatmullRomCurve3([A, mid, B])
    for (let i = 0; i < BEADS; i++) {
      const m = mesh(new THREE.SphereGeometry(0.12, 8, 6), mat(C.impact, C.sunset))
      beads.push({ m, curve, at: (i + 0.5) / BEADS })
      g.add(m)
    }
  }
  const move = (t: number) => {
    for (const b of beads) {
      const u = (b.at + t * 0.25) % 1
      b.m.position.copy(b.curve.getPoint(u))
      b.m.scale.setScalar(0.4 + u * 0.8)
    }
  }
  move(0)
  const H = sections.length * IN_H
  const front = (start: number) => mesh(new THREE.CylinderGeometry(IN_R, IN_R, H, 20, 1, true, start, Math.PI / 2), wallMat, 0, H / 2, 0)
  const open = doors(g, [
    { wall: front(back + Math.PI), hinge: around(IN_R, back + Math.PI), turn: -2 },
    { wall: front(back + Math.PI * 1.5), hinge: around(IN_R, back), turn: 2 },
  ])
  return { group: g, desks, glass, height: H, radius: IN_R, open, move, visit: visits(g, desks, C.brown) }
}

const W = 9, D = 6, LIB_H = 2.4
const BOOKS = [C.wine, C.teal, C.blue, C.plum, C.thread, C.green, C.navy, C.terra].map((c) => new THREE.Color(c))

// A library: two walls of a hall. One floor per top heading, a table per section, shelves as decoration.
export function libraryInterior(sections: Section[], room: Room): Interior {
  const g = new THREE.Group()
  const desks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = []
  const glass = own(C.sunset, C.thread)
  const wallMat = new THREE.MeshLambertMaterial({ color: C.sand, side: THREE.DoubleSide })
  const m4 = new THREE.Matrix4()
  sections.forEach((s, f) => {
    const y = f * LIB_H, hue = HUES[f % HUES.length], left = -W / 2
    lampAt(f, sections.length, g, 0, y + 1.6, 0.5)
    g.add(box(W, 0.2, D, mat(f % 2 ? C.terra : C.brown), 0, y, 0))
    g.add(mesh(new THREE.PlaneGeometry(W, LIB_H), wallMat, 0, y + LIB_H / 2, -D / 2))
    g.add(at(mesh(new THREE.PlaneGeometry(D, LIB_H), wallMat), left, y + LIB_H / 2, 0, Math.PI / 2))
    const books = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.36, 0.3), own('#ffffff'), 75)
    for (let shelf = 0, b = 0; shelf < 5; shelf++) {
      const x = left + 2.2 + shelf * 1.45
      g.add(box(1.3, 1.6, 0.4, mat(C.brown), x, y + 0.95, -D / 2 + 0.25))
      for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++, b++) {
        books.setMatrixAt(b, m4.makeTranslation(x - 0.48 + i * 0.24, y + 0.45 + row * 0.5, -D / 2 + 0.33))
        books.setColorAt(b, BOOKS[(shelf * 7 + row * 3 + i + f) % BOOKS.length])
      }
    }
    g.add(books, at(banner(hue), left + 0.85, y + 1.35, -D / 2 + 0.05), at(rug(W - 2.5, 1.8, hue), 0.3, y, 0.6))
    g.add(at(skyWindow(glass), left + 0.05, y + 0.9, -1.6, Math.PI / 2))
    if (room.doors.has(f)) {
      g.add(at(arch(0.9, 1.3, mat(C.bg)), left + 0.05, y + 0.1, 1.6, Math.PI / 2), box(0.1, 1.7, 1.2, mat(C.thread, C.wine), left + 0.02, y + 0.95, 1.6))
    }
    if (room.paintings.has(f)) {  // a framed landscape: sky, grass, sun
      g.add(box(0.08, 0.85, 1.1, mat(C.impact), left + 0.06, y + 1.35, 0), box(0.09, 0.7, 0.95, mat(C.sky), left + 0.07, y + 1.35, 0))
      g.add(box(0.1, 0.25, 0.95, mat(C.green), left + 0.08, y + 1.1, 0), mesh(new THREE.SphereGeometry(0.12, 8, 6), mat(C.cream, C.impact), left + 0.1, y + 1.55, 0.25))
    }
    g.add(at(sign(s.class ? `# ${s.class.name}` : 'before any heading'), left - 0.2, y + 1.9, D / 2 + 0.2))
    // The heading's own text may hold code too: that chest stands on the rug's corner.
    if (s.class && room.chests.has(s.class.id)) g.add(at(chest(), W / 2 - 0.7, y + 0.1, -D / 2 + 1))

    const n = s.functions.length, cols = Math.max(3, Math.ceil(Math.sqrt(n * 2))), rows = Math.ceil(n / cols)
    const dx = 7 / cols, dz = 4 / Math.max(1, rows), k = Math.min(1, dx / 1.8, dz / 1.5)
    s.functions.forEach((sec, i) => {
      const x = left + 1.9 + dx * ((i % cols) + 0.15), z = rows === 1 ? 0.5 : -1.2 + dz * (Math.floor(i / cols) + 0.3)
      const table = new THREE.Group()
      table.scale.setScalar(k)
      at(table, x, y + 0.1, z)
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.4 * k, 0.45 * k, 0.8 * k), own(C.sand))
      top.castShadow = top.receiveShadow = true
      at(top, x, y + 0.1 + 0.23 * k, z)
      top.userData = { id: sec.id, label: sec.name, stand: [x + 1.0 * k, y + 0.1, z + 0.9 * k] }
      desks.push(top)
      table.add(box(1.4, 0.25, 0.3, mat(C.plum), 0, 0.12, 0.75), mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(C.impact, C.impact), 0.5, 0.65, -0.2))
      if (room.chests.has(sec.id)) table.add(at(chest(), -0.3, 0.46, 0))
      else table.add(box(0.5, 0.05, 0.35, mat(C.cream), 0.1, 0.49, 0.1))  // an open book
      g.add(table, top)
    })
  })
  const H = sections.length * LIB_H
  const open = doors(g, [
    { wall: mesh(new THREE.PlaneGeometry(W, H), wallMat, 0, H / 2, D / 2), hinge: [-W / 2, D / 2], turn: -2 },
    { wall: at(mesh(new THREE.PlaneGeometry(D, H), wallMat), W / 2, H / 2, 0, Math.PI / 2), hinge: [W / 2, -D / 2], turn: 2 },
  ])
  return { group: g, desks, glass, height: H, radius: 5.4, open, move: () => {}, visit: visits(g, desks, C.sand) }
}
