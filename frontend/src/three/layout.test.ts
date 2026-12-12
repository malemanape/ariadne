import { describe, expect, it } from 'vitest'
import { layout, SLOT } from './layout'

const refs = (paths: string[]) => paths.map((path) => ({ id: path, path }))
const byPath = (paths: string[]) => new Map(layout(refs(paths)).map((i) => [i.path, i]))

describe('layout', () => {
  it('collapses single-child chains and starts where the code is', () => {
    const islands = byPath(['src/main/java/com/acme/App.java', 'src/main/java/com/acme/Util.java'])
    expect([...islands.keys()]).toEqual(['src/main/java/com/acme'])
    expect(islands.get('src/main/java/com/acme')!.files.map((f) => f.path).sort()).toEqual(['src/main/java/com/acme/App.java', 'src/main/java/com/acme/Util.java'])
  })

  it('makes islands two levels deep and walled districts below', () => {
    const islands = byPath(['README.md', 'app/main.py', 'app/api/deps.py', 'app/api/v1/items.py', 'app/api/v1/admin/users.py'])
    expect([...islands.keys()]).toEqual(['', 'app', 'app/api'])
    const api = islands.get('app/api')!
    expect(api.parent).toBe('app')
    expect(api.districts.map((d) => [d.name, d.files.map((f) => f.path)])).toEqual([['v1', ['app/api/v1/admin/users.py', 'app/api/v1/items.py']]])
    expect(islands.get('app')!.parent).toBe('')
  })

  it('puts the front door at the centre of its island', () => {
    const isl = byPath(['pkg/core.py', 'pkg/__init__.py', 'pkg/utils.py']).get('pkg')!
    expect(isl.frontDoor).toBe('pkg/__init__.py')
    expect(isl.files[0]).toMatchObject({ path: 'pkg/__init__.py', x: 0, z: 0 })
  })

  it('never overlaps buildings or islands, and lays a repo out the same way every time', () => {
    const paths = Array.from({ length: 40 }, (_, i) => `d${i % 6}/sub${i % 3}/f${i}.py`).concat(['setup.py', 'docs/index.md'])
    const islands = layout(refs(paths))
    for (const isl of islands) {
      const spots = [...isl.files.map((f) => ({ ...f, r: SLOT })), ...isl.districts]
      for (const a of spots) {
        expect(Math.hypot(a.x, a.z) + a.r).toBeLessThanOrEqual(isl.r)
        for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(a.r + b.r)
      }
      for (const o of islands) if (o !== isl) expect(Math.hypot(isl.x - o.x, isl.z - o.z)).toBeGreaterThanOrEqual(isl.r + o.r)
    }
    expect(layout(refs(paths))).toEqual(islands)
    expect(islands.flatMap((i) => [...i.files, ...i.districts.flatMap((d) => d.files)]).length).toBe(paths.length)
  })
})
