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
const city = { enter: vi.fn(), flyTo: vi.fn(), back: vi.fn(), steer: vi.fn(), setScenery: vi.fn(), setPresenting: vi.fn(), focus: vi.fn(), follow: vi.fn(), setDesk: vi.fn(), setMood: vi.fn(), show: vi.fn(), setThread: vi.fn(), setKnots: vi.fn(), pinKnots: vi.fn(), setFocus: vi.fn(), pulse: vi.fn(), dispose: vi.fn(),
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
  expect(screen.getByText('1 of 2 folders · 0 of 2 files')).toBeTruthy()
  await waitFor(() => expect(city.setFog).toHaveBeenLastCalledWith(new Set(['docs'])))  // the island you start on is clear

  act(() => opts.onPlace!({ island: 'docs', file: 'b', floor: null }))
  expect(city.setFog).toHaveBeenLastCalledWith(new Set())  // opening a file clears its folder's mist
  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  expect(crumbs()).toBe('Archipelago›app›a.py›Functions')
  fireEvent.click(screen.getByRole('button', { name: 'app' }))
  expect(city.flyTo).toHaveBeenLastCalledWith('app')
  act(() => opts.onPlace!({ island: 'app', file: null, floor: null }))
  expect(screen.getByText('2 of 2 folders · 2 of 2 files')).toBeTruthy()
  expect(screen.getByText('Opened app: 1 file')).toBeTruthy()  // announced
  fireEvent.keyDown(window, { key: 'Escape' })
  fireEvent.keyDown(window, { key: 'q' })
  fireEvent.click(screen.getByRole('button', { name: 'Show everything' }))
  expect(city.steer.mock.calls).toEqual([['back'], ['turn-left'], ['home']])
  fireEvent.click(screen.getByRole('button', { name: 'Fly to docs' }))  // the corner map
  expect(city.flyTo).toHaveBeenLastCalledWith('docs')
})

it('explains how to move the first time, then keeps that behind the ?', async () => {
  localStorage.clear()
  const { unmount } = render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Got it' }))
  expect(screen.queryByRole('region', { name: 'How to move' })).toBeNull()
  unmount()
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'How to move' }))
  expect(screen.getByRole('region', { name: 'How to move' })).toBeTruthy()
})

it('remembers less scenery, and shows only the scene while presenting', async () => {
  localStorage.clear()
  const { rerender } = render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} onPresent={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Less scenery' }))
  expect(city.setScenery).toHaveBeenLastCalledWith(false)
  expect(localStorage.getItem('ariadne.plain')).toBe('on')
  rerender(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} onPresent={() => {}} presenting />)
  expect(city.setPresenting).toHaveBeenLastCalledWith(true)
  expect(screen.queryAllByRole('button')).toEqual([])
})

it('keeps the key folded away, shows every call on request, and follows the step being played', async () => {
  const thread = [{ node_id: 'f', file_path: 'app/a.py', kind: 'function', name: 'f' }, { node_id: 'g', file_path: 'app/a.py', kind: 'function', name: '_g' }]
  render(<Graph3D repoId="r" thread={thread} step={2} heat={null} selectedId="g" onSelect={() => {}} />)
  await screen.findByLabelText('Fly to an island')
  await waitFor(() => expect(city.follow).toHaveBeenLastCalledWith({ file: 'a', node: 'g', small: 'Step 2 of 2', name: '_g()' }, expect.any(String), true))
  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  expect(screen.queryByRole('list', { name: 'Key' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Key' }))
  expect(screen.getByRole('list', { name: 'Key' }).textContent).toMatch(/Curtain: a private function/)
  fireEvent.click(screen.getByRole('button', { name: 'Show all calls' }))
  expect(city.setDesk).toHaveBeenLastCalledWith('g', true)
})
