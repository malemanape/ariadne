import * as THREE from 'three'
import { expect, it } from 'vitest'
import { island, styleOf, STYLES, tree, TREE_KINDS, underside } from './island'
import { seedOf } from './layout'

const picture = (o: THREE.Object3D) => {  // every corner of every mesh, as one string
  const out: number[] = []
  o.updateMatrixWorld(true)
  o.traverse((m) => { if (m instanceof THREE.Mesh) out.push(...m.matrixWorld.elements, ...(m.geometry.attributes.position.array as Float32Array)) })
  return out.map((n) => n.toFixed(3)).join()
}

it('grows the same island from the same folder, every time, and another from another', () => {
  expect(picture(island(5, seedOf('src')).group)).toBe(picture(island(5, seedOf('src')).group))
  expect(picture(island(5, seedOf('src')).group)).not.toBe(picture(island(5, seedOf('docs')).group))
})

it('gives each folder one underside style, and uses all four', () => {
  const folders = Array.from({ length: 40 }, (_, i) => `packages/p${i}/src`)
  expect(new Set(folders.map((f) => styleOf(seedOf(f))))).toEqual(new Set(STYLES))
})

it('hangs the rock below the plaza and no wider than it, whatever the style', () => {
  for (const r of [3, 6, 14]) for (const style of STYLES) {
    const { rock, detail } = underside(r, r * 31, style), b = new THREE.Box3().setFromObject(rock)
    expect(b.max.y).toBeLessThan(0)
    expect(b.min.y).toBeGreaterThan(-18)  // chunky, not a spike
    expect(Math.max(b.max.x, b.max.z, -b.min.x, -b.min.z)).toBeLessThan(r + 0.5)
    expect(detail.children.length).toBeGreaterThan(0)
  }
})

it('has six kinds of tree, each cheap to draw', () => {
  for (const kind of TREE_KINDS) {
    const t = tree(0, 0, 1, 7, kind)
    expect(new THREE.Box3().setFromObject(t).max.y).toBeGreaterThan(1.2)
    expect(t.children.length).toBeLessThan(6)
  }
})
