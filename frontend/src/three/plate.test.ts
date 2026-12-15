import { describe, expect, it } from 'vitest'
import { edgeAt, groupsOf, plan, type PlateFile } from './plate'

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

describe('a big folder on its plate', () => {
  const inFolders = (counts: Record<string, number>) => Object.entries(counts).flatMap(([dir, n]) => files(n).map((f) => ({ ...f, id: `${dir}${f.id}`, path: `src/${dir}${f.id}.ts` })))
  const apart = (a: { x: number; z: number; w: number }, b: { x: number; z: number; w: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) - (a.w + b.w) / 2

  it('gives each subfolder a district of its own, every building inside its curb', () => {
    const list = inFolders({ '': 5, 'ui/': 16, 'lib/': 12, 'routes/': 9 }), p = plan(list, 'f0', 'src')
    expect(p.districts.map((d) => `${d.name} ${d.files}`).sort()).toEqual(['lib/ 12', 'routes/ 9', 'this folder 4', 'ui/ 16'])
    expect(p.blocks).toEqual([])
    expect(p.lots).toHaveLength(list.length)
    for (const a of p.districts) for (const b of [...p.districts, p.park, { ...p.lots[0], w: 4 }]) if (a !== b) expect(apart(a, b)).toBeGreaterThanOrEqual(1)
    for (const l of p.lots.slice(1)) expect(p.districts.some((d) => Math.abs(l.x - d.x) <= d.w / 2 - 2 && Math.abs(l.z - d.z) <= d.w / 2 - 2)).toBe(true)
    expect(p.districts.every((d) => Math.abs(d.x) + d.w / 2 <= p.half && Math.abs(d.z) + d.w / 2 <= p.half)).toBe(true)
    expect(plan([...list].reverse(), 'f0', 'src')).toEqual(p)
  })

  it('splits a flat one by what its files are for, or by the alphabet when they are all alike', () => {
    const flat = files(40).map((f, i) => ({ ...f, job: i < 20 ? 'classes' : i < 38 ? 'tests' : 'config' }))
    expect(groupsOf(flat, 'src').map((g) => `${g.name} ${g.files.length}`)).toEqual(['classes 20', 'tests 18', 'the rest 2'])
    expect(groupsOf(files(30), 'src').map((g) => g.files.length)).toEqual([15, 15])
  })

  it('walls off the parts of a folder over 120 files, each smaller than the whole, until one fits a plate', () => {
    const p = plan(inFolders({ '': 2, 'ui/icons/': 150, 'lib/': 30 }), 'f0', 'src')
    expect(p.lots).toHaveLength(1)
    expect(p.blocks.map((b) => [b.name, b.ids.length, b.base]).sort()).toEqual([['lib/', 30, 'src/lib'], ['this folder', 1, 'src'], ['ui/', 150, 'src/ui']])
    let left = files(5000).map((f) => ({ ...f, path: `src/ui/icons/${f.id}.ts` })), base = 'src/ui'
    for (let depth = 0; left.length > 120; depth++) {
      const [b] = plan(left, null, base).blocks
      expect(b.ids.length).toBeLessThan(left.length)
      left = left.filter((f) => b.ids.includes(f.id))
      base = b.base
      expect(depth).toBeLessThan(5)
    }
  })
})

it('finds the edge of the plate in any direction', () => {
  expect(edgeAt(0, 10)).toEqual({ x: 0, z: 10, turn: 0 })
  const right = edgeAt(Math.PI / 2, 10)
  expect([right.x, right.z, right.turn]).toEqual([10, expect.closeTo(0), Math.PI / 2])
  const corner = edgeAt(Math.PI + 0.3, 10)
  expect([corner.z, corner.turn]).toEqual([-10, Math.PI])
})
