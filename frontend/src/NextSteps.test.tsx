import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import NextSteps from './NextSteps'
import type { RepoMap } from './three/scene'

const MAP: RepoMap = {
  files: [
    { id: 's', path: 'src/signer.py', lines: 9, sections: [{ class: { id: 'S', name: 'Signer' }, functions: [{ id: 'u', name: 'unsign' }] }] },
    { id: 't', path: 'src/timed.py', lines: 9, sections: [{ class: { id: 'T', name: 'TimedSigner' }, functions: [{ id: 'l', name: 'unsign' }] }] },
  ],
  code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [{ source_id: 'l', target_id: 'u' }], inherits: [], links: [], embeds: [],
}
const STEPS = [{ node_id: 'u', file_path: 'src/signer.py', kind: 'function', name: 'Signer.unsign' }]

it('says what the answer was based on and offers three follow-ups made from the graph', () => {
  const on = { onLight: vi.fn(), onBlast: vi.fn(), onInside: vi.fn(), onOpen: vi.fn() }
  render(<NextSteps read={{ chunks: 6, files: ['a', 'b', 'c', 'd'] }} steps={STEPS} current={0} map={MAP} lit={false} {...on} />)
  fireEvent.click(screen.getByRole('button', { name: /Based on 6 pieces of code in 4 files/ }))
  expect(on.onLight).toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'What calls Signer.unsign()?' }))
  fireEvent.click(screen.getByRole('button', { name: 'TimedSigner.unsign()' }))  // the caller, from the parsed call edges
  expect(on.onOpen).toHaveBeenCalledWith('l')
  fireEvent.click(screen.getByRole('button', { name: 'What breaks if this changes?' }))
  expect(on.onBlast).toHaveBeenCalledWith('u')
  fireEvent.click(screen.getByRole('button', { name: 'Show me inside signer.py' }))
  expect(on.onInside).toHaveBeenCalledWith('src/signer.py')
})
