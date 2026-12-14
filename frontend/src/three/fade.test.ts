import * as THREE from 'three'
import { expect, it } from 'vitest'
import { clearing, fade, MIST } from './fade'

it('clears the mist in about 900 ms, pushing out fast then fading; with reduced motion, a 200 ms fade only', () => {
  expect(clearing(0, false)).toEqual({ done: false, push: 0, opacity: MIST, sparks: false })
  const half = clearing(0.45, false)
  expect([half.push, half.sparks, half.done]).toEqual([0.75, true, false])
  expect(half.opacity).toBeLessThan(MIST / 2)
  expect(clearing(0.9, false)).toMatchObject({ done: true, push: 1, opacity: 0, sparks: false })
  expect(clearing(0.1, true)).toEqual({ done: false, push: 0, opacity: MIST / 2, sparks: false })
  expect(clearing(0.2, true).done).toBe(true)
})

it('fades with see-through copies, leaves shared materials alone, and gives them back', () => {
  const shared = new THREE.MeshLambertMaterial()
  const a = new THREE.Mesh(new THREE.BoxGeometry(), shared), b = new THREE.Mesh(new THREE.BoxGeometry(), shared)
  const g = new THREE.Group().add(a)
  const f = fade([g])
  f.set(0.5)
  expect(a.material).not.toBe(shared)
  expect([(a.material as THREE.Material).opacity, shared.opacity, b.material]).toEqual([0.5, 1, shared])
  f.set(0)
  expect(g.visible).toBe(false)
  f.set(1)
  expect([a.material, g.visible]).toEqual([shared, true])
})
