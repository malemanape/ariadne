import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as THREE from 'three'

// No WebGL here: the pixel renderer is a stand-in, and `frames` runs the loop by hand.
let loop: () => void
let scene: THREE.Scene
vi.mock('./pixel', () => ({
  createPixelRenderer: () => ({ renderer: { setAnimationLoop: (f: () => void) => { loop = f } }, resize() {}, dispose() {}, render: (s: THREE.Scene) => { scene = s } }),
}))
const { builtOf, createStage } = await import('./stage')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'Date'] })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const frames = (n: number) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(50); loop() } }

it('the city rises one keep after another', () => {
  expect(builtOf(0, 4)).toEqual([0, 0, 0, 0])
  expect(builtOf(0.375, 4)).toEqual([1, 0.5, 0, 0])
  expect(builtOf(1, 4)).toEqual([1, 1, 1, 1])
})

// Every way her parts are turned over the next `n` frames: more than one means she moves.
const ariadne = () => scene.getObjectByName('ariadne')!
const poses = (n: number) => new Set(Array.from({ length: n }, () => { frames(1); return ariadne().children.map((o) => o.rotation.z.toFixed(3)).join() }))

it('Ariadne comes out and waves once the city stands, not before', () => {
  const stage = createStage(document.createElement('div'), 'indexing', { reduced: false })
  stage.setBuilt(0.9)
  frames(200)
  expect(ariadne().visible).toBe(false)
  stage.setBuilt(1)
  frames(1)
  expect(ariadne().visible).toBe(true)
  expect(poses(60).size).toBeGreaterThan(10)
  frames(8)  // her arm comes down
  expect(poses(20).size).toBe(1)  // a rest between two waves
  expect(poses(60).size).toBeGreaterThan(10)
  stage.dispose()
})

it('she only stands there with reduced motion', () => {
  const stage = createStage(document.createElement('div'), 'indexing', { reduced: true })
  stage.setBuilt(1)
  frames(1)
  expect(ariadne().visible).toBe(true)
  const at = ariadne().position.clone()
  expect(at.length()).toBeCloseTo(2.7)  // in front of the keep, not in it
  expect(poses(100).size).toBe(1)
  expect(ariadne().position).toEqual(at)
  stage.dispose()
})
