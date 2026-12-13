import * as THREE from 'three'
import { expect, it } from 'vitest'
import { fade } from './fade'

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
