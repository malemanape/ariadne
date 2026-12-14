import { describe, expect, it } from 'vitest'
import { buildingFor, buildingLabel, buildingOf, connections, gateAngles, layout, pennantOf, route, SLOT, squareKeeps, type Category } from './layout'
import { C } from './palette'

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

describe('connections', () => {
  it('imports within an island are roads; across islands one bridge per pair, by count', () => {
    const paths = ['a/x.py', 'a/y.py', 'b/z.py', 'c/w.py']
    const islands = layout(refs(paths))
    const imports = [
      { source_id: 'a/x.py', target_id: 'a/y.py' },
      { source_id: 'a/x.py', target_id: 'b/z.py' },
      ...Array.from({ length: 4 }, () => ({ source_id: 'b/z.py', target_id: 'c/w.py' })),
      ...Array.from({ length: 11 }, () => ({ source_id: 'c/w.py', target_id: 'a/y.py' })),
      { source_id: 'gone.py', target_id: 'a/x.py' },
    ]
    const { roads, bridges } = connections(islands, imports)
    expect(roads).toEqual([imports[0]])
    expect(bridges.map((b) => [b.a, b.b, b.count, b.kind])).toEqual([['a', 'b', 1, 'rope'], ['b', 'c', 4, 'wood'], ['a', 'c', 11, 'stone']])
  })
})

describe('route', () => {
  it('takes the fewest bridges, in walking order, or none when nothing joins them', () => {
    const [ab, bc, cd, ad] = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']].map(([a, b]) => ({ a, b }))
    expect(route('a', 'c', [ab, bc])).toEqual([{ bridge: ab, from: 'a' }, { bridge: bc, from: 'b' }])
    expect(route('a', 'd', [ab, bc, cd, ad])).toEqual([{ bridge: ad, from: 'a' }])
    expect([route('a', 'x', [ab]), route('a', 'a', [ab])]).toEqual([[], []])
  })
})

describe('gateAngles', () => {
  it('keeps gates apart, close to the side they want, in the order given', () => {
    expect(gateAngles([2, 0], 10)).toEqual([2, 0])
    const [a, b, c] = gateAngles([1, 1, 1], 10)
    expect([a, b, c]).toEqual([expect.closeTo(0.72), expect.closeTo(1), expect.closeTo(1.28)])
  })

  it('spreads them evenly when the rim is full', () => {
    const all = gateAngles(Array(8).fill(0), 3)
    expect(all.map((a) => a - all[0])).toEqual(all.map((_, i) => expect.closeTo((i * Math.PI) / 4)))
  })
})

describe('buildings', () => {
  it('pick a building per file kind', () => {
    const cases: [string, string][] = [['app/main.py', 'keep'], ['docs/intro.md', 'library'], ['README', 'library'], ['skills/pdf/SKILL.md', 'skill'],
      ['pyproject.toml', 'workshop'], ['.github/ci.yml', 'workshop'], ['LICENSE', 'house'], ['img/logo.png', 'crate'], ['vendor/lib/', 'dock']]
    expect(cases.map(([p]) => [p, buildingOf(p)])).toEqual(cases)
  })

  it('follow the category from /map, and the file name when there is none', () => {
    const cases: [{ path: string; category?: Category }, string][] = [
      [{ path: 'cmd/util.go', category: 'functions' }, 'hall'], [{ path: 'src/types.d.ts', category: 'types' }, 'office'],
      [{ path: 'db/schema.sql', category: 'data' }, 'vault'], [{ path: 'deploy.sh', category: 'scripts' }, 'windmill'],
      [{ path: 'index.html', category: 'pages' }, 'theatre'], [{ path: 'app.css', category: 'styles' }, 'dyeworks'],
      [{ path: 'tests/test_a.py', category: 'tests' }, 'yard'], [{ path: 'a.py', category: 'classes' }, 'keep'],
      [{ path: 'skills/x/SKILL.md', category: 'docs' }, 'skill'], [{ path: 'a.md', category: 'docs' }, 'library'],
      [{ path: 'logo.png', category: 'other' }, 'crate'], [{ path: 'a.py' }, 'keep'],
    ]
    expect(cases.map(([f]) => [f, buildingFor(f)])).toEqual(cases)
  })

  it('say what a building is, what it holds and its language', () => {
    expect(buildingLabel({ path: 'cmd/util.go', category: 'functions' })).toBe('Guild hall · functions only · Go')
    expect(buildingLabel({ path: 'docs/a.md', category: 'docs' })).toBe('Library · docs')
    expect([pennantOf('src/App.tsx')?.color, pennantOf('Makefile')?.language, pennantOf('a.md')]).toEqual([C.sky, 'Bash', null])
  })

  it('make an island square when most of its code is Java-style', () => {
    expect(squareKeeps(['A.java', 'B.kt', 'build.py', 'README.md'])).toBe(true)
    expect(squareKeeps(['a.py', 'B.java'])).toBe(false)
    expect(squareKeeps(['README.md'])).toBe(false)
  })

  it('give a submodule its own island', () => {
    expect(layout(refs(['setup.py', 'vendor/lib/'])).map((i) => [i.path, i.files.map((f) => f.path)])).toEqual([['', ['setup.py']], ['vendor/lib', ['vendor/lib/']]])
  })
})

describe('skills', () => {
  it('put SKILL.md at the centre of its compound', () => {
    expect(layout(refs(['skills/pdf/fill.py', 'skills/pdf/SKILL.md']))[0].frontDoor).toBe('skills/pdf/SKILL.md')
  })
})
