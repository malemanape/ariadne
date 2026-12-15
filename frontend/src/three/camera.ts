// How the camera moves: drag pans like a map, the wheel zooms to the pointer, turns come in 45° steps, and the tilt
// never goes under the islands. Flights are timed glides; with reduced motion they are cuts with a short fade.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Move } from '../moves'

const { degToRad } = THREE.MathUtils
export const TURN = Math.PI / 4, FLY_S = 0.6, NUDGE_S = 0.25
const PAN = 0.14, ZOOM = 1.35  // per press: a share of the view, a factor

type Pose = { target: THREE.Vector3; offset: THREE.Spherical; zoom: number }

export function createEye(camera: THREE.OrthographicCamera, el: HTMLElement, reduced: boolean) {
  const controls = new OrbitControls(camera, el)
  controls.enableDamping = !reduced
  controls.screenSpacePanning = false  // along the ground
  controls.zoomToCursor = true
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
  controls.minZoom = 0.3
  controls.minPolarAngle = degToRad(30)  // a tilt of 25° to 60° above the horizon
  controls.maxPolarAngle = degToRad(65)

  const angle = () => camera.position.clone().sub(controls.target)
  const pose = (): Pose => ({ target: controls.target.clone(), offset: new THREE.Spherical().setFromVector3(angle()), zoom: camera.zoom })
  let glide: { from: Pose; to: Pose; start: number; time: number; then?: () => void } | null = null
  const put = (p: Pose) => {
    controls.target.copy(p.target)
    camera.position.setFromSpherical(p.offset).add(p.target)
    camera.zoom = p.zoom
    camera.updateProjectionMatrix()
  }
  const stop = () => { glide = null }
  controls.addEventListener('start', stop)  // a drag takes over from a glide

  function go(to: Pose, time: number, then?: () => void) {
    to.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, to.zoom))
    const from = pose()
    from.offset.theta = to.offset.theta + Math.atan2(Math.sin(from.offset.theta - to.offset.theta), Math.cos(from.offset.theta - to.offset.theta))  // the short way round
    if (reduced) {
      put(to)
      if (time >= FLY_S) el.animate?.([{ opacity: 0 }, { opacity: 1 }], 200)
    }
    glide = { from, to, start: performance.now(), time: reduced ? 0 : time, then }
  }
  const aim = (target: THREE.Vector3, zoom: number, offset: THREE.Vector3, time = FLY_S, then?: () => void) =>
    go({ target: target.clone(), offset: new THREE.Spherical().setFromVector3(offset), zoom }, time, then)

  // Where a nudge starts: the end of the one still running, so quick presses add up.
  const base = (): Pose => (glide ? { target: glide.to.target.clone(), offset: glide.to.offset.clone(), zoom: glide.to.zoom } : pose())
  function nudge(move: Exclude<Move, 'home' | 'back'>, then?: () => void) {
    const to = base()
    if (move === 'zoom-in') to.zoom *= ZOOM
    else if (move === 'zoom-out') to.zoom /= ZOOM
    else if (move === 'turn-left' || move === 'turn-right') to.offset.theta = (Math.round(to.offset.theta / TURN) + (move === 'turn-left' ? -1 : 1)) * TURN
    else {
      const step = ((camera.top - camera.bottom) / to.zoom) * PAN, { theta } = to.offset
      const [right, away] = { 'pan-left': [-1, 0], 'pan-right': [1, 0], 'pan-up': [0, 1.4], 'pan-down': [0, -1.4] }[move]  // the ground runs away from a tilted camera
      to.target.x += (Math.cos(theta) * right - Math.sin(theta) * away) * step
      to.target.z += (-Math.sin(theta) * right - Math.cos(theta) * away) * step
    }
    go(to, move.startsWith('turn') ? FLY_S / 1.5 : NUDGE_S, then)
  }

  // Never lose the city: the point you look at stays over it.
  let reach = Infinity
  function tick() {
    if (glide) {
      const { from, to, start, time, then } = glide
      const u = time ? Math.min(1, (performance.now() - start) / 1000 / time) : 1, k = 1 - (1 - u) ** 3
      const mix = (a: number, b: number) => a + (b - a) * k
      put({
        target: from.target.clone().lerp(to.target, k),
        offset: new THREE.Spherical(mix(from.offset.radius, to.offset.radius), mix(from.offset.phi, to.offset.phi), mix(from.offset.theta, to.offset.theta)),
        zoom: from.zoom * (to.zoom / from.zoom) ** k,
      })
      if (u === 1) {
        glide = null
        then?.()
      }
    }
    const { x, z } = controls.target, over = Math.hypot(x, z) / reach
    if (over > 1) {
      const back = new THREE.Vector3(x / over - x, 0, z / over - z)
      controls.target.add(back)
      camera.position.add(back)
    }
    controls.update()
  }
  return { controls, aim, nudge, stop, tick, angle, setReach(r: number) { reach = r }, get moving() { return glide !== null } }
}
export type Eye = ReturnType<typeof createEye>
