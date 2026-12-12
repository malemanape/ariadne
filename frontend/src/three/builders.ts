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

export type Keep = {
  group: THREE.Group
  walls: THREE.MeshLambertMaterial  // recoloured by the thread and the blast radius
  windows: THREE.MeshLambertMaterial[]  // one per floor, lit when the thread reaches that floor or the file is hot
  flag: THREE.Mesh
  height: number
}

// A code file as a keep: a round tower, one floor per class (a band marks each), arched windows, a door,
// battlements and a cone roof; an entry point gets a spire instead.
// shortcut: ~40 meshes per keep, unmerged; fine for the ~300-file cap, merge geometries if big repos stutter.
export function keep({ floors, r = 1.0, floorH = 1.1, wall = C.mid, entry = false }: {
  floors: number; r?: number; floorH?: number; wall?: string; entry?: boolean
}): Keep {
  const g = new THREE.Group()
  const walls = own(wall)
  const windows: THREE.MeshLambertMaterial[] = []
  g.add(mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.45, 0.4, 24), mat(C.slate), 0, 0.2, 0))  // plinth
  let y = 0.4
  for (let f = 0; f < floors; f++) {
    g.add(mesh(new THREE.CylinderGeometry(r, r, floorH, 24), walls, 0, y + floorH / 2, 0))
    g.add(mesh(new THREE.CylinderGeometry(r + 0.1, r + 0.1, 0.14, 24), mat(C.light), 0, y + floorH, 0))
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
  g.add(mesh(new THREE.CylinderGeometry(r + 0.22, r + 0.1, 0.32, 24), mat(C.light), 0, y + 0.16, 0))  // parapet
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
    g.add(mesh(new THREE.ConeGeometry(r + 0.05, roofH, 24), mat(C.wine), 0, y + 0.32 + roofH / 2, 0))
    tip = y + 0.32 + roofH
    g.add(mesh(new THREE.SphereGeometry(0.11, 10, 8), mat(C.impact), 0, tip, 0))
  }
  g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 6), mat(C.brown), 0, tip + 0.5, 0))
  const flag = mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshLambertMaterial({ color: C.wine, side: THREE.DoubleSide }), 0.42, tip + 0.75, 0)
  g.add(flag)
  return { group: g, walls, windows, flag, height: tip }
}

// A folder's plaza: checkered stone tiles on a slab. (Islands replace it in 7.3.)
export function plaza(w: number, d: number) {
  const g = new THREE.Group()
  g.add(box(w + 0.4, 0.6, d + 0.4, mat(C.slate), 0, -0.4, 0))
  const cols = Math.max(1, Math.round(w / 2)), rows = Math.max(1, Math.round(d / 2))
  const tw = w / cols, td = d / rows
  for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
    g.add(box(tw * 0.96, 0.2, td * 0.96, mat((a + b) % 2 ? C.stone : C.mid), -w / 2 + tw * (a + 0.5), -0.1, -d / 2 + td * (b + 0.5)))
  }
  return g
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
