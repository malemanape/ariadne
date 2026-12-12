// The repo as a pixel-art city: folders are plazas, files are keeps, imports are floor paths.
// Smooth shapes under the mode's mood (mood.ts), then the pixel pass (pixel.ts) turns the render into palette pixels.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { ariadne as buildAriadne, interior, keep as buildKeep, mat, mesh, plaza, plaque, type Keep, type Section } from './builders'
import { GLOW, LIGHTS, sky, type Mood } from './mood'
import { C } from './palette'
import { createPixelRenderer } from './pixel'

export type MapFile = { id: string; path: string; lines: number; sections: Section[] }
export type RepoMap = { files: MapFile[]; imports: { source_id: string; target_id: string }[] }
type Placed = { file: MapFile; keep: Keep; x: number; z: number }

const GAP = 4
export const MAX_FLOORS = 7
const ENTRY_NAMES = new Set(['__main__.py', 'main.py', 'app.py', 'cli.py', 'manage.py', 'server.py', 'wsgi.py', 'asgi.py'])
const MAP_VIEW = new THREE.Vector3(30, 24.2, 30)  // camera offset from its target
const ROOM_VIEW = new THREE.Vector3(30, 8, 30)  // near eye level, so an opened keep's floors don't hide each other

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.')

function entryIds(files: MapFile[]) {
  const named = files.filter((f) => ENTRY_NAMES.has(basename(f.path)))
  const inits = files.filter((f) => basename(f.path) === '__init__.py').sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  return new Set((named.length ? named : inits.slice(0, 1)).map((f) => f.id))
}

export type CityOptions = {
  reduced: boolean
  pixel: number  // screen pixels per rendered pixel, 1–4
  onPick: (id: string) => void  // a keep (file id) or, inside a file, a desk (function id)
  onHover: (label: string | null, x: number, y: number) => void
  onInside?: (fileId: string | null) => void  // stepped into a keep, or back out to the map
}

export function createCity(container: HTMLElement, map: RepoMap, opts: CityOptions) {
  const px = createPixelRenderer(container)
  const el = px.renderer.domElement

  const scene = new THREE.Scene()
  // Light: soft sky fill, a low sun from the front left, a cool rim from behind; colours from the mood.
  const fill = new THREE.HemisphereLight(C.cream, C.slate, 1.0)
  scene.add(fill)
  const sun = new THREE.DirectionalLight(C.impact, 2.8)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  scene.add(sun, sun.target)
  const rim = new THREE.DirectionalLight(C.glow, 1.1)
  rim.position.set(14, 6, -16)
  scene.add(rim)

  const camera = new THREE.OrthographicCamera()
  const controls = new OrbitControls(camera, el)
  controls.enableDamping = true
  controls.enablePan = false
  controls.minZoom = 0.3
  controls.maxZoom = 5
  controls.autoRotate = !opts.reduced
  controls.autoRotateSpeed = 0.4
  controls.addEventListener('start', () => { controls.autoRotate = false })

  // ---- Layout: one plaza per folder, keeps in a grid on it ----------------------------------------
  const world = new THREE.Group()
  scene.add(world)
  const placed = new Map<string, Placed>()
  const entries = entryIds(map.files)
  const folders = new Map<string, MapFile[]>()
  for (const f of map.files) folders.set(dirname(f.path), [...(folders.get(dirname(f.path)) ?? []), f])
  let offsetX = 0
  for (const [name, files] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
    const cols = Math.ceil(Math.sqrt(files.length))
    const w = cols * GAP, d = Math.ceil(files.length / cols) * GAP
    const ground = plaza(w, d)
    ground.position.set(offsetX + w / 2 - GAP / 2, 0, d / 2 - GAP / 2)
    world.add(ground)
    const sign = plaque(name, { size: 28, unit: 40 })
    sign.position.set(offsetX + w / 2 - GAP / 2, 0.6, d - GAP / 2 + 0.6)
    world.add(sign)
    files.forEach((file, i) => {
      const x = offsetX + (i % cols) * GAP, z = Math.floor(i / cols) * GAP
      const wall = file.path.endsWith('.md') ? C.sand : C.mid
      const keep = buildKeep({ floors: Math.min(MAX_FLOORS, Math.max(1, file.sections.length)), wall, entry: entries.has(file.id) })
      keep.group.position.set(x, 0, z)
      keep.group.userData.fileId = file.id
      world.add(keep.group)
      placed.set(file.id, { file, keep, x, z })
    })
    offsetX += w + GAP
  }

  // Imports as right-angle paths on the floor, in front of the keeps.
  const floorPath = (a: Placed, b: Placed, y: number) =>
    [new THREE.Vector3(a.x, y, a.z + 1.5), new THREE.Vector3(b.x, y, a.z + 1.5), new THREE.Vector3(b.x, y, b.z + 1.5)]
  const paths = map.imports.flatMap((e, k) => {
    const a = placed.get(e.source_id), b = placed.get(e.target_id)
    if (!a || !b) return []
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(floorPath(a, b, 0.03 + (k % 50) * 0.002)),
                                new THREE.LineBasicMaterial({ color: C.sky }))
    world.add(line)
    return [{ ...e, line }]
  })

  const guide = buildAriadne({ ballR: 0.13 })
  guide.group.scale.setScalar(0.7)
  world.add(guide.group)
  const start = [...placed.values()].find((p) => entries.has(p.file.id)) ?? placed.values().next().value  // by the front door
  if (start) guide.group.position.set(start.x, 0, start.z + 1.5)

  const bounds = new THREE.Box3().setFromObject(world)
  world.position.sub(bounds.getCenter(new THREE.Vector3()).setY(0))
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z)
  const home = new THREE.Vector3(0, 1.8, 0)
  controls.target.copy(home)
  camera.position.copy(home).add(MAP_VIEW)
  // The sun stays low at the front left, far enough out to light (and shadow) the whole city.
  const reach = Math.max(14, span * 0.75)
  sun.position.set(-8, 14, 22).multiplyScalar(reach / 14)
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 5 })
  sun.shadow.camera.updateProjectionMatrix()

  // ---- Size: draw small, scale up crisp -----------------------------------------------------------
  let pixel = opts.pixel
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    px.setPixel(pixel, w, h)
    const view = Math.max(8, span * 0.45), aspect = w / h
    Object.assign(camera, { left: -view * aspect, right: view * aspect, top: view, bottom: -view, near: 0.1, far: 400 })
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  // ---- Picking ------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  const keepGroups = [...placed.values()].map((p) => p.keep.group)
  function hit(e: PointerEvent, targets: THREE.Object3D[]) {
    const r = el.getBoundingClientRect()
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
    const p = inside ? null : keepAt(e)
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
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointerleave', onLeave)

  // ---- Inside a keep: the keep cut open, one floor per class, one desk per function ----------------
  let inside: { id: string; group: THREE.Group; desks: THREE.Mesh[] } | null = null
  const goal = { target: home.clone(), offset: MAP_VIEW.clone(), zoom: 1, moving: false }
  function aim(target: THREE.Vector3, zoom: number, offset: THREE.Vector3) {
    goal.target.copy(target)
    goal.offset.copy(offset)
    goal.zoom = zoom
    goal.moving = true
    controls.autoRotate = false
  }
  // Everything but the opened keep hides while you're inside it.
  function others(visible: boolean) {
    for (const o of world.children) if (o !== inside?.group) o.visible = visible
  }
  function exit() {
    if (!inside) return
    world.remove(inside.group)
    others(true)
    inside = null
    aim(home, 1, MAP_VIEW)
    opts.onInside?.(null)
  }
  function enter(id: string) {
    const p = placed.get(id)
    if (!p || inside?.id === id) return
    exit()
    const room = interior(p.file.sections)
    room.group.position.set(p.x, 0.3, p.z)
    world.add(room.group)
    inside = { id, group: room.group, desks: room.desks }
    others(false)
    const center = new THREE.Vector3(p.x, 0.3 + room.height / 2, p.z).add(world.position)
    const view = Math.max(8, span * 0.45)
    aim(center, view / Math.max(room.radius * 1.6, room.height * 0.75), ROOM_VIEW)
    opts.onInside?.(id)
  }

  // ---- The thread: yarn between steps, and Ariadne walking to the newest one -----------------------
  const yarn = new THREE.Group()
  world.add(yarn)
  const yarnMat = new THREE.MeshLambertMaterial({ color: C.thread, emissive: C.wine })
  const WALK_S = 1.1
  let shown: string[] = []
  let walk: { pts: THREE.Vector3[]; start: number } | null = null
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
    for (const o of yarn.children) (o as THREE.Mesh).geometry.dispose()
    yarn.clear()
    for (let i = 1; i < steps.length; i++) {
      const pts = floorPath(placed.get(steps[i - 1])!, placed.get(steps[i])!, 0.1)
      if (pts[0].distanceTo(pts[2]) > 0.01) yarn.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 40, 0.09, 6), yarnMat))
    }
    const last = placed.get(steps[steps.length - 1] ?? '')
    if (grew && shown.length && !opts.reduced) {
      walk = { pts: floorPath(placed.get(shown[shown.length - 1])!, last!, 0), start: clock.getElapsedTime() }
    } else if (last) {
      walk = null
      guide.group.position.set(last.x, 0, last.z + 1.5)
    }
    shown = steps
  }

  let mood: Mood = 'golden'
  function setMood(m: Mood) {
    mood = m
    const l = LIGHTS[m]
    ;(scene.background as THREE.Texture | null)?.dispose()
    scene.background = sky(m)
    fill.color.set(l.sky)
    fill.intensity = l.fill
    sun.color.set(l.sun)
    sun.intensity = l.sunPower
    rim.intensity = l.rim
  }
  setMood('golden')

  // What glows in this mode: lit floors (file id -> floor indexes) in the mood's window colour, rings around keeps
  // (file id -> colour), and import paths between two `linked` files in `pathColor`.
  const ringGroup = new THREE.Group()
  world.add(ringGroup)
  function show({ floors = new Map(), rings = new Map(), linked = new Set(), pathColor = C.sky }: {
    floors?: Map<string, number[]>; rings?: Map<string, string>; linked?: Set<string>; pathColor?: string
  }) {
    const [glass, glow] = GLOW[mood]
    for (const [id, p] of placed) {
      const lit = new Set(floors.get(id) ?? [])
      p.keep.windows.forEach((w, i) => {
        w.color.set(lit.has(i) ? glass : C.bg)
        w.emissive.set(lit.has(i) ? glow : '#000000')
      })
    }
    for (const o of ringGroup.children) (o as THREE.Mesh).geometry.dispose()
    ringGroup.clear()
    for (const [id, color] of rings) {
      const p = placed.get(id)
      if (!p) continue
      const ring = mesh(new THREE.TorusGeometry(1.7, 0.1, 6, 40), mat(color, color), p.x, 0.1, p.z)
      ring.rotation.x = Math.PI / 2
      ringGroup.add(ring)
    }
    for (const e of paths) e.line.material.color.set(linked.has(e.source_id) && linked.has(e.target_id) ? pathColor : C.sky)
  }

  let pulsing: THREE.Group | null = null
  function pulse(id: string | null) {
    pulsing?.scale.set(1, 1, 1)
    pulsing = id ? placed.get(id)?.keep.group ?? null : null
  }

  // ---- Loop ---------------------------------------------------------------------------------------
  const clock = new THREE.Clock()
  px.renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime()
    if (!opts.reduced) {
      for (const p of placed.values()) p.keep.flag.rotation.y = Math.sin(t * 3 + p.x) * 0.35
    }
    if (walk) {
      const u = Math.min(1, (t - walk.start) / WALK_S)
      const here = alongPath(walk.pts, u), ahead = alongPath(walk.pts, Math.min(1, u + 0.02))
      guide.group.position.set(here.x, Math.abs(Math.sin(u * Math.PI * 6)) * 0.08, here.z)
      if (ahead.distanceTo(here) > 1e-4) guide.group.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z)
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
    px.render(scene, camera)
  })

  return {
    enter,
    exit,
    setThread,
    setMood,
    show,
    pulse,
    setPixel(p: number) {
      pixel = p
      resize()
    },
    dispose() {
      px.renderer.setAnimationLoop(null)
      observer.disconnect()
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointerleave', onLeave)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Sprite) {
          o.geometry?.dispose()
          for (const m of [o.material].flat()) { (m as THREE.SpriteMaterial).map?.dispose(); m.dispose() }
        }
      })
      ;(scene.background as THREE.Texture | null)?.dispose()
      px.dispose()
    },
  }
}

export type City = ReturnType<typeof createCity>
