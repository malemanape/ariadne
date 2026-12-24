import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Graph3D from './Graph3D'
import type { CityOptions, RepoMap } from './three/scene'

const MAP: RepoMap = {
  files: [
    { id: 'a', path: 'app/a.py', lines: 9, sections: [{ class: null, functions: [{ id: 'f', name: 'f' }, { id: 'g', name: '_g' }] }] },
    { id: 'b', path: 'docs/b.md', lines: 2, sections: [] },
  ],
  code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [{ source_id: 'f', target_id: 'g' }], inherits: [], links: [], embeds: [],
}
let opts: CityOptions
const city = { enter: vi.fn(), flyTo: vi.fn(), back: vi.fn(), steer: vi.fn(), setScenery: vi.fn(), setPresenting: vi.fn(), focus: vi.fn(), follow: vi.fn(), setDesk: vi.fn(), setMood: vi.fn(), show: vi.fn(), setThread: vi.fn(), setKnots: vi.fn(), setStrands: vi.fn(), pinKnots: vi.fn(), keepOut: vi.fn(), setFocus: vi.fn(), pulse: vi.fn(), watch: vi.fn(), dispose: vi.fn(),
  setFog: vi.fn(), view: () => ({ x: 0, z: 0, w: 10, h: 10 }), islands: [{ path: 'app', name: 'app', x: 0, z: 0, r: 3 }, { path: 'docs', name: 'docs', x: 9, z: 0, r: 2 }] }
vi.mock('./three/scene', () => ({ createCity: (_: unknown, __: unknown, o: CityOptions) => { opts = o; return city } }))  // no WebGL in jsdom
vi.mock('./api', () => ({ api: () => Promise.resolve(MAP) }))

it('flies to an island, steps inside, and goes back one level at a time from the breadcrumb', async () => {
  localStorage.clear()
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  fireEvent.change(await screen.findByLabelText('Fly to an island'), { target: { value: 'docs' } })
  expect(city.flyTo).toHaveBeenCalledWith('docs')
  const crumbs = () => screen.getByRole('navigation', { name: 'Where you are' }).textContent
  expect(crumbs()).toBe('Archipelago')  // nothing above the archipelago
  expect(screen.getByRole('button', { name: 'Map · 0/2 files' })).toBeTruthy()  // folded at first on a narrow screen
  await waitFor(() => expect(city.setFog).toHaveBeenLastCalledWith(new Set(['docs'])))  // the island you start on is clear

  act(() => opts.onPlace!({ island: 'docs', file: 'b', floor: null }))
  expect(city.setFog).toHaveBeenLastCalledWith(new Set())  // opening a file clears its folder's mist
  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  expect(crumbs()).toBe('Archipelago›app›a.py›Functions')
  fireEvent.click(screen.getByRole('button', { name: 'app' }))
  expect(city.flyTo).toHaveBeenLastCalledWith('app')
  act(() => opts.onPlace!({ island: 'app', file: null, floor: null }))
  expect(screen.getByRole('button', { name: 'Map · 2/2 files' })).toBeTruthy()
  expect(screen.getByText('Opened app: 1 file')).toBeTruthy()  // announced
  fireEvent.keyDown(window, { key: 'Escape' })
  fireEvent.keyDown(window, { key: 'q' })
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }))
  expect(city.steer.mock.calls).toEqual([['back'], ['turn-left'], ['home']])
  fireEvent.click(screen.getByRole('button', { name: 'Map · 2/2 files' }))
  fireEvent.click(screen.getByRole('button', { name: 'Fly to docs' }))  // the corner map
  expect(city.flyTo).toHaveBeenLastCalledWith('docs')
})

it('explains how to move on the first visit only, then keeps that behind its button', async () => {
  localStorage.clear()
  const { unmount } = render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  expect(await screen.findByRole('region', { name: 'How to move' })).toBeTruthy()
  unmount()  // left without pressing Got it
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  const open = await screen.findByRole('button', { name: 'How to move' })
  expect(screen.queryByRole('region', { name: 'How to move' })).toBeNull()
  fireEvent.click(open)
  expect(screen.getByRole('region', { name: 'How to move' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
  expect(screen.queryByRole('region', { name: 'How to move' })).toBeNull()
})

it('remembers Simple view, presents from the toolbar, and shows only the scene while presenting', async () => {
  localStorage.clear()
  const onPresent = vi.fn()
  const { rerender } = render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} onPresent={onPresent} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Simple view' }))
  expect(city.setScenery).toHaveBeenLastCalledWith(false)
  expect(localStorage.getItem('ariadne.plain')).toBe('on')
  const present = screen.getByRole('button', { name: /Present/ })
  expect(present.getAttribute('aria-keyshortcuts')).toBe('P')
  fireEvent.click(present)
  expect(onPresent).toHaveBeenCalled()
  rerender(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} onPresent={() => {}} presenting />)
  expect(city.setPresenting).toHaveBeenLastCalledWith(true)
  expect(screen.queryAllByRole('button')).toEqual([])
})

it('keeps the legend folded away, shows every call on request, and follows the step being played', async () => {
  const thread = [{ node_id: 'f', file_path: 'app/a.py', kind: 'function', name: 'f' }, { node_id: 'g', file_path: 'app/a.py', kind: 'function', name: '_g' }]
  render(<Graph3D repoId="r" thread={thread} step={2} heat={null} selectedId="g" onSelect={() => {}} />)
  await screen.findByLabelText('Fly to an island')
  await waitFor(() => expect(city.follow).toHaveBeenLastCalledWith({ file: 'a', node: 'g', small: 'Step 2 of 2', name: '_g()' }, expect.any(String), true))
  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  expect(screen.queryByRole('list', { name: 'Legend' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Legend' }))
  expect(screen.getByRole('list', { name: 'Legend' }).textContent).toMatch(/Curtain: a private function/)
  fireEvent.click(screen.getByRole('button', { name: 'Show all calls' }))
  expect(city.setDesk).toHaveBeenLastCalledWith('g', true)
})

it("leaves other questions' threads on the ground, and says in the Legend what the dim lines are", async () => {
  const props = { repoId: 'r', thread: [], heat: null, onSelect: () => {} }, past = [[{ node_id: 'f', file_path: 'app/a.py' }, { node_id: 'b', file_path: 'docs/b.md' }]]
  const { rerender } = render(<Graph3D {...props} past={past} />)
  await waitFor(() => expect(city.setStrands).toHaveBeenLastCalledWith([['a', 'b']]))
  fireEvent.click(screen.getByRole('button', { name: 'Legend' }))
  expect(screen.getByRole('list', { name: 'Legend' }).textContent).toContain("Dim line: another question's thread")
  rerender(<Graph3D {...props} />)
  expect(city.setStrands).toHaveBeenLastCalledWith([])
  expect(screen.getByRole('list', { name: 'Legend' }).textContent).not.toContain('Dim line')
})

it('hands the frames to a clip being recorded, and stops when it is over', async () => {
  const onFrame = vi.fn(), props = { repoId: 'r', thread: [], heat: null, onSelect: () => {} }
  const { rerender } = render(<Graph3D {...props} onFrame={onFrame} />)
  await waitFor(() => expect(city.watch).toHaveBeenLastCalledWith(onFrame))
  expect(onFrame).not.toHaveBeenCalled()  // nothing went wrong
  rerender(<Graph3D {...props} />)
  expect(city.watch).toHaveBeenLastCalledWith(null)
})

it('keeps Simple view, Legend and Present behind More on phones', async () => {
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} onPresent={() => {}} />)
  const more = await screen.findByRole('button', { name: 'More' })
  const group = document.getElementById(more.getAttribute('aria-controls')!)!
  expect(group.className).toMatch(/(^| )hidden( |$)/)
  expect(group.className).toMatch(/sm:flex/)  // always shown on wider screens
  expect(group.contains(screen.getByRole('button', { name: 'Simple view' }))).toBe(true)
  expect(group.contains(screen.getByRole('button', { name: 'Legend' }))).toBe(true)
  fireEvent.click(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  expect(group.className).not.toMatch(/(^| )hidden( |$)/)
})

it('gives steps on one floor a single badge, and pins it where the first of them is', async () => {
  const step = (name: string) => ({ node_id: name, file_path: 'app/a.py', kind: 'function', name })
  const thread = [step('f'), { node_id: 'b', file_path: 'docs/b.md' }, step('g'), step('f')]
  const onStep = vi.fn()
  render(<Graph3D repoId="r" thread={thread} step={3} heat={null} onSelect={() => {}} onStep={onStep} />)
  const badge = await screen.findByLabelText('Steps 1, 3, 4: a.py (step 3 current)')  // hidden until the city pins it
  expect(badge.textContent).toBe('1·3·4')
  expect(screen.getAllByLabelText(/^Steps? \d/)).toHaveLength(2)  // the badge and step 2's knot
  await waitFor(() => expect(city.pinKnots).toHaveBeenLastCalledWith([badge.parentElement, expect.any(HTMLElement), null, null]))
  fireEvent.click(badge)
  fireEvent.click(screen.getByText('g()'))
  expect(onStep).toHaveBeenCalledWith(3)
})

it('clears the mist over what a pull request changes, and puts it back after', async () => {
  localStorage.clear()
  const change = { changed: [{ id: 'b', kind: 'file', name: 'docs/b.md', path: 'docs/b.md', start_line: 1, end_line: 2 }], affected: [] }
  const { rerender } = render(<Graph3D repoId="r2" thread={[]} heat={null} onSelect={() => {}} change={change} />)
  await waitFor(() => expect(city.setFog).toHaveBeenLastCalledWith(new Set()))
  rerender(<Graph3D repoId="r2" thread={[]} heat={null} onSelect={() => {}} />)
  await waitFor(() => expect(city.setFog).toHaveBeenLastCalledWith(new Set(['docs'])))
})
