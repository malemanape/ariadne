import { act, fireEvent, render, screen } from '@testing-library/react'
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
const city = { enter: vi.fn(), flyTo: vi.fn(), back: vi.fn(), focus: vi.fn(), follow: vi.fn(), setDesk: vi.fn(), setMood: vi.fn(), show: vi.fn(), setThread: vi.fn(), setKnots: vi.fn(), pinKnots: vi.fn(), setFocus: vi.fn(), pulse: vi.fn(), dispose: vi.fn() }
vi.mock('./three/scene', () => ({ createCity: (_: unknown, __: unknown, o: CityOptions) => { opts = o; return city } }))  // no WebGL in jsdom
vi.mock('./api', () => ({ api: () => Promise.resolve(MAP) }))

it('flies to an island, steps inside, and goes back one level at a time', async () => {
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  fireEvent.change(await screen.findByLabelText('Fly to an island'), { target: { value: 'docs' } })
  expect(city.flyTo).toHaveBeenCalledWith('docs')
  expect(screen.queryByRole('button', { name: /back/i })).toBeNull()  // nothing above the archipelago

  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  screen.getByText('Inside a.py')  // throws if missing
  fireEvent.click(screen.getByRole('button', { name: 'Back to app' }))
  expect(city.flyTo).toHaveBeenLastCalledWith('app')
  act(() => opts.onPlace!({ island: 'app', file: null, floor: null }))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(city.back).toHaveBeenCalledTimes(1)
  screen.getByRole('button', { name: 'Back to the archipelago' })  // throws if missing
})

it('keeps the key folded away, shows every call on request, and follows the step being played', async () => {
  const thread = [{ node_id: 'f', file_path: 'app/a.py', kind: 'function', name: 'f' }, { node_id: 'g', file_path: 'app/a.py', kind: 'function', name: '_g' }]
  render(<Graph3D repoId="r" thread={thread} step={2} heat={null} selectedId="g" onSelect={() => {}} />)
  await screen.findByLabelText('Fly to an island')
  expect(city.follow).toHaveBeenLastCalledWith({ file: 'a', node: 'g', small: 'Step 2 of 2', name: '_g()' }, expect.any(String), true)
  act(() => opts.onPlace!({ island: 'app', file: 'a', floor: 0 }))
  expect(screen.queryByRole('list', { name: 'Key' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Key' }))
  expect(screen.getByRole('list', { name: 'Key' }).textContent).toMatch(/Curtain: a private function/)
  fireEvent.click(screen.getByRole('button', { name: 'Show all calls' }))
  expect(city.setDesk).toHaveBeenLastCalledWith('g', true)
})
