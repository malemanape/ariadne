import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import ListView from './ListView'
import type { RepoMap } from './three/scene'

const edge = (source_id: string, target_id: string) => ({ source_id, target_id })
const MAP: RepoMap = {
  files: [
    { id: 's', path: 'src/signer.py', lines: 90, sections: [{ class: { id: 'B', name: 'Base' }, functions: [] }, { class: { id: 'S', name: 'Signer' }, functions: [{ id: 'u', name: 'unsign' }] }] },
    { id: 'e', path: 'src/encoding.py', lines: 1, sections: [{ class: null, functions: [{ id: 'w', name: 'want_bytes' }] }] },
  ],
  code: [], documented: [], decorated: [], routes: [{ id: 'r', name: 'POST /sign', path: 'src/signer.py', handler: 'u' }], imports: [edge('s', 'e')], calls: [edge('u', 'w'), edge('u', 'gone')], inherits: [edge('S', 'B')], links: [], embeds: [],
}
vi.mock('./api', () => ({ api: () => Promise.resolve(MAP) }))

it('writes out calls, inheritance and the thread, and opens what you click', async () => {
  const onSelect = vi.fn()
  render(<ListView repoId="r" thread={[{ node_id: 'u', file_path: 'src/signer.py' }]} heat={{ 'src/encoding.py': 3 }} onSelect={onSelect} />)
  await screen.findByRole('heading', { name: 'src' })
  const unsign = screen.getByRole('button', { name: 'unsign()' }).closest('li')!
  expect(unsign.textContent).toBe('unsign()Step 1 serves POST /sign calls want_bytes (encoding.py)')
  expect(screen.getAllByText('Signer')[0].closest('p')!.textContent).toBe('class Signer inherits from Base')
  expect(screen.getByText('3 commits')).toBeTruthy()
  fireEvent.click(within(unsign).getByRole('button', { name: 'want_bytes' }))
  expect(onSelect).toHaveBeenCalledWith('w')
})
