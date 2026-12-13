// Buildings seen from inside, ported from docs/design/pixel-smooth-scenes.html: the keep (code) and the library (docs).
// Each is built to the size of its own outside (builders.ts), so when the walls fade the floors are already in place.
// Every detail but the shelves stands for something in the code; room.ts decides what goes where and names it.
import * as THREE from 'three'
import { arch, around, BASE, box, FRONT, KEEP_FLOOR, KEEP_R, LIBRARY, mat, mesh, own, type Section } from './builders'
import { ariadne } from './characters'
import { C } from './palette'
import { desksFor, isPrivate, isSetup, MAX_FLOORS, radiusFor, ROOM_R, type Room } from './room'

type Desk = THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>  // userData: { id, floor, name, label (with its class) }
export type Floor = {
  group: THREE.Group
  name: string
  sign: THREE.Vector3  // where its name goes: the room's left edge, in the interior's own units
}
export type Interior = {
  group: THREE.Group
  floors: Floor[]
  between: THREE.Group  // what joins the floors: stairs
  desks: Desk[]
  glass: THREE.MeshLambertMaterial  // the windows, showing the mood's sky
  base: number; floorH: number; height: number; radius: number  // in the city's units
  scale: number  // the city's units per interior unit
  crowded: boolean  // its floors hide one another: show one at a time
  move: (t: number) => void  // beads run along the strings
  visit: (id: string | null) => void  // the desk the thread is at glows, with Ariadne beside it
  mark: (hover: string | null, selected: string | null) => void  // light up the desk under the pointer, and the open one
  strings: (shown: (from: string, to: string) => boolean) => void  // which calls to draw
}

const HUES = [C.teal, C.green, C.plum, C.blue, C.wine, C.navy]  // one per class: its banner and rug
const MAX_LAMPS = 8  // point lights are costly: tall buildings light every few floors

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

function lampAt(f: number, floors: number, g: THREE.Group, scale: number, x: number, y: number, z: number) {
  const every = Math.ceil(floors / MAX_LAMPS)
  if (f % every) return
  const light = new THREE.PointLight(C.impact, 12 * scale ** 1.2, 9 * every * scale, 1.2)  // light doesn't scale with the group
  light.position.set(x, y, z)
  g.add(light)
}

// Desks and tables share this: which colour each is, and where Ariadne stands when the thread is there.
function states(g: THREE.Group, desks: Desk[], plain: string) {
  const guide = ariadne({ ballR: 0.13 }).group
  guide.scale.setScalar(0.8)
  guide.visible = false
  g.add(guide)
  let visited: string | null = null, hovered: string | null = null, selected: string | null = null
  const paint = () => {
    guide.visible = false
    for (const d of desks) {
      const { id } = d.userData, here = id === visited
      d.material.color.set(id === hovered ? C.cream : here ? C.thread : id === selected ? C.glow : plain)
      d.material.emissive.set(id === hovered ? C.sand : here ? C.wine : id === selected ? C.teal : '#000000')
      if (!here) continue
      const [x, y, z] = d.userData.stand as [number, number, number]
      guide.position.set(x, y, z)
      guide.rotation.y = Math.atan2(d.position.x - x, d.position.z - z)
      guide.visible = true
    }
  }
  return {
    visit: (id: string | null) => { visited = id; paint() },
    mark: (hover: string | null, sel: string | null) => { hovered = hover; selected = sel; paint() },
  }
}

// How high floors are, in interior units. Outside a building stops growing at MAX_FLOORS, so a taller one gets lower
// floors; `squash` fits furniture made for 2 units under them.
function storeys(n: number, usual: number) {
  const h = Math.max(1.25, (usual * Math.min(n, MAX_FLOORS)) / n)
  return { h, squash: Math.min(1, h / 2) }
}

const KEEP_SCALE = KEEP_R / ROOM_R
// The city's radius for a code file's keep: wider where a floor is crowded.
export const keepRadius = (sections: Section[]) => radiusFor(sections.map((s) => s.functions.length)) * KEEP_SCALE

// A keep: the back half of its wall and floors, open to the camera. One floor per class, a desk per function around the
// wall, in rings where there are many.
export function keepInterior(sections: Section[], room: Room): Interior {
  const R = radiusFor(sections.map((s) => s.functions.length))
  const { h: H, squash } = storeys(sections.length, KEEP_FLOOR / KEEP_SCALE)
  const group = new THREE.Group(), g = new THREE.Group(), between = new THREE.Group()
  g.scale.setScalar(KEEP_SCALE * 0.98)  // just inside its own walls
  g.position.y = BASE
  group.add(g)
  const desks: Desk[] = []
  const tops = new Map<string, THREE.Vector3>()
  const glass = own(C.sunset, C.thread)
  const back = FRONT + Math.PI / 2
  const wallMat = new THREE.MeshLambertMaterial({ color: C.mid, side: THREE.DoubleSide })
  const floors = sections.map((s, f): Floor => {
    const floor = new THREE.Group(), hue = s.class ? HUES[f % HUES.length] : C.slate, wallH = H / squash
    floor.position.y = f * H
    floor.scale.y = squash
    floor.userData.floor = f
    g.add(floor)
    lampAt(f, sections.length, floor, KEEP_SCALE, -1, 1.4, -1)
    floor.add(mesh(new THREE.CylinderGeometry(R, R, 0.2, 40, 1, false, back - 0.2, Math.PI + 0.4), mat(f % 2 ? C.sand : C.terra)))
    floor.add(mesh(new THREE.CylinderGeometry(R, R, wallH, 40, 1, true, back, Math.PI), wallMat, 0, wallH / 2, 0))
    const [bx, bz] = around(R - 0.08, back + Math.PI / 2)
    floor.add(at(rug(2.4, 1.4, hue), -1.5, 0, -1.5, Math.PI / 4), at(banner(hue), bx, 1.25, bz, back + Math.PI * 1.5))
    for (const t of [0.18, 0.82]) {
      const a = back + t * Math.PI, [x, z] = around(R - 0.05, a)
      floor.add(at(skyWindow(glass), x, 0.8, z, a + Math.PI))
    }
    if (s.class && room.scrolls.has(s.class.id)) floor.add(at(scroll(), -0.6, 0.2, -2.2, Math.PI / 4))  // on the class's rug
    if (s.class && room.brass.has(s.class.id)) floor.add(at(box(0.7, 0.22, 0.06, mat(C.impact, C.sunset)), bx, 0.42, bz, back + Math.PI * 1.5))  // under its banner

    const n = s.functions.length, { spots, size: k } = desksFor(n, R)
    s.functions.forEach((fn, i) => {
      const { r, t } = spots[i], a = back + t * Math.PI
      const [x, z] = around(r, a), [cx, cz] = around(r - 0.7, a), [ax, az] = around(r - 1.1, a + 0.15)
      const desk = new THREE.Mesh(new THREE.BoxGeometry(0.9 * k, 0.5, 0.5), own(C.brown))
      desk.castShadow = desk.receiveShadow = true
      at(desk, x, 0.35, z, a)
      desk.userData = { id: fn.id, floor: f, name: `${fn.name}()`, label: `${s.class ? `${s.class.name}.` : ''}${fn.name}()`, stand: [ax, f * H + 0.1, az] }
      desks.push(desk)
      tops.set(fn.id, new THREE.Vector3(x, f * H + 0.62 * squash, z))
      floor.add(desk, mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(C.impact, C.impact), x, 0.75, z))
      floor.add(box(0.35 * k, 0.4, 0.35 * k, mat(C.plum), cx, 0.3, cz))  // chair
      // Small details stand on the desk, or on its front: worked out around the desk, then turned with it.
      const extras = at(new THREE.Group(), x, 0.6, z, a + Math.PI)
      extras.scale.x = k
      if (isSetup(fn.name)) extras.add(box(1.05, 0.08, 0.62, mat(C.sand)), at(tools(), 0.1, 0.08, 0.05))
      if (room.scrolls.has(fn.id)) extras.add(at(scroll(), -0.28, 0.12, 0.2))
      if (room.brass.has(fn.id)) extras.add(box(0.4, 0.16, 0.04, mat(C.impact, C.sunset), 0.22, -0.2, 0.27))
      floor.add(extras)
      if (isPrivate(fn.name)) {  // a curtain drawn half across, on its rail's pole
        const [qx, qz] = around(r - 1, a + 0.12 * k), [px, pz] = around(r - 1, a + 0.3 * k)
        floor.add(at(box(0.75 * k, 1.4, 0.05, mat(C.wine)), qx, 0.8, qz, a))
        floor.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5), mat(C.brown), px, 0.85, pz))
      }
      if (i > 0 && n <= 8) {  // a low partition between neighbours
        const pa = back + (i / n) * Math.PI, [px, pz] = around(R - 0.8, pa)
        floor.add(at(box(0.08, 1, 1.4, mat(C.light)), px, 0.5, pz, pa))
      }
    })
    const [lx, lz] = around(R, back + Math.PI)
    return { group: floor, name: s.class ? `class ${s.class.name}` : 'top-level functions', sign: new THREE.Vector3(lx, f * H + H / 2, lz) }
  })
  // Inheritance: gold stairs from the parent's floor to each child's, taking turns on the left and right side.
  room.stairs.forEach(({ from, to }, i) => {
    const side = i % 2 ? -1 : 1, inset = 0.25 + (Math.floor(i / 2) % 4) * 0.3
    const a0 = side > 0 ? back + inset : back + Math.PI - inset
    const steps = 9 * Math.abs(to - from)
    for (let k = 0; k < steps; k++) {
      const t = k / steps, a = a0 + side * 0.35 * t, [x, z] = around(R - 2.2 + t * 0.5, a)
      between.add(at(box(0.7, 0.12, 0.32, mat(C.impact)), x, (from + t * (to - from)) * H + 0.15, z, a))
    }
  })
  // Calls: thin white strings between desks, over the partitions and through the floors; a bead runs from caller to
  // callee. See-through materials skip the depth buffer, so the pixel pass doesn't outline them black.
  const thin = (m: THREE.MeshLambertMaterial) => Object.assign(m, { transparent: true, depthWrite: false })
  const line = thin(own(C.ink, C.light)), pearl = thin(own(C.impact, C.sunset))
  const wires = room.strings.map(([from, to]) => {
    const A = tops.get(from)!, B = tops.get(to)!, mid = A.clone().lerp(B, 0.5)
    mid.y = Math.max(A.y, B.y) + (A.y === B.y ? 0.55 : 0.2)
    const curve = new THREE.CatmullRomCurve3([A, mid, B]), wire = new THREE.Group()
    const bead = new THREE.Mesh(new THREE.SphereGeometry(STRING * 2, 8, 6), pearl)
    wire.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, STRING, 5), line), bead)
    g.add(wire)
    return { from, to, wire, bead, curve }
  })
  const move = (t: number) => {
    for (const w of wires) if (w.wire.visible) w.bead.position.copy(w.curve.getPoint((0.75 + t * 0.12) % 1))  // a still one sits near the callee
  }
  move(0)
  g.add(between)
  return {
    group, floors, between, desks, glass, move, ...states(g, desks, C.brown),
    base: BASE, floorH: H * KEEP_SCALE, height: sections.length * H * KEEP_SCALE, radius: R * KEEP_SCALE, scale: KEEP_SCALE,
    crowded: sections.length > 1 && (R > ROOM_R + 1 || squash < 1),
    strings: (shown) => { for (const w of wires) w.wire.visible = shown(w.from, w.to) },
  }
}
const STRING = 0.02  // a string's radius; its bead is twice as wide

const LIB_SCALE = 0.3, W = LIBRARY.w / LIB_SCALE, D = LIBRARY.d / LIB_SCALE
const BOOKS = [C.wine, C.teal, C.blue, C.plum, C.thread, C.green, C.navy, C.terra].map((c) => new THREE.Color(c))

// A library: two walls of a hall. One floor per top heading, a table per section, shelves as decoration.
export function libraryInterior(sections: Section[], room: Room): Interior {
  const { h: H, squash } = storeys(sections.length, LIBRARY.floor / LIB_SCALE)
  const group = new THREE.Group(), all = new THREE.Group()
  all.scale.setScalar(LIB_SCALE * 0.98)  // just inside its own walls
  all.position.y = 0.3
  group.add(all)
  const desks: Desk[] = []
  const glass = own(C.sunset, C.thread)
  const wallMat = new THREE.MeshLambertMaterial({ color: C.sand, side: THREE.DoubleSide })
  const m4 = new THREE.Matrix4()
  const floors = sections.map((s, f): Floor => {
    const g = new THREE.Group(), hue = HUES[f % HUES.length], left = -W / 2, wallH = H / squash
    g.position.y = f * H
    g.scale.y = squash
    g.userData.floor = f
    all.add(g)
    lampAt(f, sections.length, g, LIB_SCALE, 0, 1.6, 0.5)
    g.add(box(W, 0.2, D, mat(f % 2 ? C.terra : C.brown), 0, 0, 0))
    g.add(mesh(new THREE.PlaneGeometry(W, wallH), wallMat, 0, wallH / 2, -D / 2))
    g.add(at(mesh(new THREE.PlaneGeometry(D, wallH), wallMat), left, wallH / 2, 0, Math.PI / 2))
    const books = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.36, 0.3), own('#ffffff'), 75)
    for (let shelf = 0, b = 0; shelf < 5; shelf++) {
      const x = left + 2.2 + shelf * 1.45
      g.add(box(1.3, 1.6, 0.4, mat(C.brown), x, 0.95, -D / 2 + 0.25))
      for (let row = 0; row < 3; row++) for (let i = 0; i < 5; i++, b++) {
        books.setMatrixAt(b, m4.makeTranslation(x - 0.48 + i * 0.24, 0.45 + row * 0.5, -D / 2 + 0.33))
        books.setColorAt(b, BOOKS[(shelf * 7 + row * 3 + i + f) % BOOKS.length])
      }
    }
    g.add(books, at(banner(hue), left + 0.85, 1.35, -D / 2 + 0.05), at(rug(W - 2.5, 1.8, hue), 0.3, 0, 0.6))
    g.add(at(skyWindow(glass), left + 0.05, 0.9, -1.6, Math.PI / 2))
    if (room.doors.has(f)) {
      g.add(at(arch(0.9, 1.3, mat(C.bg)), left + 0.05, 0.1, 1.6, Math.PI / 2), box(0.1, 1.7, 1.2, mat(C.thread, C.wine), left + 0.02, 0.95, 1.6))
    }
    if (room.paintings.has(f)) {  // a framed landscape: sky, grass, sun
      g.add(box(0.08, 0.85, 1.1, mat(C.impact), left + 0.06, 1.35, 0), box(0.09, 0.7, 0.95, mat(C.sky), left + 0.07, 1.35, 0))
      g.add(box(0.1, 0.25, 0.95, mat(C.green), left + 0.08, 1.1, 0), mesh(new THREE.SphereGeometry(0.12, 8, 6), mat(C.cream, C.impact), left + 0.1, 1.55, 0.25))
    }
    // The heading's own text may hold code too: that chest stands on the rug's corner.
    if (s.class && room.chests.has(s.class.id)) g.add(at(chest(), W / 2 - 0.7, 0.1, -D / 2 + 1))

    const n = s.functions.length, cols = Math.max(3, Math.ceil(Math.sqrt(n * 2))), rows = Math.ceil(n / cols)
    const dx = 7 / cols, dz = 4 / Math.max(1, rows), k = Math.min(1, dx / 1.8, dz / 1.5)
    s.functions.forEach((sec, i) => {
      const x = left + 1.9 + dx * ((i % cols) + 0.15), z = rows === 1 ? 0.5 : -1.2 + dz * (Math.floor(i / cols) + 0.3)
      const table = new THREE.Group()
      table.scale.setScalar(k)
      at(table, x, 0.1, z)
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.4 * k, 0.45 * k, 0.8 * k), own(C.sand))
      top.castShadow = top.receiveShadow = true
      at(top, x, 0.1 + 0.23 * k, z)
      top.userData = { id: sec.id, floor: f, name: sec.name, label: sec.name, stand: [x + 1.0 * k, f * H + 0.1, z + 0.9 * k] }
      desks.push(top)
      table.add(box(1.4, 0.25, 0.3, mat(C.plum), 0, 0.12, 0.75), mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(C.impact, C.impact), 0.5, 0.65, -0.2))
      if (room.chests.has(sec.id)) table.add(at(chest(), -0.3, 0.46, 0))
      else table.add(box(0.5, 0.05, 0.35, mat(C.cream), 0.1, 0.49, 0.1))  // an open book
      g.add(table, top)
    })
    return { group: g, name: s.class ? s.class.name : 'before any heading', sign: new THREE.Vector3(left, f * H + H / 2, D / 2) }
  })
  return {
    group, floors, between: new THREE.Group(), desks, glass, move: () => {}, strings: () => {}, ...states(all, desks, C.sand),
    base: 0.3, floorH: H * LIB_SCALE, height: sections.length * H * LIB_SCALE, radius: Math.hypot(W, D) / 2 * LIB_SCALE, scale: LIB_SCALE,
    crowded: sections.length > 1,  // its floors are whole, so each hides the one below
  }
}
