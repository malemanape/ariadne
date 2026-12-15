import type { Mesh, MeshLambertMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { blueprintOffice, bridge, dyeworks, guildhall, house, pennant, STONE_R, stones, theatre, trainingYard, vault, windmill, workshop } from './builders'

describe('buildings by job', () => {
  it('build, each with a height and facing the camera', () => {
    for (const b of [guildhall(4), blueprintOffice(), vault(), windmill(), theatre(), dyeworks(), trainingYard(2)]) {
      expect(b.height).toBeGreaterThan(0.5)
      expect(b.group.children.length).toBeGreaterThan(3)
      expect(b.group.rotation.y).toBeCloseTo(Math.PI / 4)
    }
    expect(windmill().spin).toBeDefined()
  })

  it('give a house the same roof every time, and a street of them several colours', () => {
    const roof = (seed: number) => house(seed).group.children.map((c) => ((c as Mesh).material as MeshLambertMaterial).color.getHexString()).join()
    expect(roof(5)).toBe(roof(5))
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(roof)).size).toBeGreaterThan(2)
    for (const b of [workshop(), house(1)]) expect(b.windows).toHaveLength(1)  // a window to light
  })

  it('fly an unlit pennant, so its colour reads exactly', () => {
    expect(pennant('#41a6f6').flag.material).toMatchObject({ type: 'MeshBasicMaterial' })
  })
})

describe('ways through the air', () => {
  const pts: [number, number][] = [[0, 0], [5, 4], [10, 0]]
  it('run a bridge and stepping stones from the first point to the last, through the corners', () => {
    for (const { path } of [bridge(pts, 'wood'), stones(pts)]) {
      expect([path[0].x, path[0].z]).toEqual([expect.closeTo(0), expect.closeTo(0)])
      expect([path[path.length - 1].x, path[path.length - 1].z]).toEqual([expect.closeTo(10), expect.closeTo(0)])
      expect(Math.max(...path.map((p) => p.z))).toBeGreaterThan(3)  // it bends out to the corner
    }
  })

  it('lay the stones flat at plaza height, close enough to walk', () => {
    const { group } = stones([[0, 0], [10, 0]])
    expect(new Set(group.children.map((s) => s.position.y)).size).toBe(1)
    const xs = group.children.map((s) => s.position.x)
    xs.slice(1).forEach((x, i) => expect(x - xs[i] - STONE_R * 2).toBeLessThan(0.4))
  })
})
