// The live scenes behind the first screens (docs/design/screens/start, indexing, problem): an empty island where
// Daedalus waits, the city he raises while a repo is indexing, and an empty plaza with a sealed crate.
import * as THREE from 'three'
import { around, box, crate, FRONT, keep, mat, mesh } from './builders'
import { ariadne, bird, daedalus, gesture, scaffold } from './characters'
import { island } from './island'
import { LIGHTS, only } from './mood'
import { C } from './palette'
import { createPixelRenderer } from './pixel'
import { createSky } from './sky'

export type StageKind = 'start' | 'indexing' | 'problem'
export type Stage = { setBuilt: (share: number) => void; dispose: () => void }

// The keeps of the indexing scene, in building order: [x, z, floors, radius].
const PLOTS: [number, number, number, number][] = [[-4, 1.5, 1, 1.0], [0, 0, 3, 1.3], [3.6, -2.6, 2, 1.0], [-1.8, -4.2, 1, 0.9], [4.2, 2.4, 1, 0.9]]
const MIDDLE = 1  // the keep in the middle, where Ariadne comes out
const FLOOR_H = 1.1

// How far each of `n` keeps is built (0 to 1) when a share of the whole city is: one after another.
export const builtOf = (share: number, n: number) => Array.from({ length: n }, (_, i) => Math.min(1, Math.max(0, share * n - i)))

export function createStage(container: HTMLElement, kind: StageKind, { reduced }: { reduced: boolean }): Stage {
  const px = createPixelRenderer(container)
  const scene = new THREE.Scene()
  const light = LIGHTS.golden
  const R = kind === 'problem' ? 4.5 : 7.5, sky = createSky(scene, [{ x: 0, z: 0, r: R }], R * 2)
  sky.paint(only('golden'))
  scene.add(new THREE.HemisphereLight(light.sky, C.slate, light.fill))
  const sun = new THREE.DirectionalLight(light.sun, light.sunPower)
  sun.position.set(-8, 14, 22)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 70 })
  sun.shadow.mapSize.set(1024, 1024)
  const rim = new THREE.DirectionalLight(C.glow, light.rim)
  rim.position.set(14, 6, -16)
  scene.add(sun, rim)

  const land = island(R, kind === 'problem' ? 67 : 101)
  scene.add(land.group)
  sky.catchFalls(land.fallsAt)
  const birds = [bird(1.2), bird(0.9)]
  scene.add(...birds.map((b) => b.group))

  const maker = daedalus()
  maker.group.scale.setScalar(1.5)
  const plots = kind !== 'indexing' ? [] : PLOTS.map(([x, z, floors, r]) => {
    const h = floors * FLOOR_H
    const done = keep({ floors, r, floorH: FLOOR_H }).group
    const half = new THREE.Group()  // an open shell in its scaffolding, with a block on the way up
    const shell = mesh(new THREE.CylinderGeometry(r, r, h, 24, 1, true), new THREE.MeshLambertMaterial({ color: C.mid, side: THREE.DoubleSide }))
    const block = box(0.5, 0.35, 0.35, mat(C.light))
    half.add(mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.45, 0.4, 24), mat(C.slate), 0, 0.2, 0), shell, scaffold(h + 0.8, r), block)
    for (const g of [done, half]) { g.position.set(x, 0, z); scene.add(g) }
    return { x, z, r, h, done, half, shell, block }
  })
  if (kind === 'start') {  // Daedalus waits by his table; a few blocks stand ready
    maker.group.position.set(1.5, 0, 2.5)
    scene.add(maker.group, box(1.6, 0.7, 1.0, mat(C.brown), -1.2, 0.35, 1.5), box(1.3, 0.04, 0.8, mat(C.cream), -1.2, 0.72, 1.5))
    for (const [x, z] of [[-1.5, 1.4], [-0.9, 1.7], [-1.2, 1.25]]) scene.add(box(0.25, 0.05, 0.12, mat(C.blue), x, 0.75, z))
    for (const [x, z] of [[-3.6, -2.2], [3.2, -3.4], [-2.4, 4.4]]) scene.add(box(0.7, 0.7, 0.7, mat(C.sand), x, 0.35, z))
  }
  const guide = ariadne()
  guide.group.scale.setScalar(1.5)
  guide.group.rotation.y = FRONT
  if (kind === 'indexing') {
    guide.group.visible = false  // until the city stands
    scene.add(maker.group, guide.group)
  }
  if (kind === 'problem') {  // nothing to build: a sealed crate, a signpost, Ariadne with a slack thread
    const c = crate().group
    c.position.set(-0.8, 0, -0.6)
    guide.group.position.set(1.0, 0, 1.4)
    scene.add(c, guide.group, mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), mat(C.brown), 2.4, 0.7, -0.6), box(1.0, 0.35, 0.08, mat(C.sand), 2.4, 1.3, -0.6))
  }
  maker.group.rotation.y = Math.PI / 4

  const camera = new THREE.OrthographicCamera()
  camera.position.set(30, 25.7, 30)
  camera.lookAt(0, 1.5, 0)
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1, view = 11, wide = w >= 1024
    px.resize(w, h)
    // The card sits on the right of a wide screen and at the bottom of a narrow one (Screens.tsx): the island moves
    // to the space that leaves.
    const side = wide ? (view * w) / h * 0.3 : 0, up = wide ? 0 : view * 0.5
    Object.assign(camera, { left: (-view * w) / h + side, right: (view * w) / h + side, top: view - up, bottom: -view - up, near: 0.1, far: 200 })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    sky.follow(camera)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  let share = 0, shown = 0
  function build(t: number) {
    const built = builtOf(shown, plots.length)
    const at = Math.max(0, built.findIndex((b) => b < 1))
    plots.forEach((p, i) => {
      p.done.visible = built[i] === 1
      p.half.visible = i === at && built[i] < 1
      const h = Math.max(0.15, built[i]) * p.h
      p.shell.scale.y = h / p.h
      p.shell.position.y = 0.4 + h / 2
      const [bx, bz] = around(p.r * 0.5, t)
      p.block.position.set(bx, 0.8 + h + Math.abs(Math.sin(t * 1.5)) * 0.8, bz)
    })
    const done = plots.length > 0 && built.every((b) => b === 1), p = plots[at]
    if (!p) return
    if (share === 1 && built[MIDDLE] === 1) greet(t)
    if (done) {  // the city stands: he flies off
      flying ||= t
      const d = t - flying
      maker.group.position.set(2 + d * 2, d * d * 1.5, 4 - d * 2)
    } else {
      maker.group.position.set(p.x + 1.5, Math.abs(Math.sin(t * 2)) * 0.12, p.z + 2)
      maker.group.rotation.y = Math.atan2(p.x - maker.group.position.x, p.z - maker.group.position.z)
    }
  }
  let flying = 0
  // Only the links are left to do: Ariadne comes out of the middle keep and waves, again every 5 s until the city opens.
  let out: number | null = null
  function greet(t: number) {
    const s = t - (out ??= t), [x, z] = around(reduced ? 2.7 : Math.min(1, s / 0.8) * 2.7, FRONT)
    guide.group.visible = true
    guide.group.position.set(x, 0, z)
    if (!reduced) guide.wave(gesture((s - 0.8) % 5, 2.5), t)
  }
  const clock = new THREE.Clock()
  px.renderer.setAnimationLoop(() => {
    const t = reduced ? 1 : clock.getElapsedTime()
    shown += (share - shown) * (reduced ? 1 : 0.04)
    if (share - shown < 0.002) shown = share
    build(t)
    land.move(t)
    sky.drift(t)
    birds.forEach((b, i) => {
      const a = t * 0.12 + i * 2
      b.group.position.set(Math.sin(a) * 9, 7 + i, Math.cos(a) * 9)
      b.group.rotation.y = a + Math.PI / 2
      b.flap(t + i)
    })
    maker.wings.forEach((w, i) => { w.rotation.y = (i ? 1 : -1) * (0.35 + Math.sin(t * (flying ? 12 : 2)) * 0.15) })  // left wing, then right
    px.render(scene, camera)
  })

  return {
    setBuilt: (s) => { share = s },
    dispose() {
      px.renderer.setAnimationLoop(null)
      observer.disconnect()
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return
        o.geometry.dispose()
        o.material.dispose()
      })
      px.dispose()
    },
  }
}
