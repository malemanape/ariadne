import * as THREE from 'three'
import { expect, it } from 'vitest'
import { bake } from './bake'
import { gaps, horizonAt, seaDepth } from './sky'

it('moves the horizon down the screen as the camera looks flatter', () => {
  const at = [10, 30, 45, 60].map((deg) => horizonAt((deg * Math.PI) / 180))
  expect([...at].sort((a, b) => a - b)).toEqual(at)
  expect(at[0]).toBeLessThan(0.7)
  expect(at[3]).toBeGreaterThan(1)  // from high up there is only the sea
})

it('puts clouds only where no island is near, and the sea below any of them', () => {
  const islands = [{ x: 0, z: 0, r: 6 }, { x: 20, z: 4, r: 9 }, { x: -14, z: 12, r: 4 }]
  const spots = gaps(islands, 45, 5)
  expect(spots.length).toBeGreaterThan(2)
  for (const s of spots) for (const i of islands) expect(Math.hypot(s.x - i.x, s.z - i.z)).toBeGreaterThan(i.r + 9)
  expect(seaDepth(200)).toBeGreaterThan(seaDepth(40))
})

it('bakes many meshes into one per material, where they stood', () => {
  const red = new THREE.MeshBasicMaterial(), blue = new THREE.MeshBasicMaterial(), g = new THREE.Group(), inner = new THREE.Group()
  g.position.set(100, 0, 0)  // kept on the result, not baked in
  inner.position.x = 5
  inner.add(new THREE.Mesh(new THREE.BoxGeometry(), red), new THREE.Mesh(new THREE.IcosahedronGeometry(1), blue))
  g.add(inner, new THREE.Mesh(new THREE.BoxGeometry(), red))
  const was = new THREE.Box3().setFromObject(g), out = bake(g)
  expect(out.children).toHaveLength(2)
  const now = new THREE.Box3().setFromObject(out)
  expect(now.min.distanceTo(was.min)).toBeLessThan(1e-3)
  expect(now.max.distanceTo(was.max)).toBeLessThan(1e-3)
})
