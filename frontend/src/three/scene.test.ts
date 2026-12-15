// The real city without WebGL: the pixel renderer is a stand-in, and `frames` runs the loop by hand.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as THREE from 'three'
import type { Place, RepoMap } from './scene'

let loop: (() => void) | null = null
let seen: { scene: THREE.Scene; camera: THREE.OrthographicCamera }
vi.mock('./pixel', () => ({
  createPixelRenderer: (box: HTMLElement) => {
    const domElement = box.appendChild(document.createElement('canvas'))
    return { renderer: { domElement, setAnimationLoop: (f: () => void) => { loop = f } }, resize() {}, setEdge() {}, dispose() {}, render: (scene: THREE.Scene, camera: THREE.OrthographicCamera) => { seen = { scene, camera } } }
  },
}))
const { createCity } = await import('./scene')

const file = (path: string, floors = 1) => ({ id: path, path, lines: 9, sections: Array.from({ length: floors }, (_, i) => ({ class: i ? { id: `${path}#${i}`, name: `C${i}` } : null, functions: [{ id: `${path}#f${i}`, name: `f${i}` }] })) })
const repo = (paths: string[], imports: [string, string][] = []): RepoMap => ({
  files: paths.map((p, i) => file(p, (i % 3) + 1)), imports: imports.map(([source_id, target_id]) => ({ source_id, target_id })),
  code: [], documented: [], decorated: [], overloads: [], routes: [], calls: [], inherits: [], links: [], embeds: [],
})
const PATHS = ['main.py', 'README.md', ...['a', 'b', 'c', 'd', 'e'].map((f) => `src/${f}.py`), ...['x', 'y', 'z', 'w'].map((f) => `lib/${f}.py`)]

const open: { dispose: () => void }[] = []
function build(map = repo(PATHS, [['src/a.py', 'lib/x.py']]), reduced = false) {
  const box = document.body.appendChild(document.createElement('div')), places: Place[] = [], onPick = vi.fn()
  const city = createCity(box, map, { reduced, onPick, onHover: () => {}, onPlace: (p) => places.push(p) })
  open.push(city)
  return { box, city, places, onPick }
}
// Half a second a frame, so a fade and the glide after it are done in a few.
const frames = (n = 6) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(500); loop!() } }
const stops = (box: HTMLElement) => [...box.querySelectorAll<HTMLButtonElement>('[role="group"] button')]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'Date', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as never)  // the sky's canvas
})
afterEach(() => {
  for (const c of open.splice(0)) c.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('starts still, turns in 45° steps, zooms, and comes home', () => {
  const { city } = build()
  frames(3)
  const at = () => seen.camera.position.clone()
  const start = at(), facing = () => Math.atan2(seen.camera.position.x, seen.camera.position.z)
  frames(4)
  expect(at().distanceTo(start)).toBeLessThan(1e-6)  // no auto-rotate
  city.steer('turn-right')
  city.steer('turn-right')  // quick presses add up
  frames()
  expect(facing()).toBeCloseTo(Math.PI * 0.75)
  city.steer('zoom-in')
  frames()
  expect(seen.camera.zoom).toBeGreaterThan(1.2)
  for (let i = 0; i < 60; i++) city.steer('pan-right')
  frames()
  expect(Math.hypot(city.view().x, city.view().z)).toBeLessThan(200)  // it can't lose the city
  city.steer('home')
  frames()
  expect(at().distanceTo(start)).toBeLessThan(1e-3)
  expect(seen.camera.zoom).toBeCloseTo(1)
})

it('hides the greenery with less scenery, and keeps every building', () => {
  const { city } = build()
  const shown = () => {
    let files = 0, all = 0
    seen.scene.traverseVisible((o) => { all++; if (o.userData.fileId) files++ })
    return { files, all }
  }
  frames(1)
  const before = shown()
  city.setScenery(false)
  const after = shown()
  expect(after.files).toBe(PATHS.length)
  expect(after.all).toBeLessThan(before.all)
  city.setScenery(true)
  expect(shown()).toEqual(before)
})

it('goes through islands, then buildings, with Tab, and comes back to where it was', () => {
  const { box, places, city, onPick } = build()
  const labels = stops(box).map((b) => b.getAttribute('aria-label'))
  expect(labels).toHaveLength(3)
  expect(labels).toEqual(expect.arrayContaining(['Fly to src: 5 files', 'Fly to lib: 4 files']))
  const src = stops(box).find((b) => b.textContent === 'src')!
  src.focus()
  src.click()
  expect(places.at(-1)).toEqual({ island: 'src', file: null, floor: null })
  expect(stops(box)).toHaveLength(5)
  expect(stops(box)).toContain(document.activeElement)  // the focus came along
  ;(document.activeElement as HTMLElement).click()
  expect(onPick).toHaveBeenCalledTimes(1)
  frames()
  city.back()
  expect(document.activeElement?.textContent).toBe('src')
})
