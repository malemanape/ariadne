// A huge repo from far out (spec: Scaling; `scene === 'regions'` in pixel-smooth-scenes.html): each top folder is a
// region, a cluster of simple islands on its own cloud bank with one label. Opening one shows its archipelago (scene.ts).
import * as THREE from 'three'
import type { Move } from '../moves'
import { bake } from './bake'
import { rng } from './builders'
import { createEye } from './camera'
import { createCritters } from './critters'
import { islet } from './island'
import { createLabels, type Label } from './labels'
import { MAX_ISLETS, seedOf, type Region } from './layout'
import { LIGHTS, type Mood } from './mood'
import { createPace, SLOW } from './pace'
import { C } from './palette'
import { createPixelRenderer } from './pixel'
import { createSky } from './sky'
import { createTargets } from './targets'

export type Jump = { from: string; to: string; label: string; walked: boolean }  // a thread's way from one region to the next

// The jumps a thread makes between regions; `of` gives the region of a step's file. `current`: the last step walked.
export function jumpsOf(steps: { file_path: string }[], of: (path: string) => string | undefined, current = steps.length): Jump[] {
  const visits: { region: string; first: number; last: number }[] = []
  steps.forEach((s, i) => {
    const region = of(s.file_path), v = visits[visits.length - 1]
    if (region === undefined) return
    if (v?.region === region) v.last = i + 1
    else visits.push({ region, first: i + 1, last: i + 1 })
  })
  return visits.slice(1).map((v, i) => {
    const n = v.last - v.first + 1
    return { from: visits[i].region, to: v.region, walked: v.first <= current, label: n === 1 ? `1 step: ${v.first}` : `${n} steps: ${v.first} to ${v.last}` }
  })
}

export function createRegions(container: HTMLElement, regions: Region[], { reduced, plain = false, onOpen }: { reduced: boolean; plain?: boolean; onOpen: (path: string) => void }) {
  const px = createPixelRenderer(container), el = px.renderer.domElement
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', '3D view of the repo: each top folder is a region, a cluster of islands')
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(), labels = createLabels(container)
  const fill = new THREE.HemisphereLight(C.cream, C.slate, 1), sun = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight(C.glow)
  sun.position.set(-8, 14, 22)
  rim.position.set(14, 6, -16)
  scene.add(fill, sun, rim)

  const edge = (axis: 'x' | 'z', side: 1 | -1) => side * Math.max(...regions.map((r) => side * r[axis] + r.r))
  const cx = (edge('x', 1) + edge('x', -1)) / 2, cz = (edge('z', 1) + edge('z', -1)) / 2
  const span = Math.max(edge('x', 1) - edge('x', -1), edge('z', 1) - edge('z', -1))
  const spots = new Map(regions.map((r) => [r.path, { ...r, x: r.x - cx, z: r.z - cz }]))
  const sky = createSky(scene, [...spots.values()], span)
  sky.near.visible = sky.sea.visible = false  // the banks are the clouds here

  const open = (path: string) => {
    const s = spots.get(path)!
    eye.aim(new THREE.Vector3(s.x, 0, s.z), tall / s.r, VIEW, undefined, () => onOpen(path))  // fly in, then its archipelago
  }
  const lands: THREE.Group[] = [], banks: [number, number, number, number][] = []
  for (const s of spots.values()) {
    const R = rng(seedOf(s.path)), cluster = new THREE.Group(), n = Math.min(MAX_ISLETS, s.folders)
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996, d = 2.75 * Math.sqrt(i + 0.3), land = islet(0.9 + R() * 0.9, seedOf(`${s.path}\n${i}`))
      land.position.set(Math.sin(a) * d, (R() - 0.5) * 1.2, Math.cos(a) * d)
      cluster.add(land)
    }
    for (let k = 0; k < 4 + Math.floor(n / 3); k++) {
      const a = k * 2.39996, d = 2 + 2.2 * Math.sqrt(k)
      banks.push([s.x + Math.sin(a) * d, -5 - (k % 2), s.z + Math.cos(a) * d, 1.3])
    }
    const land = bake(cluster)
    land.position.set(s.x, 0, s.z)
    land.userData.region = s.path
    scene.add(land)
    lands.push(land)
    const share = s.files.length / Math.max(...regions.map((r) => r.files.length))
    const name = labels.add('block', `${s.name} · ${s.files.length.toLocaleString('en')} files`, { at: new THREE.Vector3(0, 4.5, 0), parent: land, rank: () => 4 - share, onClick: () => open(s.path) })
    name.el.tabIndex = -1  // Tab reaches the regions themselves
  }
  sky.bank(banks)

  // ---- Camera, size -------------------------------------------------------------------------------
  const tall = Math.max(8, span * 0.45), VIEW = new THREE.Vector3(48, 38.7, 48).multiplyScalar(Math.max(1, span / 40)), home = new THREE.Vector3()
  camera.position.copy(VIEW)
  const eye = createEye(camera, el, reduced)
  eye.controls.maxZoom = tall / 4
  eye.setReach(span * 0.6)
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    px.resize(w, h)
    Object.assign(camera, { left: (-tall * w) / h, right: (tall * w) / h, top: tall, bottom: -tall, near: 0.1, far: Math.max(400, span * 8) })
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // ---- Pointer and keyboard -----------------------------------------------------------------------
  const ray = new THREE.Raycaster()
  function under(e: PointerEvent) {
    const r = el.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
    return ray.intersectObjects(lands, true)[0]?.object.parent?.userData.region as string | undefined
  }
  let down: [number, number] | null = null
  el.addEventListener('pointermove', (e) => { el.style.cursor = under(e) === undefined ? '' : 'pointer' })
  el.addEventListener('pointerdown', (e) => { down = e.button === 0 ? [e.clientX, e.clientY] : null })
  el.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return  // a drag, not a click
    const path = under(e)
    if (path !== undefined) open(path)
  })
  const targets = createTargets(container, scene, (t) => { if (!eye.moving && !targets.inView(t, camera)) eye.aim(t.at, camera.zoom, eye.angle()) })
  targets.set('Regions', [...spots.values()].map((s) => ({ id: s.path, name: s.name, label: `Open ${s.name}: ${s.files.length} files`, at: new THREE.Vector3(s.x, 1, s.z), go: () => open(s.path) })))

  // ---- The thread: one arc per jump between regions, with how many steps it makes there --------------
  const yarn = new THREE.Group()
  scene.add(yarn)
  const ink = new THREE.MeshBasicMaterial({ color: C.bg, side: THREE.BackSide, transparent: true }), walked = new THREE.MeshBasicMaterial({ color: C.thread, transparent: true }), ahead = new THREE.MeshBasicMaterial({ color: C.wine, transparent: true })
  let counts: Label[] = []
  function setThread(jumps: Jump[]) {
    for (const o of yarn.children) (o as THREE.Mesh).geometry.dispose()
    yarn.clear()
    labels.remove(counts)
    const unit = (tall * 2) / (container.clientHeight || 1)  // world units per CSS pixel, seen whole
    counts = jumps.map((j, i) => {
      const a = spots.get(j.from)!, b = spots.get(j.to)!, from = new THREE.Vector3(a.x, 1.5, a.z), to = new THREE.Vector3(b.x, 1.5, b.z)
      // Each jump a little higher than the one before, so there and back are two arcs.
      const top = from.clone().lerp(to, 0.5).setY(4 + from.distanceTo(to) * 0.2 + i * 1.2), curve = new THREE.CatmullRomCurve3([from, top, to])
      for (const [r, m, order] of [[j.walked ? 7.5 : 5.5, ink, 60], [j.walked ? 5.5 : 3.5, j.walked ? walked : ahead, 61]] as const) {
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, unit * r, 8), m)
        tube.renderOrder = order
        yarn.add(tube)
      }
      return labels.add('district', j.label, { at: top, parent: scene, rank: () => 1 })
    })
  }

  // The whale and the dragon pass here too; the small ones would be too small to see.
  const critters = createCritters()
  scene.add(critters.far)
  let mood: Mood = 'golden', presenting = false, slow = 0
  const dress = () => critters.show(reduced || plain || presenting || slow >= SLOW.critters ? null : mood)
  const pace = createPace((level) => { slow = level; dress() }), clock = new THREE.Clock()

  function setMood(m: Mood) {
    mood = m
    dress()
    const l = LIGHTS[m]
    sky.setMood(m)
    fill.color.set(l.sky)
    fill.intensity = l.fill
    sun.color.set(l.sun)
    sun.intensity = l.sunPower
    rim.intensity = l.rim
  }
  setMood('golden')

  px.renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    pace(t)
    eye.tick()
    critters.move(t, camera)
    sky.follow(camera)
    px.render(scene, camera)
    labels.update(camera)
    targets.update(camera)
  })

  return {
    open, setThread, setMood,
    steer(m: Move) {
      if (m === 'home') eye.aim(home, 1, VIEW)
      else if (m !== 'back') eye.nudge(m)  // there is nothing above
    },
    setPresenting(on: boolean) {
      presenting = on
      dress()
      eye.controls.enablePan = eye.controls.enableRotate = !on
      labels.scale(on ? 1.25 : 1)
    },
    dispose() {
      px.renderer.setAnimationLoop(null)
      observer.disconnect()
      eye.controls.dispose()
      labels.dispose()
      targets.dispose()
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return
        o.geometry.dispose()
        o.material.dispose()
      })
      px.dispose()
    },
  }
}
export type Regions = ReturnType<typeof createRegions>
