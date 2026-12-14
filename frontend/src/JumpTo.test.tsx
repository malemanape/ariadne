import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import JumpTo from './JumpTo'
import type { RepoMap } from './three/scene'

const MAP: RepoMap = {
  files: [
    { id: 's', path: 'src/signer.py', lines: 9, sections: [{ class: { id: 'S', name: 'Signer' }, functions: [{ id: 'u', name: 'unsign' }] }] },
    { id: 'e', path: 'src/encoding.py', lines: 9, sections: [{ class: null, functions: [{ id: 'w', name: 'want_bytes' }, { id: 'b', name: 'base64_sign' }] }] },
  ],
  code: [], documented: [], decorated: [], overloads: [], routes: [], imports: [], calls: [], inherits: [], links: [], embeds: [],
}

it('finds files, classes and functions by name, names that start with it first, and goes with Enter', () => {
  const onGo = vi.fn(), onClose = vi.fn()
  render(<JumpTo map={MAP} onGo={onGo} onClose={onClose} />)
  const box = screen.getByLabelText('Search files, classes and functions')
  expect(document.activeElement).toBe(box)
  fireEvent.change(box, { target: { value: 'sign' } })
  const rows = screen.getAllByRole('option').map((o) => o.textContent)
  expect(rows).toEqual(['CLASSSignersrc/signer.py', 'FILEsigner.pysrc/signer.py', 'FUNCTIONSigner.unsignsrc/signer.py', 'FUNCTIONbase64_signsrc/encoding.py'])
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onGo).toHaveBeenCalledWith({ id: 's', kind: 'FILE', name: 'signer.py', path: 'src/signer.py' })
  fireEvent.keyDown(box, { key: 'Escape' })
  expect(onClose).toHaveBeenCalled()
})
