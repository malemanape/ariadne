// A browser with WebGL turned off: three.js throws while making its renderer. The 3D view says so instead of spinning.
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Graph3D from './Graph3D'
import type { RepoMap } from './three/scene'

vi.mock('./three/scene', () => ({ createCity: () => { throw new Error('Error creating WebGL context.') } }))
vi.mock('./three/regions', async (real) => ({
  ...await real<typeof import('./three/regions')>(),
  createRegions: () => { throw new Error('Error creating WebGL context.') },
}))
vi.stubGlobal('requestAnimationFrame', (paint: FrameRequestCallback) => { paint(0); return 0 })

const file = (path: string) => ({ id: path, path, lines: 1, sections: [] })
const map = (files: string[]): RepoMap => ({
  files: files.map(file), code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [],
})

it('says the city needs WebGL instead of building it forever', async () => {
  const onFrame = vi.fn()
  render(<Graph3D repoId="r" map={map(['app/a.py'])} thread={[]} heat={null} onSelect={() => {}} onFrame={onFrame} />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/needs WebGL.*Try 2D or List/)
  expect(onFrame).toHaveBeenCalledWith(null)  // a clip waiting for frames hears it too
  expect(screen.queryByText('Building the city…')).toBeNull()
})

it('says the same on the region map of a huge repo', async () => {
  const huge = ['apps', 'libs'].flatMap((d) => Array.from({ length: 800 }, (_, i) => `${d}/f${i}.py`))
  render(<Graph3D repoId="r" map={map(huge)} thread={[]} heat={null} onSelect={() => {}} />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/needs WebGL/)
  expect(screen.queryByText('Building the regions…')).toBeNull()
})
