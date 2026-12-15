import { describe, expect, it } from 'vitest'
import { edgeAt, plan, type PlateFile } from './plate'

const files = (n: number, r = 2): PlateFile[] => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, path: `src/f${i}.ts`, r, h: 2 + ((i * 7) % 5) }))

describe('a small folder on its plate', () => {
  it('puts the entry in the middle and every other file on a lot of its own, on the board', () => {
    for (const n of [1, 2, 8, 9, 25]) {
      const list = files(n), p = plan(list, 'f0')
      expect(p.entry).toBe('f0')
      expect(p.lots[0]).toEqual({ id: 'f0', x: 0, z: 0 })
      expect(new Set(p.lots.map((l) => l.id)).size).toBe(n)
      for (const a of p.lots) {
        expect(Math.max(Math.abs(a.x), Math.abs(a.z)) + 2).toBeLessThanOrEqual(p.half)
        for (const b of p.lots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(4 - 1e-9)
      }
    }
  })

  it('keeps the park behind the entry free, tall buildings on the side corners and the lowest in front', () => {
    const list = files(8), p = plan(list, 'f0'), height = (id: string) => list.find((f) => f.id === id)!.h
    const at = (sx: number, sz: number) => p.lots.filter((l) => Math.sign(l.x) === sx && Math.sign(l.z) === sz)
    expect(at(-1, -1)).toEqual([])
    const sides = [...at(1, -1), ...at(-1, 1)].map((l) => height(l.id)), front = at(1, 1).map((l) => height(l.id))
    expect(Math.min(...sides)).toBeGreaterThanOrEqual(Math.max(...front))
  })

  it('is the same every time, whatever order the files come in, and stands without an entry', () => {
    expect(plan(files(12), 'f3')).toEqual(plan(files(12).reverse(), 'f3'))
    expect(plan(files(3), null).entry).toBe('f2')  // the tallest
    expect(plan([], null).lots).toEqual([])
  })

  it('plants no tree inside a building', () => {
    const p = plan(files(25), 'f0')
    for (const [x, z] of [...p.trees, ...p.beds]) for (const l of p.lots) expect(Math.hypot(l.x - x, l.z - z)).toBeGreaterThan(1.3)
  })
})

it('finds the edge of the plate in any direction', () => {
  expect(edgeAt(0, 10)).toEqual({ x: 0, z: 10, turn: 0 })
  const right = edgeAt(Math.PI / 2, 10)
  expect([right.x, right.z, right.turn]).toEqual([10, expect.closeTo(0), Math.PI / 2])
  const corner = edgeAt(Math.PI + 0.3, 10)
  expect([corner.z, corner.turn]).toEqual([-10, Math.PI])
})
