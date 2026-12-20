// A huge repo: regions first, then one region's archipelago. No WebGL in jsdom, so both scenes are stand-ins.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Graph3D from './Graph3D'
import { regionsOf } from './three/layout'
import { jumpsOf, type Jump } from './three/regions'
import type { CityOptions, RepoMap } from './three/scene'

const { built, regionMap } = vi.hoisted(() => ({
  built: [] as { files: string[]; opts: CityOptions; city: Record<string, ReturnType<typeof vi.fn>> }[],
  regionMap: { open: vi.fn(), setThread: vi.fn(), setMood: vi.fn(), steer: vi.fn(), setPresenting: vi.fn(), dispose: vi.fn(), onOpen: (() => {}) as (path: string) => void },
}))
vi.mock('./three/scene', () => ({
  createCity: (_: unknown, map: RepoMap, opts: CityOptions) => {
    const city = new Proxy({ islands: [] as unknown, view: (() => ({ x: 0, z: 0, w: 1, h: 1 })) as unknown } as Record<string, ReturnType<typeof vi.fn>>, { get: (o, k: string) => (o[k] ??= vi.fn()) })
    built.push({ files: map.files.map((f) => f.path), opts, city })
    return city
  },
}))
vi.mock('./three/regions', async (real) => ({
  ...await real<typeof import('./three/regions')>(),
  createRegions: (_: unknown, __: unknown, o: { onOpen: (p: string) => void }) => Object.assign(regionMap, { onOpen: o.onOpen }),
}))

const file = (path: string) => ({ id: path, path, lines: 1, sections: [] })
const MAP: RepoMap = {
  files: ['apps', 'libs'].flatMap((d) => Array.from({ length: 800 }, (_, i) => file(`${d}/p${i % 9}/f${i}.py`))),
  code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [],
}
const at = (file_path: string) => ({ node_id: file_path, file_path })
// The scenes wait for a painted frame (afterPaint); here frames come at once, so each step reads in order.
vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => { paint(0); return 0 })

it('splits only a huge repo into regions, one per top folder, the biggest first and none overlapping', () => {
  expect(regionsOf(MAP.files.slice(0, 1500))).toEqual([])
  const regions = regionsOf([...MAP.files, file('README.md'), file('libs/extra.py')])
  expect(regions.map((r) => [r.name, r.files.length])).toEqual([['libs/', 801], ['apps/', 800], ['/', 1]])
  for (const a of regions) for (const b of regions) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.r + b.r)
  expect(regionsOf(Array.from({ length: 2000 }, (_, i) => file(`src/f${i}.py`)))).toEqual([])  // nothing to split by
})

it('counts the steps a thread makes in each region it jumps to', () => {
  const of = (p: string) => p.split('/')[0]
  expect(jumpsOf(['a/1', 'a/2', 'b/1', 'b/2', 'a/3'].map(at), of, 3)).toEqual<Jump[]>([
    { from: 'a', to: 'b', label: '2 steps: 3 to 4', walked: true }, { from: 'b', to: 'a', label: '1 step: 5', walked: false },
  ])
})

it('opens a region as its own archipelago, goes back out with Esc, and follows a step or a search into another', () => {
  localStorage.clear()
  const thread = [at('apps/p0/f0.py'), at('libs/p1/f1.py')]
  const view = (more: { step?: number; jump?: { id: string; n: number } } = {}) => <Graph3D repoId="r" map={MAP} thread={thread} heat={null} onSelect={() => {}} {...more} />
  const { rerender } = render(view())
  const crumbs = () => screen.getByRole('navigation', { name: 'Where you are' }).textContent
  expect(crumbs()).toBe('Regions')
  expect(regionMap.setThread).toHaveBeenLastCalledWith([{ from: 'apps', to: 'libs', label: '1 step: 2', walked: true }])
  expect(built).toHaveLength(0)
  act(() => regionMap.onOpen('libs'))
  expect(crumbs()).toBe('Regions›libs/')
  expect(built.at(-1)!.files).toHaveLength(800)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(crumbs()).toBe('Regions')
  rerender(view({ step: 1 }))
  expect(crumbs()).toBe('Regions›apps/')
  rerender(view({ step: 2 }))
  expect(crumbs()).toBe('Regions›libs/')
  const jump = { id: 'apps/p3/f3.py', n: 1 }
  rerender(view({ step: 2, jump }))
  expect(crumbs()).toBe('Regions›apps/')
  expect(built.at(-1)!.city.enter).toHaveBeenCalledWith('apps/p3/f3.py', undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Regions' }))
  act(() => regionMap.onOpen('apps'))  // chosen by hand: the old search isn't replayed
  expect(built.at(-1)!.city.enter).not.toHaveBeenCalled()
})
