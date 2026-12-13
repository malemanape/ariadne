import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Graph3D from './Graph3D'
import type { CityOptions, RepoMap } from './three/scene'

const MAP: RepoMap = {
  files: [{ id: 'a', path: 'app/a.py', lines: 9, sections: [{ class: null, functions: [{ id: 'f', name: 'f' }] }] }, { id: 'b', path: 'docs/b.md', lines: 2, sections: [] }],
  code: [], documented: [], decorated: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [],
}
let opts: CityOptions
const city = { enter: vi.fn(), flyTo: vi.fn(), back: vi.fn(), setMood: vi.fn(), show: vi.fn(), setThread: vi.fn(), pulse: vi.fn(), setPixel: vi.fn(), dispose: vi.fn() }
vi.mock('./three/scene', () => ({ createCity: (_: unknown, __: unknown, o: CityOptions) => { opts = o; return city } }))  // no WebGL in jsdom
vi.mock('./api', () => ({ api: () => Promise.resolve(MAP) }))

it('flies to an island, steps inside, and goes back one level at a time', async () => {
  render(<Graph3D repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  fireEvent.change(await screen.findByLabelText('Fly to an island'), { target: { value: 'docs' } })
  expect(city.flyTo).toHaveBeenCalledWith('docs')
  expect(screen.queryByRole('button', { name: /back/i })).toBeNull()  // nothing above the archipelago

  act(() => opts.onPlace!({ island: 'app', file: 'a' }))
  screen.getByText('Inside app/a.py')  // throws if missing
  fireEvent.click(screen.getByRole('button', { name: 'Back to app' }))
  act(() => opts.onPlace!({ island: 'app', file: null }))
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(city.back).toHaveBeenCalledTimes(2)
  screen.getByRole('button', { name: 'Back to the archipelago' })  // throws if missing
})
