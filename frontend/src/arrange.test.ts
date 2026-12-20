import { describe, expect, it } from 'vitest'
import { H, landmarks, layoutGraph, loners, shortNames, spread, W } from './arrange'

const file = (path: string) => ({ id: path, kind: 'file', name: path, path, start_line: 1, end_line: 9 })
const edge = (source_id: string, target_id: string) => ({ source_id, target_id })

describe('2D layout', () => {
  it('puts files in their folder, every card inside its group, none overlapping', () => {
    const nodes = ['pkg/__init__.py', 'pkg/a.py', 'pkg/b.py', 'pkg/sub/c.py', 'README.md', 'docs/x.md', 'docs/y.md'].map(file)
    const g = layoutGraph(nodes, [edge('pkg/__init__.py', 'pkg/a.py'), edge('pkg/a.py', 'pkg/sub/c.py')], 'file')
    expect(g.groups.map((x) => x.name).sort()).toEqual(['Top folder', 'docs', 'pkg', 'pkg/sub'])
    for (const n of g.nodes) {
      const box = g.groups.find((x) => x.id === n.path.split('/').slice(0, -1).join('/'))!
      expect(n.x >= box.x && n.y >= box.y && n.x + W <= box.x + box.w && n.y + H <= box.y + box.h).toBe(true)
    }
    const hit = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < W && Math.abs(a.y - b.y) < H
    expect(g.nodes.some((a, i) => g.nodes.some((b, j) => i < j && hit(a, b)))).toBe(false)
  })

  it('names the entry file first, then up to 10 of the most connected; a shared file name gets its folder', () => {
    const nodes = ['pkg/__init__.py', 'pkg/core.py', 'app.py', ...Array.from({ length: 12 }, (_, i) => `pkg/m${i}.py`)].map(file)
    const edges = nodes.slice(3).map((n) => edge(n.id, 'pkg/core.py'))
    const marks = landmarks(nodes, edges)
    expect(marks.slice(0, 2)).toEqual(['app.py', 'pkg/core.py'])
    expect(marks).toHaveLength(11)
    expect(shortNames([file('a/util.py'), file('b/util.py'), file('b/x.py')])).toEqual(new Map([['a/util.py', 'a/util.py'], ['b/util.py', 'b/util.py'], ['b/x.py', 'x.py']]))
  })

  it('names every card of a small folder that has no landmark, like a docs folder with one file', () => {
    const nodes = ['pkg/a.py', 'pkg/b.py', 'docs/index.md', 'big/1.py', 'big/2.py', 'big/3.py', 'big/4.py'].map(file)
    expect(loners(nodes, 'file', ['pkg/a.py'])).toEqual(['docs/index.md'])
  })

  it('moves a name that would cover another', () => {
    const out = spread([{ id: 'a', x: 0, y: 0, w: 50, h: 20 }, { id: 'b', x: 10, y: 5, w: 50, h: 20 }, { id: 'c', x: 200, y: 0, w: 50, h: 20 }])
    expect(out.map((t) => t.y)).toEqual([0, 25, 0])
  })
})
