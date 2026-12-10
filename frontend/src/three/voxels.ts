// Voxel building blocks for the pixel-art 3D view: keeps (files), platforms (folders), rooms (functions)
// and Ariadne herself. Pure three.js, no React. Palette: Sweetie 16, plus one skin tone.
import * as THREE from 'three'

export const C = {
  bg: '#1a1c2c', slate: '#333c57', stone: '#566c86', light: '#94b0c2', blue: '#3b5dc9', navy: '#29366f',
  thread: '#ef7d57', impact: '#ffcd75', ink: '#f4f4f4', glow: '#73eff7', wine: '#b13e53', plum: '#5d275d',
  lime: '#a7f070', teal: '#257179', sky: '#41a6f6', skin: '#e8b796',
} as const

let bands: THREE.DataTexture | null = null
// Toon shading in 3 hard bands: flat faces, stepped light, no gradients.
export function toon(color: string) {
  if (!bands) {
    bands = new THREE.DataTexture(new Uint8Array([60, 150, 255]), 3, 1, THREE.RedFormat)
    bands.minFilter = bands.magFilter = THREE.NearestFilter
    bands.needsUpdate = true
  }
  return new THREE.MeshToonMaterial({ color, gradientMap: bands })
}
export const flat = (color: string) => new THREE.MeshBasicMaterial({ color })  // unlit: windows, lamps, flames
const EDGE = new THREE.LineBasicMaterial({ color: '#000000' })

export function block(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0, outlined = false) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  m.position.set(x, y, z)
  if (outlined) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), EDGE))
  return m
}

// A text plaque (canvas texture, nearest filtering, so it pixelates with the scene).
export function plaque(text: string, size = 28, unit = 56, bg: string = C.navy) {
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  ctx.font = `bold ${size}px monospace`
  c.width = Math.ceil(ctx.measureText(text).width) + 24
  c.height = Math.round(size * 1.6)
  ctx.font = `bold ${size}px monospace`
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 4
  ctx.strokeRect(2, 2, c.width - 4, c.height - 4)
  ctx.fillStyle = C.ink
  ctx.fillText(text, 12, Math.round(size * 1.1))
  const tex = new THREE.CanvasTexture(c)
  tex.magFilter = tex.minFilter = THREE.NearestFilter
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex }))
  s.scale.set(c.width / unit, c.height / unit, 1)
  return s
}

export const FLOOR_H = 0.9
export const MAX_FLOORS = 7
const KEEP_W = 1.6

export type Keep = { group: THREE.Group; body: THREE.MeshToonMaterial; flag: THREE.Mesh; windows: THREE.Mesh[]; height: number }

// A file as a keep: one floor per class (the ground floor holds top-level functions), windows on every floor,
// a door, battlements (or a spire for an entry point) and a banner.
export function buildKeep(floors: number, color: string, entry: boolean): Keep {
  const g = new THREE.Group()
  const body = toon(color)
  const trim = toon(C.stone)
  const n = Math.min(MAX_FLOORS, Math.max(1, floors))
  const top = 0.3 + n * FLOOR_H
  const windows: THREE.Mesh[] = []
  g.add(block(2.1, 0.3, 2.1, trim, 0, 0.15, 0, true))  // plinth
  for (let f = 0; f < n; f++) {
    const y = 0.3 + f * FLOOR_H
    g.add(block(KEEP_W, FLOOR_H, KEEP_W, body, 0, y + FLOOR_H / 2, 0, true))
    g.add(block(1.74, 0.1, 1.74, trim, 0, y + FLOOR_H - 0.05, 0))  // floor band
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      for (const off of [-0.38, 0.38]) {
        if (f === 0 && nz === 1) continue  // the door goes here
        const w = block(nx ? 0.06 : 0.26, 0.36, nz ? 0.06 : 0.26, flat(C.bg), nx * 0.81 + (nz ? off : 0), y + 0.45, nz * 0.81 + (nx ? off : 0))
        windows.push(w)
        g.add(w)
      }
    }
  }
  g.add(block(0.5, 0.62, 0.08, flat(C.bg), 0, 0.61, 0.82))  // door
  g.add(block(0.62, 0.08, 0.1, trim, 0, 0.96, 0.82))  // lintel
  if (entry) {
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.6, 4), toon(C.wine))
    spire.rotation.y = Math.PI / 4
    spire.position.y = top + 0.8
    g.add(spire)
  } else {
    g.add(block(1.9, 0.16, 1.9, trim, 0, top + 0.08, 0, true))  // roof
    for (const x of [-0.75, 0, 0.75]) for (const z of [-0.75, 0, 0.75]) {
      if (x || z) g.add(block(0.38, 0.34, 0.38, trim, x, top + 0.33, z, true))  // merlons
    }
  }
  g.add(block(0.07, 1.3, 0.07, toon(C.slate), 0.75, top + 0.65, -0.75))  // flag pole
  const flag = block(0.6, 0.34, 0.05, toon(C.wine), 1.08, top + 1.1, -0.75)
  g.add(flag)
  return { group: g, body, flag, windows, height: top }
}

// Light a share (0..1) of a keep's windows: recent commits make a file glow.
export function lightWindows(keep: Keep, share: number) {
  const lit = Math.round(share * keep.windows.length)
  keep.windows.forEach((w, i) => (w.material as THREE.MeshBasicMaterial).color.set(i < lit ? C.glow : C.bg))
}

// A folder as a checkered stone platform with torches at the corners.
export function buildPlatform(w: number, d: number) {
  const g = new THREE.Group()
  const torches: THREE.Mesh[] = []
  g.add(block(w + 0.4, 0.5, d + 0.4, toon(C.slate), 0, -0.35, 0, true))
  const cols = Math.max(1, Math.round(w)), rows = Math.max(1, Math.round(d))
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.94, 0.1, 0.94), toon('#ffffff'), cols * rows)
  const m = new THREE.Matrix4()
  let i = 0
  for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
    m.makeTranslation(-w / 2 + 0.5 + a, -0.05, -d / 2 + 0.5 + b)
    tiles.setMatrixAt(i, m)
    tiles.setColorAt(i++, new THREE.Color((a + b) % 2 ? C.stone : '#4b5d77'))
  }
  g.add(tiles)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (w / 2 - 0.2), z = sz * (d / 2 - 0.2)
    g.add(block(0.14, 0.9, 0.14, toon(C.plum), x, 0.45, z))
    const flame = block(0.26, 0.3, 0.26, flat(C.lime), x, 1.05, z)
    torches.push(flame)
    g.add(flame)
  }
  return { group: g, torches }
}

export type Figure = { group: THREE.Group; legs: THREE.Mesh[]; arms: THREE.Mesh[]; spool: THREE.Mesh }

// Ariadne: a small voxel figure in white with a red sash and a ball of thread.
export function buildAriadne(): Figure {
  const g = new THREE.Group()
  const part = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) => block(w, h, d, toon(color), x, y, z)
  const legs = [part(0.13, 0.26, 0.13, C.slate, -0.09, 0, 0), part(0.13, 0.26, 0.13, C.slate, 0.09, 0, 0)]
  legs.forEach((l) => { l.geometry.translate(0, -0.13, 0); l.position.y = 0.26; g.add(l) })  // pivot at the hip
  g.add(part(0.54, 0.16, 0.4, C.ink, 0, 0.3, 0))  // hem
  g.add(part(0.44, 0.34, 0.32, C.ink, 0, 0.52, 0))  // dress
  g.add(part(0.46, 0.07, 0.34, C.thread, 0, 0.62, 0))  // sash
  const arms = [part(0.11, 0.32, 0.11, C.skin, -0.29, 0, 0), part(0.11, 0.32, 0.11, C.skin, 0.29, 0, 0)]
  arms.forEach((a) => { a.geometry.translate(0, -0.13, 0); a.position.y = 0.65; g.add(a) })
  g.add(part(0.34, 0.32, 0.32, C.skin, 0, 0.88, 0))  // head
  g.add(part(0.38, 0.12, 0.36, C.plum, 0, 1.08, -0.01))  // hair
  g.add(part(0.38, 0.4, 0.1, C.plum, 0, 0.86, -0.15))
  for (const x of [-0.08, 0.08]) g.add(block(0.05, 0.06, 0.02, flat(C.bg), x, 0.9, 0.165))  // eyes
  const spool = part(0.16, 0.16, 0.16, C.thread, 0.31, 0.32, 0.1)
  g.add(spool)
  g.scale.setScalar(1.3)
  return { group: g, legs, arms, spool }
}

export type Section = { class: { id: string; name: string } | null; functions: { id: string; name: string }[] }
const ROOM_W = 1.15, ROOM_D = 1.4
export const IN_FLOOR = 2.0  // floors spread apart so you can see into each one

// A file opened up as a dollhouse: one floor per section, one room (desk + lamp) per function.
export function buildInterior(sections: Section[]) {
  const g = new THREE.Group()
  const desks: THREE.Mesh[] = []
  const width = Math.max(3, ...sections.map((s) => Math.max(1, s.functions.length) * ROOM_W))
  sections.forEach((s, f) => {
    const y = f * IN_FLOOR
    g.add(block(width + 0.3, 0.14, ROOM_D + 0.3, toon(C.stone), 0, y, 0, true))  // floor
    g.add(block(width + 0.3, 1.15, 0.12, toon(C.slate), 0, y + 0.64, -ROOM_D / 2 - 0.12))  // back wall
    g.add(block(0.12, 1.15, ROOM_D + 0.3, toon(C.slate), -width / 2 - 0.12, y + 0.64, 0))  // side wall
    const sign = plaque(s.class ? `class ${s.class.name}` : 'top-level functions', 24, 120, s.class ? C.wine : C.teal)
    sign.position.set(-width / 2 - 0.3, y + 1.0, ROOM_D / 2 + 0.2)
    sign.center.set(1, 0.5)
    g.add(sign)
    if (!s.functions.length) g.add(block(0.5, 0.2, 0.5, toon(C.light), 0, y + 0.17, 0, true))  // empty floor: a crate
    s.functions.forEach((fn, i) => {
      const x = -width / 2 + ROOM_W * (i + 0.5)
      if (i > 0) g.add(block(0.06, 0.7, ROOM_D, toon(C.light), x - ROOM_W / 2, y + 0.42, 0))  // partition
      const tint = fn.name.startsWith('__') ? C.light : fn.name.startsWith('_') ? C.plum : C.blue  // dunder / private / public
      const desk = block(0.6, 0.3, 0.42, toon(tint), x, y + 0.22, -0.15, true)
      desk.userData = { id: fn.id, label: s.class ? `${s.class.name}.${fn.name}` : fn.name }
      desks.push(desk)
      g.add(desk)
      g.add(block(0.14, 0.16, 0.14, flat(C.glow), x + 0.18, y + 0.45, -0.25))  // lamp
      g.add(block(0.2, 0.34, 0.2, toon(C.slate), x - 0.12, y + 0.24, 0.2))  // chair
    })
  })
  return { group: g, desks, height: sections.length * IN_FLOOR }
}
