// The repo as a pixel-art city: folders are platforms, files are keeps, imports are floor paths.
// Renders at a fraction of the screen resolution and scales up with `image-rendering: pixelated`.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { buildAriadne, buildInterior, buildKeep, buildPlatform, C, lightWindows, plaque, type Keep, type Section } from './voxels'

export type MapFile = { id: string; path: string; lines: number; sections: Section[] }
export type RepoMap = { files: MapFile[]; imports: { source_id: string; target_id: string }[] }
type Placed = { file: MapFile; keep: Keep; x: number; z: number; base: string }

const GAP = 4
const PIXEL = 3  // screen pixels per rendered pixel
const ENTRY_NAMES = new Set(['__main__.py', 'main.py', 'app.py', 'cli.py', 'manage.py', 'server.py', 'wsgi.py', 'asgi.py'])
const MAP_VIEW = new THREE.Vector3(30, 24.2, 30)  // camera offset from its target
const ROOM_VIEW = new THREE.Vector3(30, 11, 30)  // lower, to look into the floors of an opened keep

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.')

function entryIds(files: MapFile[]) {
  const named = files.filter((f) => ENTRY_NAMES.has(basename(f.path)))
  const inits = files.filter((f) => basename(f.path) === '__init__.py').sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  return new Set((named.length ? named : inits.slice(0, 1)).map((f) => f.id))
}

export type CityOptions = {
  reduced: boolean
  onPick: (id: string) => void  // a keep (file id) or, inside a file, a room (function id)
  onHover: (label: string | null, x: number, y: number) => void
  onInside?: (fileId: string | null) => void  // stepped into a keep, or back out to the map
}

export function createCity(container: HTMLElement, map: RepoMap, opts: CityOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: false })
  renderer.setClearColor(C.bg)
  renderer.setPixelRatio(1)
  Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' })
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.add(new THREE.AmbientLight('#ffffff', 0.45))
  const sun = new THREE.DirectionalLight('#ffffff', 2.6)
  sun.position.set(12, 24, 6)
  scene.add(sun)

  const camera = new THREE.OrthographicCamera()
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.enablePan = false
  controls.minZoom = 0.3
  controls.maxZoom = 5
  controls.autoRotate = !opts.reduced
  controls.autoRotateSpeed = 0.5
  controls.addEventListener('start', () => { controls.autoRotate = false })

  // ---- Layout: one platform per folder, keeps in a grid on it -------------------------------------
  const world = new THREE.Group()
  scene.add(world)
  const placed = new Map<string, Placed>()
  const torches: THREE.Mesh[] = []
  const entries = entryIds(map.files)
  const folders = new Map<string, MapFile[]>()
  for (const f of map.files) folders.set(dirname(f.path), [...(folders.get(dirname(f.path)) ?? []), f])
  let offsetX = 0
  for (const [name, files] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
    const cols = Math.ceil(Math.sqrt(files.length))
    const w = cols * GAP, d = Math.ceil(files.length / cols) * GAP
    const platform = buildPlatform(w, d)
    platform.group.position.set(offsetX + w / 2 - GAP / 2, 0, d / 2 - GAP / 2)
    world.add(platform.group)
    torches.push(...platform.torches)
    const sign = plaque(name, 28, 56)
    sign.position.set(offsetX + w / 2 - GAP / 2, 0.15, d - GAP / 2 + 0.45)
    world.add(sign)
    const base = name === 'docs' || name.startsWith('docs/') ? C.stone : C.blue
    files.forEach((file, i) => {
      const x = offsetX + (i % cols) * GAP, z = Math.floor(i / cols) * GAP
      const keep = buildKeep(file.sections.length, base, entries.has(file.id))
      keep.group.position.set(x, 0, z)
      keep.group.userData.fileId = file.id
      world.add(keep.group)
      placed.set(file.id, { file, keep, x, z, base })
    })
    offsetX += w + GAP
  }

  // Imports as right-angle paths on the floor, in front of the keeps.
  const floorPath = (a: Placed, b: Placed, y: number) =>
    [new THREE.Vector3(a.x, y, a.z + 1.3), new THREE.Vector3(b.x, y, a.z + 1.3), new THREE.Vector3(b.x, y, b.z + 1.3)]
  const paths = map.imports.flatMap((e, k) => {
    const a = placed.get(e.source_id), b = placed.get(e.target_id)
    if (!a || !b) return []
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(floorPath(a, b, 0.03 + (k % 50) * 0.002)),
                                new THREE.LineBasicMaterial({ color: C.sky }))
    world.add(line)
    return [{ ...e, line }]
  })

  const ariadne = buildAriadne()
  world.add(ariadne.group)
  const start = [...placed.values()].find((p) => entries.has(p.file.id)) ?? placed.values().next().value  // by the front door
  if (start) ariadne.group.position.set(start.x, 0, start.z + 1.3)

  const box = new THREE.Box3().setFromObject(world)
  world.position.sub(box.getCenter(new THREE.Vector3()).setY(0))
  const home = new THREE.Vector3(0, 1.8, 0)
  controls.target.copy(home)
  camera.position.copy(home).add(MAP_VIEW)
  const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z)

  // ---- Size: draw small, scale up crisp -----------------------------------------------------------
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    renderer.setSize(Math.max(1, Math.floor(w / PIXEL)), Math.max(1, Math.floor(h / PIXEL)), false)
    const view = Math.max(8, span * 0.45), aspect = w / h
    Object.assign(camera, { left: -view * aspect, right: view * aspect, top: view, bottom: -view, near: -200, far: 400 })
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // ---- Picking ------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  const keepGroups = [...placed.values()].map((p) => p.keep.group)
  function hit(e: PointerEvent, targets: THREE.Object3D[]) {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray.intersectObjects(targets, true)[0]?.object ?? null
  }
  function keepAt(e: PointerEvent) {
    let o: THREE.Object3D | null = hit(e, keepGroups)
    while (o && !o.userData.fileId) o = o.parent
    return o ? placed.get(o.userData.fileId as string) ?? null : null
  }
  const deskAt = (e: PointerEvent) => (inside ? hit(e, inside.desks) : null)
  const onMove = (e: PointerEvent) => {
    const desk = deskAt(e)
    if (desk) return opts.onHover(`${desk.userData.label}()`, e.clientX, e.clientY)
    const p = keepAt(e)
    opts.onHover(p ? `${p.file.path} · ${p.file.sections.length} floor(s)` : null, e.clientX, e.clientY)
  }
  let down: [number, number] | null = null
  const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY] }
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return  // a drag, not a click
    const desk = deskAt(e)
    if (desk) return opts.onPick(desk.userData.id as string)
    const p = keepAt(e)
    if (p) opts.onPick(p.file.id)
  }
  const onLeave = () => opts.onHover(null, 0, 0)
  const el = renderer.domElement
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  // ---- Inside a keep: a dollhouse cutaway, one floor per class, one room per function -----------
  let inside: { id: string; group: THREE.Group; desks: THREE.Mesh[] } | null = null
  const goal = { target: home.clone(), offset: MAP_VIEW.clone(), zoom: 1, moving: false }
  function aim(target: THREE.Vector3, zoom: number, offset: THREE.Vector3) {
    goal.target.copy(target)
    goal.offset.copy(offset)
    goal.zoom = zoom
    goal.moving = true
    controls.autoRotate = false
  }
  // Other keeps turn to ghosts while you're inside one.
  function fade(on: boolean) {
    for (const [id, p] of placed) {
      if (inside && id === inside.id) continue
      p.keep.group.traverse((o) => {
        if (o instanceof THREE.LineSegments) o.visible = !on
        else if (o instanceof THREE.Mesh) Object.assign(o.material, { transparent: on, opacity: on ? 0.12 : 1, needsUpdate: true })
      })
    }
    for (const e of paths) e.line.visible = !on
    ariadne.group.visible = !on
  }
  function exit() {
    if (!inside) return
    world.remove(inside.group)
    placed.get(inside.id)!.keep.group.visible = true
    fade(false)
    inside = null
    aim(home, 1, MAP_VIEW)
    opts.onInside?.(null)
  }
  function enter(id: string) {
    const p = placed.get(id)
    if (!p || inside?.id === id) return
    exit()
    const room = buildInterior(p.file.sections)
    room.group.position.set(p.x, 0.3, p.z)
    room.group.rotation.y = Math.PI / 4  // open side toward the camera, rooms left to right on screen
    world.add(room.group)
    p.keep.group.visible = false
    inside = { id, group: room.group, desks: room.desks }
    fade(true)
    const center = new THREE.Vector3(p.x, 0.3 + room.height / 2, p.z).add(world.position)
    aim(center, Math.min(1.6, 10 / Math.max(4, room.height)) * (16 / Math.max(16, span)), ROOM_VIEW)
    opts.onInside?.(id)
  }

  // ---- The thread: red yarn between steps, and Ariadne walking to the newest one -------------------
  const yarn = new THREE.Group()
  world.add(yarn)
  const WALK_S = 1.1
  let shown: string[] = []
  let walk: { pts: THREE.Vector3[]; start: number } | null = null
  function yarnAlong(pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i]
      if (a.distanceTo(b) < 0.01) continue
      const seg = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(b.x - a.x) + 0.3, 0.14, Math.abs(b.z - a.z) + 0.3), new THREE.MeshBasicMaterial({ color: C.thread }))
      seg.position.copy(a).add(b).multiplyScalar(0.5)
      yarn.add(seg)
    }
  }
  function alongPath(pts: THREE.Vector3[], u: number) {
    const lengths = pts.slice(1).map((p, i) => pts[i].distanceTo(p))
    let d = u * lengths.reduce((a, b) => a + b, 0)
    for (let i = 0; i < lengths.length; i++) {
      if (d <= lengths[i] || i === lengths.length - 1) return pts[i].clone().lerp(pts[i + 1], lengths[i] ? Math.min(1, d / lengths[i]) : 1)
      d -= lengths[i]
    }
    return pts[0].clone()
  }
  // Show the thread so far (file ids, in order). One step more than before: Ariadne walks it.
  function setThread(ids: string[]) {
    const steps = ids.filter((id) => placed.has(id))
    const grew = steps.length === shown.length + 1 && shown.every((id, i) => steps[i] === id)
    yarn.clear()
    for (let i = 1; i < steps.length; i++) yarnAlong(floorPath(placed.get(steps[i - 1])!, placed.get(steps[i])!, 0.1))
    const last = placed.get(steps[steps.length - 1] ?? '')
    if (grew && shown.length && !opts.reduced) {
      walk = { pts: floorPath(placed.get(shown[shown.length - 1])!, last!, 0), start: clock.getElapsedTime() }
    } else if (last) {
      walk = null
      ariadne.group.position.set(last.x, 0, last.z + 1.3)
    }
    shown = steps
  }

  // Recent commits light a keep's windows: the busiest file glows on every floor.
  function setHeat(counts: Map<string, number> | null) {
    const busiest = Math.max(0, ...(counts?.values() ?? []))
    for (const [id, p] of placed) lightWindows(p.keep, busiest ? (counts?.get(id) ?? 0) / busiest : 0)
  }

  let pulsing: THREE.Group | null = null
  function pulse(id: string | null) {
    pulsing?.scale.set(1, 1, 1)
    pulsing = id ? placed.get(id)?.keep.group ?? null : null
  }

  // ---- Loop ---------------------------------------------------------------------------------------
  const clock = new THREE.Clock()
  renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    if (!opts.reduced) {
      for (const p of placed.values()) p.keep.flag.rotation.y = Math.sin(t * 3 + p.x) * 0.35
      torches.forEach((f, i) => { f.scale.y = 1 + 0.35 * Math.abs(Math.sin(t * 9 + i * 1.7)) })
      ariadne.spool.rotation.y = t * 2
    }
    if (walk) {
      const u = Math.min(1, (t - walk.start) / WALK_S)
      const here = alongPath(walk.pts, u), ahead = alongPath(walk.pts, Math.min(1, u + 0.02))
      ariadne.group.position.set(here.x, Math.abs(Math.sin(u * Math.PI * 6)) * 0.08, here.z)
      if (ahead.distanceTo(here) > 1e-4) ariadne.group.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z)
      const swing = Math.sin(u * Math.PI * 6) * 0.6
      ariadne.legs[0].rotation.x = swing
      ariadne.legs[1].rotation.x = -swing
      ariadne.arms[0].rotation.x = -swing * 0.7
      ariadne.arms[1].rotation.x = swing * 0.4
      if (u === 1) walk = null
    }
    if (pulsing && !opts.reduced) {
      const k = 1 + 0.08 * Math.abs(Math.sin(t * 4))
      pulsing.scale.set(k, 1, k)
    }
    if (goal.moving) {  // glide the target, camera angle and zoom toward the goal
      const k = opts.reduced ? 1 : 0.1
      controls.target.lerp(goal.target, k)
      camera.position.lerp(goal.target.clone().add(goal.offset), k)
      camera.zoom += (goal.zoom - camera.zoom) * k
      camera.updateProjectionMatrix()
      if (controls.target.distanceTo(goal.target) < 1e-3 && Math.abs(goal.zoom - camera.zoom) < 1e-3) goal.moving = false
    }
    controls.update()
    renderer.render(scene, camera)
  })

  return {
    enter,
    exit,
    setThread,
    setHeat,
    pulse,
    // Color keeps (file id -> color); paths between two colored keeps take `pathColor`. Everything else
    // keeps its own color, or dims when `dim` is set.
    paint(colors: Map<string, string>, dim: boolean, pathColor?: string) {
      for (const [id, p] of placed) p.keep.body.color.set(colors.get(id) ?? (dim ? C.navy : p.base))
      for (const e of paths) {
        const lit = pathColor && colors.has(e.source_id) && colors.has(e.target_id)
        e.line.material.color.set(lit ? pathColor : dim ? C.slate : C.sky)
      }
    },
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointerleave', onLeave)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Sprite) {
          o.geometry?.dispose()
          for (const m of [o.material].flat()) m.dispose()
        }
      })
      renderer.dispose()
      el.remove()
    },
  }
}

export type City = ReturnType<typeof createCity>
