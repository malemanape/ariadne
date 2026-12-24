import { describe, expect, it } from 'vitest'
import { flows, marks, stops, strands } from './marks'
import { C } from './palette'
import type { RepoMap } from './scene'

// a.py: top-level functions, then class A (floor 1); b.py: one floor; c.py: two floors.
const MAP: RepoMap = {
  files: [
    { id: 'a', path: 'a.py', lines: 9, sections: [{ class: null, functions: [{ id: 'fa', name: 'f' }] }, { class: { id: 'A', name: 'A' }, functions: [{ id: 'Am', name: 'm' }] }] },
    { id: 'b', path: 'b.py', lines: 9, sections: [{ class: null, functions: [{ id: 'fb', name: 'g' }] }] },
    { id: 'c', path: 'c.py', lines: 9, sections: [{ class: null, functions: [] }, { class: { id: 'Cc', name: 'C' }, functions: [] }] },
  ],
  code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [],
}

describe('stops', () => {
  it('puts each knot on the floor of the class that holds its step, or on the whole file', () => {
    const thread = [{ node_id: 'Am', file_path: 'a.py' }, { node_id: 'c', file_path: 'c.py' }, { node_id: 'x', file_path: 'gone.py' }]
    expect(stops(MAP, thread)).toEqual([{ file: 'a', floor: 1 }, { file: 'c', floor: null }, null])
  })
})

describe('strands', () => {
  it('runs from file to file, each way once, past what is not in the city', () => {
    const thread = (...paths: string[]) => paths.map((file_path) => ({ node_id: '', file_path }))
    expect(strands(MAP, [thread('a.py', 'a.py', 'gone.py', 'b.py', 'a.py'), thread('b.py', 'c.py'), thread('c.py')])).toEqual([['b', 'a'], ['b', 'c']])
    expect(strands(MAP, [])).toEqual([])
  })
})

describe('marks', () => {
  it('golden hour: each step lights the floor it reached, and Ariadne walks file to file', () => {
    const thread = [{ node_id: 'Am', file_path: 'a.py' }, { node_id: 'fa', file_path: 'a.py' }, { node_id: 'fb', file_path: 'b.py' }]
    const m = marks(MAP, { thread })
    expect(m.mood).toBe('golden')
    expect(m.floors).toEqual(new Map([['a', [1, 0]], ['b', [0]]]))
    expect([m.walk, m.visited]).toEqual([['a', 'b'], 'fb'])
    expect([marks(MAP, { thread, step: 0 }).yarn, m.yarn]).toEqual([1, expect.closeTo(0.3)])  // the ball shrinks as it unrolls
    expect(marks(MAP, { thread, step: 1 }).floors).toEqual(new Map([['a', [1]]]))
  })

  it('night: windows by commit count, bottom up', () => {
    const m = marks(MAP, { thread: [], heat: { 'a.py': 4, 'c.py': 2 } })
    expect(m.mood).toBe('night')
    expect(m.floors).toEqual(new Map([['a', [0, 1]], ['c', [0]]]))
    expect(m.warmth).toEqual(new Map([['a', 1], ['c', 0.5]]))
    expect([m.hottest, m.walk]).toEqual(['a', ['a']])  // Ariadne waits there with her lantern
  })

  it('dusk: the origin gets a thread ring and pulses, affected files impact rings and every floor', () => {
    const impact = { root: { path: 'b.py' }, affected: [{ path: 'c.py', hops: 2 }, { path: 'c.py', hops: 1 }] } as never
    const m = marks(MAP, { thread: [{ node_id: 'fa', file_path: 'a.py' }], impact })
    expect(m.mood).toBe('dusk')
    expect(m.rings).toEqual(new Map([['c', C.impact], ['b', C.thread]]))
    expect(m.floors).toEqual(new Map([['c', [0, 1]]]))
    expect([m.pulse, m.walk]).toEqual(['b', []])
    expect(m.hops).toEqual(new Map([['c', 1], ['b', 0]]))
  })

  it('golden hour with a pull request: rings on what it changes and may affect, light in every changed floor', () => {
    const change = { changed: [{ id: 'Am', path: 'a.py' }, { id: 'fb', path: 'b.py' }, { id: 'n', path: 'gone.py' }], affected: [{ id: 'Cc', path: 'c.py', hops: 1 }, { id: 'fa', path: 'a.py', hops: 1 }] }
    const m = marks(MAP, { thread: [{ node_id: 'fb', file_path: 'b.py' }], step: 1, change })
    expect([m.mood, m.walk]).toEqual(['golden', ['b']])  // the thread still runs
    expect(m.rings).toEqual(new Map([['c', C.impact], ['a', C.thread], ['b', C.thread]]))
    expect(m.floors).toEqual(new Map([['b', [0]], ['a', [1]]]))
  })

  it('two versions compared: a word and a ring for each file that differs', () => {
    const m = marks(MAP, { thread: [], versions: new Map([['a.py', 'added'], ['c.py', 'changed'], ['gone.py', 'removed']] as const) })
    expect(m.tags).toEqual(new Map([['a', 'added'], ['c', 'changed']]))
    expect(m.rings).toEqual(new Map([['a', C.lime], ['c', C.thread]]))
    expect([m.mood, m.walk]).toEqual(['golden', []])
  })

  it('beads flow from caller to callee', () => {
    const calls = [{ source_id: 'fb', target_id: 'Am' }]
    expect(flows({ ...MAP, calls })).toEqual(new Set(['b\na']))
  })
})
