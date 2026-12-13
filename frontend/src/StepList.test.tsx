import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import StepList from './StepList'

const STEPS = [
  { node_id: 'a', file_path: 'pkg/encoding.py', kind: 'function', name: 'want_bytes' },
  { node_id: 'b', file_path: 'pkg/signer.py', kind: 'function', name: 'Signer.unsign' },
  { node_id: 'c', file_path: 'pkg/exc.py', kind: 'file', name: 'pkg/exc.py' },
]

it('numbers each step with its function and file, highlights the current one, and goes there', () => {
  const onStep = vi.fn(), onOpen = vi.fn()
  render(<StepList steps={STEPS} current={2} onStep={onStep} onOpen={onOpen} />)
  const items = screen.getAllByRole('listitem')
  expect(items.map((li) => li.textContent)).toEqual(['1want_bytes()encoding.pyCode', '2Signer.unsign()signer.pyCode', '3exc.pyCode'])
  expect(items.map((li) => li.getAttribute('aria-current'))).toEqual([null, 'step', null])
  fireEvent.click(screen.getByText('want_bytes()'))
  fireEvent.click(screen.getByLabelText('Open the code of step 3, exc.py'))
  expect(onStep).toHaveBeenCalledWith(1)
  expect(onOpen).toHaveBeenCalledWith('c')
})
