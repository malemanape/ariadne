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
  code: [], documented: [], decorated: [], overloads: [], routes: [{ id: 'r', name: 'POST /sign', path: 'src/signer.py', handler: 'u' }, { id: 'r2', name: 'ANY /base/', path: 'src/signer.py', handler: 'B' }], imports: [edge('s', 'e')], calls: [edge('u', 'w'), edge('u', 'gone')], inherits: [edge('S', 'B')], links: [], embeds: [],
}
vi.mock('./api', () => ({ api: () => Promise.resolve(MAP) }))

it('writes out calls, inheritance and the thread, and opens what you click', async () => {
  const onSelect = vi.fn()
  render(<ListView repoId="r" thread={[{ node_id: 'u', file_path: 'src/signer.py' }]} heat={{ 'src/encoding.py': 3 }} onSelect={onSelect} />)
  await screen.findByRole('heading', { name: 'src' })
  const unsign = screen.getByRole('button', { name: 'unsign()' }).closest('li')!
  expect(unsign.textContent).toBe('unsign()Step 1 serves POST /sign calls want_bytes (encoding.py)')
  expect(screen.getAllByText('Signer')[0].closest('p')!.textContent).toBe('class Signer inherits from Base')
  expect(screen.getAllByText('Base')[0].closest('p')!.textContent).toBe('class Base serves ANY /base/')  // a Django class view
  expect(screen.getByText('3 commits')).toBeTruthy()
  fireEvent.click(within(unsign).getByRole('button', { name: 'want_bytes' }))
  expect(onSelect).toHaveBeenCalledWith('w')
})

it('says which files a pull request changes and which may be affected, by their nearest place', async () => {
  const at = (path: string, hops: number) => ({ id: `${path}${hops}`, path, hops })
  const change = { changed: [{ id: 'u', path: 'src/signer.py' }], affected: [at('src/signer.py', 1), at('src/encoding.py', 1), at('src/encoding.py', 3)] }
  render(<ListView repoId="r" thread={[]} change={change} heat={null} onSelect={() => {}} />)
  await screen.findByRole('heading', { name: 'src' })
  const file = (name: string) => screen.getAllByText(name).find((e) => e.closest('summary'))!.closest('summary')!.textContent
  expect(file('signer.py')).toMatch(/Changed$/)
  expect(file('encoding.py')).toMatch(/May be affected, 1 link away$/)
})

it('says what happened to each file between two versions', async () => {
  render(<ListView repoId="r" thread={[]} versions={new Map([['src/signer.py', 'added'], ['src/gone.py', 'removed']])} heat={null} onSelect={() => {}} />)
  await screen.findByRole('heading', { name: 'src' })
  const file = (name: string) => screen.getAllByText(name).find((e) => e.closest('summary'))!.closest('summary')!.textContent
  expect(file('signer.py')).toMatch(/added$/)
  expect(file('encoding.py')).toMatch(/function$/)
})

it('labels @overload signatures as such', async () => {
  const fn = (id: string) => ({ id, name: 'loads' })
  MAP.files.push({ id: 'o', path: 'src/ser.py', lines: 9, sections: [{ class: null, functions: [fn('o1'), fn('o2'), fn('o3')] }] })
  MAP.overloads.push('o1', 'o2')
  render(<ListView repoId="r" thread={[]} heat={null} onSelect={() => {}} />)
  await screen.findAllByRole('heading', { name: 'src' })
  expect(screen.getAllByRole('button', { name: /^loads\(\)/ }).map((b) => b.textContent)).toEqual(['loads() (overload)', 'loads() (overload)', 'loads()'])
})
